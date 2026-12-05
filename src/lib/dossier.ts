import type { ApprovalRelation, AssessedTrial, BatchDrugInfo, Coverage, Dossier, DrugIdentity, DrugRole, DrugSource, MeshTerm, Publication, QueryMode, TargetDrug, TargetIdentity, TargetMatch, Trial, TrialDrug } from "./types";
import { classifyStopReason, CLASSIFIER_VERSION } from "./classify/stopReasons";
import { summarisePrimaryResult } from "./classify/results";
import { assignVerdict } from "./classify/verdict";
import { assignRole, buildDrugMatcher, type RoleResult } from "./classify/role";
import { therapeuticArea } from "./classify/areas";
import { getRegistryVersion, searchTrials, ctgovWebUrl } from "./sources/ctgov";
import { titleCase } from "./sources/chembl";
import { approvedMeshIds } from "./approvals";
import { findPapersCached, resolveDrugCached, resolveDrugsBatchCached, resolveTargetCached } from "./sources/cached";
import { registryName } from "./sources/opentargets";
import { UpstreamError, withDeadline } from "./sources/http";

export const LIMITS: Record<QueryMode, number> = { pair: 1000, drug: 3000, condition: 3000, target: 3000, target_pair: 1000 };

/**
 * How long a search waits for drug data before answering without approvals. Open Targets
 * normally answers in 1–3 s; when it and the ChEMBL backup are struggling we would rather show
 * the trials than a spinner.
 */
const DRUG_DEADLINE_MS = { drug: 8_000, batch: 12_000 } as const;
/** A target search can't start without its drug list, so it waits a little longer for it. */
const TARGET_DEADLINE_MS = 12_000;
/** Checking whether an unknown drug name is a target: it never holds the search up for long. */
const AS_TARGET_DEADLINE_MS = 3_000;
const DRUG_SOURCES = "Open Targets and ChEMBL";
/** PubMed normally answers in 1–3 s, even for a thousand trials. */
const PAPERS_DEADLINE_MS = 8_000;

type Progress = (step: string, detail?: string) => void;

/**
 * Builds the dossier. `onPreview` receives a complete dossier as soon as the registry and drug
 * data are in, before the slower PubMed check; the returned dossier is the final one.
 */
export async function buildDossier(
  input: { drug?: string | null; condition?: string | null; target?: string | null },
  progress: Progress = () => {},
  onPreview: (d: Dossier) => void = () => {},
): Promise<Dossier> {
  const drugQ = clean(input.drug);
  const condQ = clean(input.condition);
  const targetQ = clean(input.target);
  if (drugQ && targetQ) throw new Error("Search for a drug or a target, not both.");
  if (!drugQ && !condQ && !targetQ) throw new Error("Enter a drug or target, a condition, or both.");
  const mode: QueryMode = targetQ ? (condQ ? "target_pair" : "target") : drugQ && condQ ? "pair" : drugQ ? "drug" : "condition";

  const warnings: string[] = [];
  const coverage: Coverage[] = [];
  const now = new Date().toISOString();

  // 0. Target: its drugs are what the registry is searched for, so they come first.
  let target: TargetIdentity | null = null;
  if (targetQ) {
    progress("identity", `Finding drugs that act on “${targetQ}” in Open Targets`);
    const match = await withDeadline(resolveTargetCached(targetQ.toLowerCase()), TARGET_DEADLINE_MS, "Open Targets").catch((e: unknown) => {
      throw e instanceof UpstreamError ? e : new UpstreamError("Open Targets", (e as Error).message);
    });
    if (!match.target) throw new TargetNotFound(targetQ, match.candidates);
    if (match.target.drugs.length === 0) throw new Error(`Open Targets lists no drugs acting on ${match.target.symbol}, so there are no trials to trace.`);
    target = { ...match.target, query: targetQ };
  }

  // 1. Drug identity (Open Targets, ChEMBL as backup) — runs in parallel with the registry search.
  let drug: DrugIdentity | null = null;
  let lookupFailed = false;
  if (drugQ) progress("identity", `Resolving “${drugQ}” in Open Targets`);
  const drugPromise = drugQ
    ? withDeadline(
        resolveDrugCached(drugQ.toLowerCase()).then((d) => d && { ...d, query: drugQ }),
        DRUG_DEADLINE_MS.drug,
        DRUG_SOURCES,
      ).catch((e: unknown) => {
        lookupFailed = true;
        warnings.push(`Drug lookup failed (${(e as Error).message}). Approved-indication checks are unavailable, so on/off-label status is unknown.`);
        return null;
      })
    : Promise.resolve(null);
  // 2. Registry search (in parallel with the drug lookup)
  progress("registry", "Querying ClinicalTrials.gov");
  const versionPromise = getRegistryVersion();
  const registryStop = new AbortController();
  const searchPromise = searchTrials({
    drug: target ? registryQuery(target.drugs) : drugQ,
    condition: condQ,
    drugInterventionsOnly: mode === "condition",
    maxStudies: LIMITS[mode],
    signal: registryStop.signal,
    onPage: (n, total) => {
      if (!registryStop.signal.aborted) progress("registry", `Retrieved ${n.toLocaleString("en-US")}${total ? ` of ${total.toLocaleString("en-US")}` : ""} trials`);
    },
  }).catch((e: unknown) => {
    throw e instanceof UpstreamError ? e : new UpstreamError("ClinicalTrials.gov", (e as Error).message);
  });

  // A name Open Targets doesn't know as a drug but does know as a target ("EGFR") was meant as the
  // target: search every drug acting on it instead. A real drug name always wins ("insulin").
  drug = await drugPromise;
  if (drugQ && !drug && !lookupFailed && (await namesTarget(drugQ))) {
    registryStop.abort();
    searchPromise.catch(() => {}); // abandoned
    const asTarget = (d: Dossier): Dossier => ({ ...d, switchedToTarget: true });
    return asTarget(await buildDossier({ target: drugQ, condition: condQ }, progress, (preview) => onPreview(asTarget(preview))));
  }
  const search = await searchPromise;
  const version = await versionPromise;

  if (drugQ && !drug && !lookupFailed) warnings.push(`“${drugQ}” was not found in Open Targets. Trials were matched by name only, and approval status is unknown.`);
  if (drug && drug.maxPhase !== null && drug.maxPhase < 4) {
    warnings.push(`${drug.name} is not an approved drug according to ${drug.source} (max phase ${drug.maxPhase}), so these trials are development attempts, not repurposing.`);
  }

  coverage.push({
    source: "ClinicalTrials.gov",
    searched: [
      drugQ && `intervention: “${drugQ}”`,
      target && `intervention: any of the ${target.drugs.length} drugs acting on ${target.symbol}`,
      condQ && `condition: “${condQ}”`,
      "interventional studies",
      mode === "condition" && "drug/biological interventions",
    ]
      .filter(Boolean)
      .join(" · "),
    retrieved: search.trials.length,
    totalAvailable: search.total,
    truncated: search.truncated,
    note: search.truncated ? `Only the ${search.trials.length.toLocaleString("en-US")} most relevant trials were analysed. Narrow the search for full coverage.` : undefined,
    asOf: version?.dataTimestamp ?? now,
  });
  if (search.truncated) {
    warnings.push(
      `This search matched ${search.total?.toLocaleString("en-US")} trials. Only the ${search.trials.length.toLocaleString("en-US")} most relevant were analysed. Narrow the search to see everything.`,
    );
  }

  // 3. Interpret each trial
  progress("classify", `Classifying ${search.trials.length.toLocaleString("en-US")} trial outcomes`);
  const matcher = drugQ ? buildDrugMatcher(drug ? [...drug.synonyms, drug.name] : [drugQ]) : null;
  const vocabulary = meshVocabulary(search.trials);
  const approvedIds = approvedMeshIds(drug?.approvedIndications ?? [], vocabulary);
  const lineage = lineageIndex(search.trials);
  const resolvedCondition = condQ ? resolveCondition(condQ, search.trials) : null;

  const forTarget = target ? targetAssessor(target, vocabulary, lineage, resolvedCondition) : null;

  let trials: AssessedTrial[] = search.trials.map((t) => {
    const base = assess(t);
    if (forTarget) return forTarget(base);
    if (!matcher) return base;
    const role = assignRole(t, matcher);
    const approval = drug && approvedIds.size > 0 ? approvalRelation(primaryConditionOf(t, resolvedCondition), t, approvedIds, lineage) : null;
    return {
      ...base,
      role: role.role,
      roleNote: role.note,
      coInterventions: role.coInterventions,
      approval,
      offLabel: approval === null ? null : approval === "none",
    };
  });

  // 4. Condition mode: who was tested, and was it a repurposing attempt?
  if (mode === "condition") {
    trials = trials.map((t) => ({ ...t, drugs: extractDrugs(t) }));
    const freq = new Map<string, number>();
    for (const t of trials) for (const d of t.drugs) freq.set(d.key, (freq.get(d.key) ?? 0) + 1);
    const top = [...freq.entries()].sort((a, b) => b[1] - a[1]).slice(0, 150).map(([k]) => k);
    progress("approvals", `Checking approval status of ${top.length} drugs in Open Targets`);
    let info = new Map<string, BatchDrugInfo>();
    let batchSource: DrugSource | null = null;
    try {
      const res = await withDeadline(resolveDrugsBatchCached(top), DRUG_DEADLINE_MS.batch, DRUG_SOURCES);
      info = new Map(res.entries);
      batchSource = res.source;
    } catch (e) {
      warnings.push(`Approval lookup failed (${(e as Error).message}). Approval status is unknown for these drugs.`);
    }
    const idsByDrug = new Map<string, Set<string>>();
    const approvedIdsOf = (hit: BatchDrugInfo) => {
      let ids = idsByDrug.get(hit.chemblId);
      if (!ids) idsByDrug.set(hit.chemblId, (ids = approvedMeshIds(hit.approved, vocabulary)));
      return ids;
    };
    trials = trials.map((t) => ({
      ...t,
      drugs: t.drugs.map((d) => {
        const hit = info.get(d.key.toUpperCase());
        if (!hit) return d;
        const ids = approvedIdsOf(hit);
        return {
          ...d,
          label: hit.name,
          chemblId: hit.chemblId,
          approvedAnywhere: hit.maxPhase === 4,
          // An unapproved drug has no approved indications, so any use is "none" (development, not repurposing).
          approval: ids.size > 0 ? approvalRelation(primaryConditionOf(t, resolvedCondition), t, ids, lineage) : hit.maxPhase === 4 ? null : "none",
        };
      }),
    }));
    coverage.push({
      source: batchSource ?? DRUG_SOURCES,
      searched: `Approved indications for the ${top.length} most-tested drugs, matched by exact name`,
      retrieved: info.size,
      totalAvailable: freq.size,
      truncated: freq.size > top.length,
      note: `Approval status checked for ${top.length} of ${freq.size} drugs; ${info.size} matched a drug record. Unmatched drugs (mostly development codes) show no approval badge.`,
      asOf: now,
    });
  } else if (target) {
    const capped = target.totalDrugs > target.drugs.length;
    coverage.push({
      source: target.source,
      searched: `Target ${target.symbol} (${target.id}): drugs and clinical candidates, with synonyms and approved indications`,
      retrieved: target.drugs.length,
      totalAvailable: target.totalDrugs,
      truncated: capped,
      note: `${capped ? `The ${target.drugs.length} furthest-developed of ${target.totalDrugs} drugs were searched. ` : ""}Salts are counted as their parent drug. Trials naming a drug only by a code Open Targets doesn't list are missed.`,
      asOf: now,
    });
  } else if (drug) {
    coverage.push({
      source: drug.source,
      searched: `Drug ${drug.chemblId}: synonyms, approved indications, mechanism`,
      retrieved: drug.approvedIndications.length,
      totalAvailable: null,
      truncated: false,
      asOf: now,
    });
  }

  progress("assemble", "Assembling dossier");
  // Ancestors were only needed for area / approval checks; drop them to keep the payload small.
  trials = trials.map((t) => ({ ...t, conditionAncestors: [] }));
  const dossier: Dossier = {
    version: 1,
    generatedAt: now,
    classifierVersion: CLASSIFIER_VERSION,
    registryVersion: version?.dataTimestamp ?? null,
    mode,
    query: { drug: drugQ, condition: condQ, target: targetQ },
    drug,
    target,
    switchedToTarget: false,
    conditionResolved: resolvedCondition,
    trials,
    coverage,
    warnings,
    blindSpots: blindSpots(target ? target.symbol : drugQ, condQ, target ? registryQuery(target.drugs) : drugQ),
  };

  // 5. Completed or lapsed trials with no results and no linked paper: look for papers citing
  //    them. The dossier is shown first and updated when PubMed answers, so this never delays it.
  const unlinked = trials.filter((t) => t.verdict === "silent" || t.verdict === "lapsed");
  if (unlinked.length === 0) return dossier;
  const n = unlinked.length.toLocaleString("en-US");
  const pubmed = (retrieved: number, note: string): Coverage => ({
    source: "PubMed",
    searched: `Papers citing the NCT number of the ${n} trials with no posted results or linked paper`,
    retrieved,
    totalAvailable: null,
    truncated: false,
    note,
    asOf: now,
  });
  onPreview({ ...dossier, coverage: [...coverage, pubmed(0, "Checking now. Results update when PubMed answers.")] });

  let found = new Map<string, Publication[]>();
  let failed: string | null = null;
  try {
    found = await withDeadline(findPapersCached(unlinked.map((t) => t.nctId)), PAPERS_DEADLINE_MS, "PubMed");
  } catch (e) {
    failed = (e as Error).message;
  }
  return {
    ...dossier,
    trials: trials.map((t) => {
      const papers = found.get(t.nctId);
      if (!papers) return t;
      // Only the publication-dependent fields change; the rest was assessed with full MeSH ancestry.
      const v = assess({ ...t, publications: [...t.publications, ...papers] });
      return { ...t, publications: v.publications, verdict: v.verdict, verdictNotes: v.verdictNotes };
    }),
    coverage: [
      ...coverage,
      pubmed(
        [...found.values()].reduce((sum, ps) => sum + ps.length, 0),
        failed
          ? "Check failed; see warnings."
          : `Found papers for ${found.size} of ${n} trials. Reviews and protocols are excluded. Papers that never cite the NCT number are not found.`,
      ),
    ],
    warnings: failed ? [...warnings, `The PubMed check for unlinked papers failed (${failed}). Trials shown as silent or lapsed may still have papers.`] : warnings,
  };
}

// ---------------------------------------------------------------------------

function assess(t: Trial): AssessedTrial {
  const stop = classifyStopReason(t.whyStopped);
  const primary = summarisePrimaryResult(t.hasResults, t.analyses);
  const v = assignVerdict(t, stop, primary.result, primary.note);
  return {
    ...t,
    role: "investigational",
    roleNote: "",
    offLabel: null,
    approval: null,
    stop,
    primaryResult: primary.result,
    verdict: v.verdict,
    verdictNotes: v.notes.filter(Boolean),
    coInterventions: [],
    area: therapeuticArea(t.conditionMesh, t.conditionAncestors),
    drugs: [],
  };
}

/** Every MeSH term the trials use for their conditions, with ancestors: what approvals are matched against by name. */
function meshVocabulary(trials: Trial[]): MeshTerm[] {
  const out = new Map<string, MeshTerm>();
  for (const t of trials) for (const m of [...t.conditionMesh, ...t.conditionAncestors]) if (!out.has(m.id)) out.set(m.id, m);
  return [...out.values()];
}

/**
 * MeSH id → its ancestor ids, learned from trials that list exactly one condition
 * (the registry only gives ancestors for a trial's conditions combined).
 */
function lineageIndex(trials: Trial[]): Map<string, Set<string>> {
  const idx = new Map<string, Set<string>>();
  for (const t of trials) {
    if (t.conditionMesh.length !== 1) continue;
    const id = t.conditionMesh[0].id;
    if (!idx.has(id)) idx.set(id, new Set(t.conditionAncestors.map((a) => a.id)));
  }
  return idx;
}

/** The condition a trial is "about" for this query: the searched condition if listed, else its first condition. */
function primaryConditionOf(t: Trial, resolved: MeshTerm | null): MeshTerm | null {
  if (resolved && t.conditionMesh.some((m) => m.id === resolved.id)) return resolved;
  return t.conditionMesh[0] ?? null;
}

/**
 * How does `condition` relate to a set of approved indications? Uses the condition's own MeSH
 * lineage when known, so an ALS + dementia trial does not make a dementia drug "approved for ALS".
 * Returns null when the trial has no MeSH-coded condition.
 */
function approvalRelation(condition: MeshTerm | null, t: Trial, approved: Set<string>, lineage: Map<string, Set<string>>): ApprovalRelation | null {
  if (!condition) return null;
  if (approved.has(condition.id)) return "exact";
  let anc = lineage.get(condition.id);
  // Lineage unknown: fall back to the trial's combined ancestors only when it has a single condition.
  if (!anc && t.conditionMesh.length === 1) anc = new Set(t.conditionAncestors.map((a) => a.id));
  if (anc && [...anc].some((id) => approved.has(id))) return "narrower";
  return "none";
}

const PLACEBO = /\b(placebo|sham|vehicle|saline|standard (of )?care|usual care|best supportive care|no (intervention|treatment))\b/i;
const DRUGLIKE = new Set(["DRUG", "BIOLOGICAL", "COMBINATION_PRODUCT", "GENETIC"]);

/** Canonical drug entries for a trial (condition mode). Prefers the registry's MeSH mapping. */
function extractDrugs(t: Trial): TrialDrug[] {
  const out = new Map<string, TrialDrug>();
  for (const iv of t.interventions) {
    if (!DRUGLIKE.has(iv.type) || PLACEBO.test(iv.name)) continue;
    const meshHit = t.interventionMesh.find((m) => {
      const match = buildDrugMatcher([m.term]);
      return match(iv.name) || iv.otherNames.some(match);
    });
    const label = meshHit ? meshHit.term : normaliseName(iv.name);
    if (!label) continue;
    const key = label.toLowerCase();
    if (out.has(key)) continue;
    const role = assignRole(t, buildDrugMatcher([label, iv.name]));
    out.set(key, { key, label: titleCase(label), role: role.role === "unmatched" ? "investigational" : role.role, chemblId: null, approval: null, approvedAnywhere: null });
  }
  return [...out.values()];
}

function normaliseName(name: string): string {
  return name
    .replace(/\(.*?\)/g, " ")
    .replace(/\b\d+([.,]\d+)?\s*(mg|mcg|µg|g|ml|iu|units?|%|mg\/kg|mg\/m2)\b.*$/i, " ")
    .replace(/\b(tablets?|capsules?|oral|injection|infusion|solution|extended[- ]release|xr|er|sr|iv|po|low[- ]dose|high[- ]dose)\b/gi, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/** The MeSH term for the searched condition: an exact name match if any trial uses one, else the most common first condition. */
function resolveCondition(query: string, trials: Trial[]): MeshTerm | null {
  const q = query.trim().toLowerCase();
  for (const t of trials) {
    const hit = t.conditionMesh.find((m) => m.term.toLowerCase() === q);
    if (hit) return hit;
  }
  return mostCommonCondition(trials);
}

function mostCommonCondition(trials: Trial[]): MeshTerm | null {
  const counts = new Map<string, { m: MeshTerm; n: number }>();
  for (const t of trials) {
    const m = t.conditionMesh[0];
    if (!m) continue;
    const c = counts.get(m.id) ?? { m, n: 0 };
    c.n++;
    counts.set(m.id, c);
  }
  return [...counts.values()].sort((a, b) => b.n - a.n)[0]?.m ?? null;
}

// ---------------------------------------------------------------------------
// Target searches

/** One registry query for every drug acting on the target: "evolocumab" OR "alirocumab" OR … */
function registryQuery(drugs: TargetDrug[]): string {
  const names = [...new Set(drugs.map((d) => registryName(d.name).replace(/[^a-z0-9 .+-]/g, " ").replace(/\s+/g, " ").trim()).filter(Boolean))];
  return names.map((n) => `"${n}"`).join(" OR ");
}

const ROLE_RANK: Record<DrugRole, number> = { investigational: 3, comparator: 2, background: 1, unmatched: 0 };
const APPROVAL_RANK: Record<ApprovalRelation, number> = { none: 0, narrower: 1, exact: 2 };

/**
 * Interprets a trial for a target search. Every drug acting on the target that the trial names
 * is listed with its own role and approval context; the trial's role is the strongest of them
 * (tested beats comparator beats background), so the drug-search views and filters still apply.
 * A trial is off-label when the approved drugs it tests are not approved for its condition.
 */
function targetAssessor(target: TargetIdentity, vocabulary: MeshTerm[], lineage: Map<string, Set<string>>, resolved: MeshTerm | null) {
  const drugs = target.drugs.map((d) => ({ d, match: buildDrugMatcher([d.name, ...d.synonyms]), approvedIds: approvedMeshIds(d.approved, vocabulary) }));
  const symbol = target.symbol;
  return (t: AssessedTrial): AssessedTrial => {
    const condition = primaryConditionOf(t, resolved);
    const found: { d: TargetDrug; role: RoleResult; entry: TrialDrug }[] = [];
    for (const { d, match, approvedIds } of drugs) {
      const role = assignRole(t, match);
      if (role.role === "unmatched") continue;
      const approvedAnywhere = d.maxPhase === 4;
      const approval = approvedIds.size > 0 ? approvalRelation(condition, t, approvedIds, lineage) : approvedAnywhere ? null : "none";
      found.push({ d, role, entry: { key: d.chemblId, label: d.name, role: role.role, chemblId: d.chemblId, approval, approvedAnywhere } });
    }
    found.sort((a, b) => ROLE_RANK[b.role.role] - ROLE_RANK[a.role.role]);
    const best = found[0];
    // Off-label is judged on the approved drugs actually being tested; development drugs have no label to be off.
    const judged = found.filter((f) => f.role.role === "investigational" && f.entry.approvedAnywhere && f.entry.approval !== null).map((f) => f.entry.approval!);
    const approval = judged.length ? judged.reduce((a, b) => (APPROVAL_RANK[b] > APPROVAL_RANK[a] ? b : a)) : null;
    const named = new Set(found.map((f) => f.d.name.toLowerCase()));
    return {
      ...t,
      role: best?.role.role ?? "unmatched",
      roleNote: best ? `${best.d.name}: ${best.role.note}` : `Returned by registry search, but no listed intervention names a drug acting on ${symbol}.`,
      coInterventions: (best?.role.coInterventions ?? []).filter((c) => !named.has(c.toLowerCase())),
      approval,
      offLabel: approval === null ? null : approval === "none",
      drugs: found.map((f) => f.entry),
    };
  };
}

/** The searched target is unknown or ambiguous. `candidates` are the near misses, for the user to pick from. */
export class TargetNotFound extends Error {
  constructor(
    query: string,
    public candidates: { symbol: string; name: string }[],
  ) {
    super(
      candidates.length === 0
        ? `“${query}” isn't a target Open Targets knows. Try a gene symbol, such as PCSK9 or EGFR.`
        : `“${query}” doesn't name exactly one target. Did you mean ${listOr(candidates.map((c) => c.symbol))}?`,
    );
  }
}

const listOr = (xs: string[]) => (xs.length > 1 ? `${xs.slice(0, -1).join(", ")} or ${xs[xs.length - 1]}` : xs.join(""));

/** Is the text exactly a target's symbol, name or unique synonym, with drugs to search? Never throws. */
async function namesTarget(query: string): Promise<boolean> {
  try {
    const match: TargetMatch = await withDeadline(resolveTargetCached(query.toLowerCase()), AS_TARGET_DEADLINE_MS, "Open Targets");
    return !!match.target && match.target.drugs.length > 0;
  } catch {
    return false;
  }
}

/** `drug` is what literature searches use (a drug or target name); `registryDrug` is the registry's intervention query. */
function blindSpots(drug: string | null, cond: string | null, registryDrug: string | null): Dossier["blindSpots"] {
  const terms = [drug, cond].filter(Boolean).join(" ");
  const pubmedTerm = [drug, cond].filter(Boolean).map((x) => `(${x})`).join(" AND ");
  return [
    {
      label: "PubMed: case reports, small and unregistered studies",
      url: `https://pubmed.ncbi.nlm.nih.gov/?${new URLSearchParams({ term: pubmedTerm })}`,
      why: "Many investigator-led and off-label attempts were never registered. Only papers linked to, or citing, a registered trial are included here.",
    },
    {
      label: "Europe PMC: preprints and full text",
      url: `https://europepmc.org/search?${new URLSearchParams({ query: terms })}`,
      why: "Preprints, conference abstracts and full-text mentions are not searched.",
    },
    {
      label: "EU Clinical Trials Register",
      url: `https://www.clinicaltrialsregister.eu/ctr-search/search?${new URLSearchParams({ query: terms })}`,
      why: "European trials registered only in the EU are not included.",
    },
    {
      label: "WHO ICTRP: worldwide registries (ChiCTR, CTRI, ISRCTN, …)",
      url: "https://trialsearch.who.int/",
      why: "Trials registered only in national registries (China, India, Japan, Iran …) are not included. Search them manually.",
    },
    {
      label: "ClinicalTrials.gov (same query)",
      url: ctgovWebUrl(registryDrug, cond),
      why: "Open the same search on the registry to check it independently.",
    },
    { label: "Preclinical and negative animal data", url: null, why: "Not covered. Repurposing hypotheses often fail first in models, and those results are rarely registered anywhere." },
  ];
}

function clean(s: string | null | undefined): string | null {
  const t = (s ?? "").replace(/\s+/g, " ").trim().slice(0, 120);
  return t.length ? t : null;
}

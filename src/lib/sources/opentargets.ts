import type { ApprovedIndication, BatchDrugInfo, DrugIdentity, TargetDrug, TargetMatch } from "../types";
import { chunks, dedupeBy, titleCase } from "./chembl";
import { postJson, UpstreamError } from "./http";

/**
 * Open Targets Platform GraphQL API (EMBL-EBI and partners). The Platform's own data is CC0;
 * the drug records it serves come from ChEMBL (CC BY-SA 3.0) and keep that licence, so they
 * are shown with attribution and no derived database is redistributed.
 * https://platform-docs.opentargets.org/data-access/graphql-api
 *
 * Drug ids are ChEMBL ids, so links and the rest of TrialTrace work unchanged. Approvals are
 * the disease rows whose highest clinical stage is APPROVAL (regulatory labels, plus phase 4
 * trials, the same convention as ChEMBL's max phase 4). Unlike ChEMBL's REST API, approvals
 * recorded on a salt ("sildenafil citrate") are not rolled up into the parent, so the parent
 * and all its salts are read.
 */
const API = "https://api.platform.opentargets.org/api/v4/graphql";
const SOURCE = "Open Targets";

/* eslint-disable @typescript-eslint/no-explicit-any */

async function gql<T>(query: string, variables: Record<string, unknown>): Promise<T> {
  const res = await postJson<{ data?: T; errors?: { message: string }[] }>(SOURCE, API, { query, variables }, 15_000);
  if (res.errors?.length) throw new UpstreamError(SOURCE, res.errors[0].message);
  if (!res.data) throw new UpstreamError(SOURCE, "empty response");
  return res.data;
}

const ROWS = "indications { rows { maxClinicalStage disease { id } } }";
const LABELS = "synonyms { label source } tradeNames { label source }";
const DRUG = `id name maximumClinicalStage ${LABELS} ${ROWS}`;

/** "Co-trimoxazole", "co trimoxazole" and "COTRIMOXAZOLE" compare equal. */
export const drugKey = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, "");

/** Open Targets clinical stage → ChEMBL-style max phase. */
export function phaseOf(stage: string | null | undefined): number | null {
  switch (stage) {
    case "APPROVAL":
    case "PHASE_4":
      return 4;
    case "PHASE_3":
    case "PHASE_2_3":
      return 3;
    case "PHASE_2":
    case "PHASE_1_2":
      return 2;
    case "PHASE_1":
      return 1;
    case "EARLY_PHASE_1":
      return 0.5;
    default:
      return null;
  }
}

/** Labels from ChEMBL only. Open Targets also lists names mined from trial records ("AACT"), which include other drugs. */
function labelsOf(d: any): string[] {
  return [...(d?.synonyms ?? []), ...(d?.tradeNames ?? [])].filter((s: any) => s.source === "ChEMBL").map((s: any) => s.label as string);
}

function approvedDiseaseIds(drugs: any[]): string[] {
  const ids = drugs.flatMap((d) => (d?.indications?.rows ?? []).filter((r: any) => r.maxClinicalStage === "APPROVAL").map((r: any) => r.disease?.id as string));
  return [...new Set(ids.filter(Boolean))];
}

/** Names, MeSH cross-references and exact synonyms for the approved diseases (one request per 200). */
async function describeDiseases(ids: string[]): Promise<Map<string, ApprovedIndication>> {
  const out = new Map<string, ApprovedIndication>();
  const pages = await Promise.all(
    chunks(ids, 200).map((chunk) => gql<{ diseases: any[] }>("query($ids:[String!]!){ diseases(efoIds:$ids){ id name dbXRefs synonyms { relation terms } } }", { ids: chunk })),
  );
  for (const d of pages.flatMap((p) => p.diseases ?? [])) {
    out.set(d.id, {
      id: d.id,
      term: d.name,
      mesh: [...new Set<string>((d.dbXRefs ?? []).filter((x: string) => /^mesh:/i.test(x)).map((x: string) => x.slice(5)))],
      synonyms: (d.synonyms ?? []).filter((s: any) => s.relation === "hasExactSynonym").flatMap((s: any) => s.terms as string[]),
    });
  }
  return out;
}

const pick = (ids: string[], diseases: Map<string, ApprovedIndication>) => ids.map((id) => diseases.get(id)).filter((x): x is ApprovedIndication => !!x);

/** "HMGCR"; a complex of 50 subunits becomes "MT-ND6, NDUFA10, NDUFS8, MT-ND4L, NDUFA6 +45". */
function targetList(symbols: string[]): string | null {
  if (symbols.length === 0) return null;
  return symbols.length > 5 ? `${symbols.slice(0, 5).join(", ")} +${symbols.length - 5}` : symbols.join(", ");
}

/** A molecule and its salts: everything whose approvals count for it. */
const family = (d: any): any[] => [d, ...(d?.childMolecules ?? [])];

export async function resolveDrug(query: string): Promise<DrugIdentity | null> {
  const q = query.trim();
  const want = drugKey(q);

  // 1. Candidates: free-text search (relevance order) plus the id mapper, which also knows trade names.
  const found = await gql<any>(
    `query($q:String!){
      search(queryString:$q, entityNames:["drug"], page:{index:0,size:10}){ hits { id name } }
      mapIds(queryTerms:[$q], entityNames:["drug"]){ mappings { hits { id name } } }
    }`,
    { q },
  );
  const hits: { id: string; name: string }[] = dedupeBy(
    [...(found.search?.hits ?? []), ...(found.mapIds?.mappings ?? []).flatMap((m: any) => m.hits ?? [])],
    (h) => h.id,
  );
  if (hits.length === 0) return null;

  // 2. The hit must actually be this drug: same name, or a ChEMBL synonym or trade name.
  //    No fuzzy fallback: a wrong guess would pull another drug's trials in through its synonyms.
  let chosen = hits.find((h) => drugKey(h.name) === want)?.id;
  if (!chosen) {
    const { drugs } = await gql<{ drugs: any[] }>(`query($ids:[String!]!){ drugs(chemblIds:$ids){ id ${LABELS} } }`, { ids: hits.map((h) => h.id) });
    chosen = drugs.find((d) => labelsOf(d).some((l) => drugKey(l) === want))?.id;
  }
  if (!chosen) return null;

  // Approved forms kept as separate, unlinked records ("LITHIUM" vs "LITHIUM CARBONATE"): checked below.
  const lower = q.toLowerCase();
  const maybeRelated = hits.filter((h) => h.id !== chosen && h.name.toLowerCase().startsWith(`${lower} `)).map((h) => h.id);

  // 3. Details for the chosen molecule (or its parent, if a salt was searched) and its salts.
  const { drugs } = await gql<{ drugs: any[] }>(
    `query($ids:[String!]!){ drugs(chemblIds:$ids){
      ${DRUG} childMolecules { ${DRUG} }
      parentMolecule { ${DRUG} childMolecules { ${DRUG} } mechanismsOfAction { rows { mechanismOfAction targets { approvedSymbol } } } }
      mechanismsOfAction { rows { mechanismOfAction targets { approvedSymbol } } }
    } }`,
    { ids: [chosen, ...maybeRelated] },
  );
  const rootOf = (d: any) => d.parentMolecule ?? d;
  const main = rootOf(drugs.find((d) => d.id === chosen));
  const related = dedupeBy(
    drugs
      .filter((d) => d.id !== chosen)
      .map(rootOf)
      .filter((d: any) => d.id !== main.id && d.maximumClinicalStage === "APPROVAL"),
    (d: any) => d.id,
  ).slice(0, 3);

  const molecules = [...family(main), ...related.flatMap(family)];
  const diseases = await describeDiseases(approvedDiseaseIds(molecules));
  const phases = molecules.map((m) => phaseOf(m.maximumClinicalStage)).filter((x): x is number => x !== null);

  const synonyms = new Set<string>([q]);
  for (const m of molecules) {
    if (m.name) synonyms.add(titleCase(m.name));
    for (const l of labelsOf(m)) synonyms.add(l);
  }

  return {
    query: q,
    source: "Open Targets",
    chemblId: main.id,
    name: titleCase(main.name ?? q),
    maxPhase: phases.length ? Math.max(...phases) : null,
    firstApproval: null, // not served by Open Targets
    synonyms: [...synonyms].sort((a, b) => a.localeCompare(b)),
    approvedIndications: pick(approvedDiseaseIds(molecules), diseases),
    mechanisms: dedupeBy(
      (main.mechanismsOfAction?.rows ?? []).map((r: any) => ({
        action: r.mechanismOfAction as string,
        target: targetList((r.targets ?? []).map((t: any) => t.approvedSymbol).filter(Boolean)),
      })),
      (m: { action: string; target: string | null }) => m.action,
    ),
    relatedForms: related.map((r: any) => ({ chemblId: r.id, name: titleCase(r.name) })),
  };
}

/**
 * Batch-resolve many drug names (MeSH intervention terms in a condition search) to approvals.
 * Exact name match only, like the ChEMBL path: unmatched drugs show "approval status unknown".
 */
export async function resolveDrugsBatch(names: string[]): Promise<Map<string, BatchDrugInfo>> {
  const upper = [...new Set(names.map((n) => n.trim().toUpperCase()))].filter(Boolean);
  const out = new Map<string, BatchDrugInfo>();
  if (upper.length === 0) return out;

  const { mapIds } = await gql<any>(`query($q:[String!]!){ mapIds(queryTerms:$q, entityNames:["drug"]){ mappings { term hits { id name } } } }`, { q: upper });
  const matchedId = new Map<string, { id: string; name: string }>();
  for (const m of mapIds?.mappings ?? []) {
    const hit = (m.hits ?? []).find((h: any) => drugKey(h.name) === drugKey(m.term));
    if (hit) matchedId.set(m.term.toUpperCase(), hit);
  }
  const ids = [...new Set([...matchedId.values()].map((h) => h.id))];
  if (ids.length === 0) return out;

  // Parallel chunks: each drug's indication list can be long.
  const pages = await Promise.all(
    chunks(ids, 30).map((chunk) =>
      gql<{ drugs: any[] }>(
        `query($ids:[String!]!){ drugs(chemblIds:$ids){
          id name maximumClinicalStage ${ROWS} childMolecules { id maximumClinicalStage ${ROWS} }
          parentMolecule { id name maximumClinicalStage ${ROWS} childMolecules { id maximumClinicalStage ${ROWS} } }
        } }`,
        { ids: chunk },
      ),
    ),
  );
  const byId = new Map(pages.flatMap((p) => p.drugs ?? []).map((d) => [d.id as string, d]));
  const roots = [...byId.values()].map((d) => d.parentMolecule ?? d);
  const diseases = await describeDiseases(approvedDiseaseIds(roots.flatMap(family)));

  for (const [term, hit] of matchedId) {
    const d = byId.get(hit.id);
    if (!d) continue;
    const root = d.parentMolecule ?? d;
    const phases = family(root)
      .map((m) => phaseOf(m.maximumClinicalStage))
      .filter((x): x is number => x !== null);
    out.set(term, {
      chemblId: root.id,
      name: titleCase(hit.name),
      maxPhase: phases.length ? Math.max(...phases) : null,
      approved: pick(approvedDiseaseIds(family(root)), diseases),
    });
  }
  return out;
}

// ---------------------------------------------------------------------------
// Targets: the drugs that act on a gene or protein.

/** Large targets (EGFR has 80) are capped so the registry query stays a sensible size. */
export const MAX_TARGET_DRUGS = 100;

export interface TargetHit {
  id: string;
  symbol: string;
  name: string;
  /** Search relevance (search results only). */
  score?: number;
}

/** Targets Open Targets' search ranks for the text, best first. Loose: callers filter. */
export async function searchTargets(q: string, size = 6): Promise<TargetHit[]> {
  const { search } = await gql<any>(
    `query($q:String!,$n:Int!){ search(queryString:$q, entityNames:["target"], page:{index:0,size:$n}){ hits { id name description score } } }`,
    { q, n: size },
  );
  return (search?.hits ?? []).map((h: any) => ({ id: h.id, symbol: h.name, name: h.description ?? "", score: h.score ?? 0 }));
}

const TARGET_LABELS = "id approvedSymbol approvedName symbolSynonyms { label } nameSynonyms { label }";

/**
 * Which target does the text name? The approved symbol or name, or else a synonym ("HER1" is
 * EGFR) when exactly one candidate has it. No fuzzy fallback: a near miss returns candidates
 * for the user to pick from, rather than another target's drugs.
 */
async function chooseTarget(q: string): Promise<{ id: string | null; candidates: TargetHit[] }> {
  const want = drugKey(q);
  const found = await gql<any>(
    `query($q:String!){
      search(queryString:$q, entityNames:["target"], page:{index:0,size:10}){ hits { id name description } }
      mapIds(queryTerms:[$q], entityNames:["target"]){ mappings { hits { id name } } }
    }`,
    { q },
  );
  const hits: TargetHit[] = (found.search?.hits ?? []).map((h: any) => ({ id: h.id, symbol: h.name, name: h.description ?? "" }));
  const mapped: string[] = (found.mapIds?.mappings ?? []).flatMap((m: any) => (m.hits ?? []).map((h: any) => h.id as string));
  const candidates = hits.slice(0, 5);

  const bySymbol = hits.find((h) => drugKey(h.symbol) === want);
  if (bySymbol) return { id: bySymbol.id, candidates };

  const ids = [...new Set([...hits.map((h) => h.id), ...mapped])];
  if (ids.length === 0) return { id: null, candidates };
  const { targets } = await gql<{ targets: any[] }>(`query($ids:[String!]!){ targets(ensemblIds:$ids){ ${TARGET_LABELS} } }`, { ids });
  const exact = targets.find((t) => drugKey(t.approvedSymbol ?? "") === want || drugKey(t.approvedName ?? "") === want);
  if (exact) return { id: exact.id, candidates };
  const bySynonym = targets.filter((t) => [...(t.symbolSynonyms ?? []), ...(t.nameSynonyms ?? [])].some((s: any) => drugKey(s.label ?? "") === want));
  if (bySynonym.length === 1) return { id: bySynonym[0].id, candidates };
  return { id: null, candidates };
}

/** Salt and hydrate words that are not part of a drug's searchable name. */
const FORM_SUFFIX = /\s+(anhydrous|free (base|acid)|(mono|di|tri|sesqui|hemi)?hydrate)$/i;

/** The name to search the registry with: lower case, form words dropped ("dacomitinib anhydrous" → "dacomitinib"). */
export const registryName = (name: string) => name.toLowerCase().replace(FORM_SUFFIX, "").trim();

/**
 * The drugs Open Targets lists as acting on a target ("drugs and clinical candidates"), each as
 * its parent molecule with salts merged in, plus synonyms and approvals for judging their trials.
 */
export async function resolveTarget(query: string): Promise<TargetMatch> {
  const q = query.trim();
  const { id, candidates } = await chooseTarget(q);
  if (!id) return { target: null, candidates: candidates.map(({ symbol, name }) => ({ symbol, name })) };

  const MOA = "mechanismsOfAction { rows { mechanismOfAction actionType targets { id } } }";
  const { target } = await gql<any>(
    `query($id:String!){ target(ensemblId:$id){ id approvedSymbol approvedName
      drugAndClinicalCandidates { rows { drug {
        ${DRUG} ${MOA} childMolecules { ${DRUG} }
        parentMolecule { ${DRUG} ${MOA} childMolecules { ${DRUG} } }
      } } }
    } }`,
    { id },
  );
  if (!target) return { target: null, candidates: [] };

  // 1. Parent molecules: a salt listed on its own counts for its parent.
  const roots = new Map<string, any>();
  for (const row of target.drugAndClinicalCandidates?.rows ?? []) {
    const d = row?.drug;
    if (!d) continue;
    const root = d.parentMolecule ?? d;
    if (!roots.has(root.id)) roots.set(root.id, root);
  }
  // 2. Salts kept as separate, unlinked records ("INCLISIRAN SODIUM" next to "INCLISIRAN") join their base.
  const groups = new Map<string, any[]>();
  const byName = new Map([...roots.values()].map((r) => [String(r.name ?? "").toLowerCase(), r]));
  for (const r of roots.values()) {
    const name = String(r.name ?? "").toLowerCase();
    const base = [...byName.keys()].find((n) => n !== name && name.startsWith(`${n} `));
    const into = base ? byName.get(base)! : r;
    groups.set(into.id, [...(groups.get(into.id) ?? []), ...family(r)]);
  }

  const diseases = await describeDiseases(approvedDiseaseIds([...groups.values()].flat()));
  const drugs: TargetDrug[] = [...groups.entries()].map(([rootId, molecules]) => {
    const root = roots.get(rootId);
    const phases = molecules.map((m) => phaseOf(m.maximumClinicalStage)).filter((x): x is number => x !== null);
    const moa = (root.mechanismsOfAction?.rows ?? []).find((m: any) => (m.targets ?? []).some((t: any) => t.id === target.id));
    const synonyms = new Set<string>();
    for (const m of molecules) {
      if (m.name) synonyms.add(titleCase(m.name));
      for (const l of labelsOf(m)) synonyms.add(l);
    }
    return {
      chemblId: root.id,
      name: titleCase(root.name ?? root.id),
      maxPhase: phases.length ? Math.max(...phases) : null,
      action: moa?.actionType ? String(moa.actionType).toLowerCase().replace(/\brnai\b/, "RNAi") : null,
      mechanism: moa?.mechanismOfAction ?? null,
      synonyms: [...synonyms].sort((a, b) => a.localeCompare(b)),
      approved: pick(approvedDiseaseIds(molecules), diseases),
    };
  });
  drugs.sort((a, b) => (b.maxPhase ?? 0) - (a.maxPhase ?? 0) || a.name.localeCompare(b.name));

  return {
    target: {
      query: q,
      source: "Open Targets",
      id: target.id,
      symbol: target.approvedSymbol,
      name: target.approvedName,
      drugs: drugs.slice(0, MAX_TARGET_DRUGS),
      totalDrugs: drugs.length,
    },
    candidates: [],
  };
}

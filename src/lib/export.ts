import type { AssessedTrial, Dossier, DrugRole } from "./types";
import { buildGroups, countVerdicts, countedTrials, groupsByDrug, headline, phaseLabel } from "./analyze";
import { VERDICT_META, VERDICT_ORDER } from "./classify/verdict";
import { REASON_LABEL } from "./classify/stopReasons";
import { ctgovStudyUrl, pubmedUrl } from "./links";

const PUB_SOURCE = { RESULT: "results, linked by the sponsor", DERIVED: "auto-linked by NLM", FOUND: "found in PubMed, not linked by the registry" } as const;

/** Pure exporters: the same dossier always produces the same files. */

const subject = (d: Dossier) => [d.target ? `${d.target.symbol} (target)` : (d.drug?.name ?? d.query.drug), d.query.condition].filter(Boolean).join(" × ");
export const exportBaseName = (d: Dossier) =>
  `trialtrace_${subject(d)
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "")}_${d.generatedAt.slice(0, 10)}`;

const mdEscape = (s: string) => s.replace(/\|/g, "\\|").replace(/\n/g, " ");
const years = (t: AssessedTrial) => [t.startDate?.slice(0, 4), (t.completionDate ?? t.primaryCompletionDate)?.slice(0, 4)].filter(Boolean).join("–");

/** Drug searches whose "drug" is really a target. */
export const targetHintText = (d: Dossier) =>
  `“${d.query.drug}” is a target (${d.targetHint?.name}), not a drug, so these are trials that mention it by name. A target search covers every drug acting on it.`;

export function toMarkdown(d: Dossier, roles: DrugRole[]): string {
  const h = headline(d, { roles });
  const trials = countedTrials(d, { roles });
  const counts = countVerdicts(trials);
  const out: string[] = [];

  out.push(`# TrialTrace evidence dossier: ${subject(d)}`, "");
  out.push(`*Generated ${d.generatedAt.replace("T", " ").slice(0, 16)} UTC · ClinicalTrials.gov data as of ${d.registryVersion?.slice(0, 10) ?? "n/a"} · classifier \`${d.classifierVersion}\`*`, "");
  out.push(`> **${h.title}**`, ">");
  for (const s of h.sentences) out.push(`> - ${s}`);
  out.push("");

  const caveats = [...(d.targetHint ? [targetHintText(d)] : []), ...d.warnings];
  if (caveats.length) {
    out.push("**Caveats**", "");
    for (const w of caveats) out.push(`- ${w}`);
    out.push("");
  }

  out.push("## Outcomes", "", "| Outcome | Trials | Meaning |", "|---|---:|---|");
  for (const v of VERDICT_ORDER) if (counts[v]) out.push(`| ${VERDICT_META[v].label} | ${counts[v]} | ${VERDICT_META[v].description} |`);
  out.push("");

  if (d.drug) {
    out.push(`## Drug: ${d.drug.name}`, "");
    out.push(`- ChEMBL: ${d.drug.chemblId} (max phase ${d.drug.maxPhase ?? "?"}${d.drug.firstApproval ? `, first approval ${d.drug.firstApproval}` : ""})`);
    out.push(`- Approved indications (${d.drug.source}): ${d.drug.approvedIndications.map((m) => m.term).join("; ") || "none recorded"}`);
    if (d.drug.mechanisms.length) out.push(`- Mechanism: ${d.drug.mechanisms.map((m) => m.action).join("; ")}`);
    out.push(`- Counted roles: ${roles.join(", ")}`, "");
  }

  if (d.target) {
    const t = d.target;
    out.push(`## Target: ${t.symbol}`, "");
    out.push(`- ${t.name} (Ensembl ${t.id}, ${t.source})`);
    out.push(`- Drugs searched (${t.drugs.length}${t.totalDrugs > t.drugs.length ? ` of ${t.totalDrugs}` : ""}): ${t.drugs.map((x) => `${x.name} (${x.chemblId}, ${x.maxPhase === 4 ? "approved" : x.maxPhase != null ? `phase ${x.maxPhase}` : "phase unknown"}${x.action ? `, ${x.action}` : ""})`).join("; ")}`);
    out.push(`- Counted roles: ${groupsByDrug(d) ? "investigational" : roles.join(", ")}`, "");
  }

  if (d.mode !== "pair") {
    const byDrug = groupsByDrug(d);
    const groups = buildGroups(d, trials).slice(0, 60);
    out.push(`## ${byDrug ? "Drugs tried" : "Indications tried"} (top ${groups.length})`, "");
    out.push(`| ${byDrug ? "Drug" : "Condition"} | Approval | Trials | Evidence against | Never answered | Years |`, "|---|---|---:|---:|---:|---|");
    for (const g of groups) {
      const neg = g.counts.safety_stop + g.counts.efficacy_stop + g.counts.null_result + g.counts.superseded;
      const open = g.counts.not_tested;
      const appr = g.approval === "exact" ? "approved" : g.approval === "narrower" ? "subtype of approved" : g.approval === "none" ? (byDrug && !g.approvedAnywhere ? "unapproved drug" : "off-label") : "unknown";
      out.push(`| ${mdEscape(g.label)} | ${appr} | ${g.trials.length} | ${neg} | ${open} | ${g.firstYear ?? ""}–${g.lastYear ?? ""} |`);
    }
    out.push("");
  }

  out.push(`## Trials (${trials.length})`, "", "| Trial | Phase | Status | Outcome | Stated reason | n | Years |", "|---|---|---|---|---|---:|---|");
  const sorted = [...trials].sort((a, b) => VERDICT_ORDER.indexOf(a.verdict) - VERDICT_ORDER.indexOf(b.verdict) || (b.startDate ?? "").localeCompare(a.startDate ?? ""));
  for (const t of sorted) {
    out.push(
      `| [${t.nctId}](${ctgovStudyUrl(t.nctId)}) ${mdEscape(t.title)} | ${phaseLabel(t.phases)} | ${t.status.toLowerCase()} | ${VERDICT_META[t.verdict].label} | ${t.stop ? mdEscape(t.stop.text) : ""} | ${t.enrollment ?? ""} | ${years(t)} |`,
    );
  }
  out.push("");

  const pubs = trials.flatMap((t) => t.publications.map((p) => ({ ...p, nctId: t.nctId })));
  if (pubs.length) {
    out.push(`## Publications (${pubs.length})`, "");
    for (const p of pubs) out.push(`- ${p.citation}${p.pmid ? ` [PMID ${p.pmid}](${pubmedUrl(p.pmid)})` : ""} (${p.nctId}, ${PUB_SOURCE[p.type]})`);
    out.push("");
  }

  out.push("## Coverage", "");
  for (const c of d.coverage) out.push(`- **${c.source}**: ${c.searched}. Retrieved ${c.retrieved}${c.totalAvailable != null ? ` of ${c.totalAvailable}` : ""}${c.truncated ? " (truncated)" : ""}.`);
  out.push("", "**Not searched:**", "");
  for (const b of d.blindSpots) out.push(`- ${b.label}${b.url ? ` (${b.url})` : ""}: ${b.why}`);
  out.push("");

  out.push("## Method", "");
  out.push(
    "Trials come from the ClinicalTrials.gov API v2 (interventional studies only). For each trial, TrialTrace checks whether the drug is the tested intervention (not background or comparator) from its arm assignments, compares the trial's condition with the drug's approved indications (Open Targets, with ChEMBL as backup) using the MeSH hierarchy, sorts the free-text stop reason into categories with deterministic, auditable rules, and summarises posted primary-outcome p-values. “Significant” means p < 0.05 on a posted analysis; direction of effect is not interpreted. No statement in this report was generated by a language model.",
  );
  out.push("", `Stop-reason categories: ${Object.values(REASON_LABEL).join(", ")}.`, "");
  out.push("---", "*Research use only. Not medical advice. Registry records can be incomplete or out of date. Verify every claim against the linked source.*");
  return out.join("\n");
}

const csvCell = (v: unknown) => {
  const s = v === null || v === undefined ? "" : String(v);
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};

export function toCsv(d: Dossier): string {
  const cols = [
    "nct_id",
    "title",
    "verdict",
    "status",
    "why_stopped",
    "stop_reasons",
    "primary_result",
    "phases",
    "enrollment",
    "enrollment_type",
    "start_date",
    "completion_date",
    "sponsor",
    "sponsor_class",
    "conditions",
    "condition_mesh",
    "area",
    "role",
    "approval",
    "drugs",
    "co_interventions",
    "has_results",
    "pmids",
    "url",
  ];
  const rows = d.trials.map((t) =>
    [
      t.nctId,
      t.title,
      t.verdict,
      t.status,
      t.whyStopped,
      t.stop?.reasons.join(";"),
      t.primaryResult,
      t.phases.join(";"),
      t.enrollment,
      t.enrollmentType,
      t.startDate,
      t.completionDate ?? t.primaryCompletionDate,
      t.sponsor,
      t.sponsorClass,
      t.conditions.join(";"),
      t.conditionMesh.map((m) => m.term).join(";"),
      t.area,
      groupsByDrug(d) ? "" : t.role,
      t.approval ?? "",
      t.drugs.map((x) => `${x.label}${x.approval ? `(${x.approval})` : ""}`).join(";"),
      t.coInterventions.join(";"),
      t.hasResults,
      t.publications.map((p) => p.pmid).filter(Boolean).join(";"),
      ctgovStudyUrl(t.nctId),
    ]
      .map(csvCell)
      .join(","),
  );
  return [cols.join(","), ...rows].join("\n");
}

export function toRis(d: Dossier, roles: DrugRole[]): string {
  const trials = countedTrials(d, { roles });
  const out: string[] = [];
  for (const t of trials) {
    out.push("TY  - DBASE", `TI  - ${t.title}`, `AU  - ${t.sponsor ?? "Unknown sponsor"}`, `AN  - ${t.nctId}`, `DB  - ClinicalTrials.gov`, `UR  - ${ctgovStudyUrl(t.nctId)}`);
    if (t.startDate) out.push(`PY  - ${t.startDate.slice(0, 4)}`);
    out.push(`N1  - TrialTrace outcome: ${VERDICT_META[t.verdict].label}${t.whyStopped ? `; why stopped: ${t.whyStopped}` : ""}`, "ER  - ", "");
    for (const p of t.publications) {
      out.push("TY  - JOUR", `TI  - ${p.citation}`, `N1  - ${p.type === "FOUND" ? "Cites" : "Linked to"} ${t.nctId} (${PUB_SOURCE[p.type]})`);
      if (p.pmid) out.push(`AN  - PMID:${p.pmid}`, `UR  - ${pubmedUrl(p.pmid)}`);
      out.push("ER  - ", "");
    }
  }
  return out.join("\n");
}

export function download(filename: string, content: string, type: string) {
  const blob = new Blob([content], { type });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

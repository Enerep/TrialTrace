import type { ApprovalRelation, AssessedTrial, Dossier, DrugRole, Verdict, VerdictFamily } from "./types";
import { VERDICT_META, VERDICT_ORDER } from "./classify/verdict";

export interface ViewOptions {
  /** Which drug roles count (drug/pair mode). Default: investigational only. */
  roles: DrugRole[];
}

export const DEFAULT_VIEW: ViewOptions = { roles: ["investigational"] };

/** Condition searches, and target searches within a condition, compare drugs; the rest compare conditions. */
export const groupsByDrug = (d: Pick<Dossier, "mode">) => d.mode === "condition" || d.mode === "target_pair";

/** What was searched as the drug, for sentences: "Metformin", or "drugs acting on PCSK9". */
export function subjectName(d: Dossier, capital = false): string {
  if (d.target) return `${capital ? "Drugs" : "drugs"} acting on ${d.target.symbol}`;
  return d.drug?.name ?? d.query.drug ?? "";
}

export function countedTrials(d: Dossier, opts: ViewOptions = DEFAULT_VIEW): AssessedTrial[] {
  if (groupsByDrug(d)) return d.trials.filter((t) => t.drugs.some((x) => x.role === "investigational"));
  return d.trials.filter((t) => opts.roles.includes(t.role));
}

export function emptyCounts(): Record<Verdict, number> {
  return Object.fromEntries(VERDICT_ORDER.map((v) => [v, 0])) as Record<Verdict, number>;
}

export function countVerdicts(trials: AssessedTrial[]): Record<Verdict, number> {
  const c = emptyCounts();
  for (const t of trials) c[t.verdict]++;
  return c;
}

export function familyCounts(c: Record<Verdict, number>): Record<VerdictFamily, number> {
  const f: Record<VerdictFamily, number> = { negative: 0, untested: 0, signal: 0, elsewhere: 0, unknown: 0, ongoing: 0 };
  for (const v of VERDICT_ORDER) f[VERDICT_META[v].family] += c[v];
  return f;
}

export const PHASE_RANK: Record<string, number> = { EARLY_PHASE1: 0.5, PHASE1: 1, PHASE2: 2, PHASE3: 3, PHASE4: 4, NA: 0 };
export const phaseRank = (t: AssessedTrial) => Math.max(0, ...t.phases.map((p) => PHASE_RANK[p] ?? 0));
export function phaseLabel(phases: string[]): string {
  if (!phases.length || (phases.length === 1 && phases[0] === "NA")) return "N/A";
  return phases.map((p) => p.replace("EARLY_PHASE1", "Early Ph1").replace(/^PHASE(\d)$/, "Ph$1")).join("/");
}
export const phaseName = (rank: number) => (rank >= 1 ? `Phase ${Math.floor(rank)}` : rank > 0 ? "Early Phase 1" : "no phase");

/** Participants who actually took part (ACTUAL enrollment only — estimates are excluded). */
export const actualParticipants = (ts: AssessedTrial[]) => ts.reduce((s, t) => s + (t.enrollmentType === "ACTUAL" && t.enrollment ? t.enrollment : 0), 0);

// ---------------------------------------------------------------------------
// Groups: indications (drug mode) or drugs (condition mode)

export interface Group {
  key: string;
  label: string;
  area: string;
  trials: AssessedTrial[];
  counts: Record<Verdict, number>;
  maxPhase: number;
  participants: number;
  /** By condition: relation to the drug's approved indications. By drug: relation of the drug to this condition. */
  approval: ApprovalRelation | null;
  /** By drug: is the drug approved for anything (i.e. would this be repurposing)? */
  approvedAnywhere: boolean | null;
  firstYear: number | null;
  lastYear: number | null;
}

const APPROVAL_RANK: Record<string, number> = { null: 0, none: 1, narrower: 2, exact: 3 };

const year = (d: string | null) => (d ? Number(d.slice(0, 4)) : null);

export function buildGroups(d: Dossier, trials: AssessedTrial[]): Group[] {
  const map = new Map<string, Group>();
  const add = (key: string, label: string, t: AssessedTrial, approval: ApprovalRelation | null, approvedAnywhere: boolean | null) => {
    let g = map.get(key);
    if (!g) {
      g = { key, label, area: t.area, trials: [], counts: emptyCounts(), maxPhase: 0, participants: 0, approval, approvedAnywhere, firstYear: null, lastYear: null };
      map.set(key, g);
    }
    if (g.trials.includes(t)) return;
    g.trials.push(t);
    g.counts[t.verdict]++;
    g.maxPhase = Math.max(g.maxPhase, phaseRank(t));
    if (t.enrollmentType === "ACTUAL" && t.enrollment) g.participants += t.enrollment;
    if (APPROVAL_RANK[approval ?? "null"] > APPROVAL_RANK[g.approval ?? "null"]) g.approval = approval;
    const y0 = year(t.startDate);
    const y1 = year(t.completionDate ?? t.primaryCompletionDate ?? t.lastUpdate);
    if (y0) g.firstYear = g.firstYear ? Math.min(g.firstYear, y0) : y0;
    if (y1) g.lastYear = g.lastYear ? Math.max(g.lastYear, y1) : y1;
  };

  for (const t of trials) {
    if (groupsByDrug(d)) {
      for (const x of t.drugs) if (x.role === "investigational") add(x.key, x.label, t, x.approval, x.approvedAnywhere);
    } else {
      const m = t.conditionMesh[0];
      const label = m?.term ?? t.conditions[0] ?? "Unspecified condition";
      add((m?.id ?? label).toLowerCase(), label, t, t.approval, null);
    }
  }
  return [...map.values()].sort((a, b) => b.trials.length - a.trials.length || a.label.localeCompare(b.label));
}

// ---------------------------------------------------------------------------
// Headline: deterministic sentences. No language model, every number is clickable.

export interface Headline {
  answer: "yes" | "no" | "not_as_test";
  title: string;
  sentences: string[];
  counted: number;
  excluded: number;
}

const plural = (n: number, one: string, many = `${one}s`) => `${n.toLocaleString("en-US")} ${n === 1 ? one : many}`;

function listJoin(parts: string[]): string {
  if (parts.length <= 1) return parts.join("");
  return `${parts.slice(0, -1).join(", ")} and ${parts[parts.length - 1]}`;
}

export function headline(d: Dossier, opts: ViewOptions = DEFAULT_VIEW): Headline {
  const counted = countedTrials(d, opts);
  const excluded = d.trials.length - counted.length;
  const c = countVerdicts(counted);
  const drug = subjectName(d);
  const Drug = subjectName(d, true);
  const cond = d.query.condition ?? "";
  const isTarget = d.mode === "target" || d.mode === "target_pair";

  if (counted.length === 0) {
    if (d.trials.length > 0 && d.mode !== "condition") {
      return {
        answer: "not_as_test",
        title: `${Drug} ${isTarget ? "show" : "shows"} up in ${plural(d.trials.length, "trial")}${cond ? ` for ${cond}` : ""}, but never as the drug being tested.`,
        sentences: [`In these trials ${isTarget ? "they are" : "it is"} background therapy, an active comparator, or only mentioned. ${groupsByDrug(d) ? "Open the trial list to inspect them." : "Use the role filter to inspect them."}`],
        counted: 0,
        excluded,
      };
    }
    return {
      answer: "no",
      title: d.mode === "pair" || d.mode === "target_pair" ? `No registered interventional trials of ${drug} in ${cond} found.` : d.mode === "target" ? `No registered interventional trials of ${drug} found.` : `No registered interventional trials found.`,
      sentences: ["Not found here doesn't mean never tried. Check the blind spots below before concluding this is untested."],
      counted: 0,
      excluded,
    };
  }

  const sentences: string[] = [];
  const neg = listJoin(
    [
      c.safety_stop && `${c.safety_stop} stopped for safety`,
      c.efficacy_stop && `${c.efficacy_stop} stopped for futility`,
      c.null_result && `${c.null_result} completed with a null primary result`,
      c.superseded && `${c.superseded} superseded by other evidence`,
    ].filter(Boolean) as string[],
  );
  if (neg) sentences.push(`Evidence against: ${neg}.`);

  if (c.not_tested) {
    sentences.push(
      `${plural(c.not_tested, "trial")} ended before answering the question (withdrawn, or stopped for recruitment, funding, business or logistics reasons). These hypotheses may still be open.`,
    );
  }
  const sig = c.significant + c.early_benefit;
  if (sig) sentences.push(`${plural(sig, "trial")} reported a statistically significant primary difference or stopped for benefit. Direction and clinical relevance need reading.`);
  const unknown = listJoin(
    [
      c.stopped_unclear && `${c.stopped_unclear} stopped without a stated or classifiable reason`,
      c.published && `${c.published} with outcomes only in papers or descriptive results`,
      c.silent && `${c.silent} completed but silent`,
      c.lapsed && `${c.lapsed} lapsed`,
    ].filter(Boolean) as string[],
  );
  if (unknown) sentences.push(`Unclear from the registry: ${unknown}.`);
  if (c.ongoing) sentences.push(`${plural(c.ongoing, "trial is", "trials are")} still ongoing.`);

  const maxPhase = Math.max(...counted.map(phaseRank));
  const people = actualParticipants(counted);
  sentences.push(`Furthest stage reached: ${phaseName(maxPhase)}${people ? ` · ${people.toLocaleString("en-US")} participants actually enrolled` : ""}.`);

  let title: string;
  if (d.mode === "target_pair") {
    const groups = buildGroups(d, counted);
    title = `Yes. ${Drug} have been tested in ${cond} in ${plural(counted.length, "registered trial")}.`;
    sentences.unshift(`Drugs tested: ${drugList(groups)}.`);
    const approved = groups.filter((g) => g.approval === "exact" || g.approval === "narrower");
    const repurposed = groups.filter((g) => g.approvedAnywhere && g.approval === "none");
    if (repurposed.length) sentences.splice(1, 0, `${plural(repurposed.length, "is an approved drug", "are approved drugs")} for other conditions. Those trials are repurposing attempts.`);
    else if (approved.length === groups.length) sentences.splice(1, 0, `Note: ${cond} is an approved indication (or a subtype of one) for every drug here, so this isn't repurposing.`);
  } else if (d.mode === "target") {
    const groups = buildGroups(d, counted);
    title = `${Drug} have been tested in ${plural(counted.length, "trial")} across ${plural(groups.length, "condition")}.`;
    const byDrug = drugCounts(counted);
    const listed = d.target?.drugs.length ?? 0;
    const off = groups.filter((g) => g.approval === "none");
    const offTrials = counted.filter((t) => t.approval === "none").length;
    if (off.length) sentences.unshift(`${plural(off.length, "condition")} (${plural(offTrials, "trial")}) are unrelated to the approved indications of the drug being tested. Those are the repurposing attempts.`);
    sentences.unshift(`${byDrug.length} of the ${plural(listed, "drug")} Open Targets lists for ${d.target?.symbol} ${byDrug.length === 1 ? "was" : "were"} the tested drug: ${drugList(byDrug)}.`);
  } else if (d.mode === "pair") {
    title = `Yes. ${drug} has been tested in ${cond} in ${plural(counted.length, "registered trial")}.`;
    const exact = counted.filter((t) => t.approval === "exact").length;
    const narrower = counted.filter((t) => t.approval === "narrower").length;
    if (exact > counted.length / 2) sentences.unshift(`Note: ${cond} is an approved indication of ${drug} (${d.drug?.source ?? "drug records"}), so this isn't repurposing.`);
    else if (narrower > counted.length / 2) sentences.unshift(`Note: ${cond} is a subtype of an approved indication of ${drug}. Check the label before calling this repurposing.`);
  } else if (d.mode === "drug") {
    const groups = buildGroups(d, counted);
    const off = groups.filter((g) => g.approval === "none");
    const sub = groups.filter((g) => g.approval === "narrower");
    const offTrials = counted.filter((t) => t.approval === "none").length;
    title = `${drug} has been tested as the investigational drug in ${plural(counted.length, "trial")} across ${plural(groups.length, "condition")}.`;
    if (d.drug?.approvedIndications.length) {
      sentences.unshift(
        `${plural(off.length, "condition")} (${plural(offTrials, "trial")}) are unrelated to its approved indications. Those are the repurposing attempts${sub.length ? `. Another ${plural(sub.length, "condition")} are subtypes of an approved indication` : ""}.`,
      );
    }
  } else {
    const groups = buildGroups(d, counted);
    const repurposed = groups.filter((g) => g.approvedAnywhere && g.approval === "none");
    title = `${plural(groups.length, "drug")} tested in ${cond} across ${plural(counted.length, "registered trial")}.`;
    if (repurposed.length) sentences.unshift(`${plural(repurposed.length, "is an approved drug", "are approved drugs")} for other conditions. Those trials are repurposing attempts.`);
  }

  return { answer: "yes", title, sentences, counted: counted.length, excluded };
}

/** Tested-drug trial counts, most first: for listing which drugs acting on a target were tried. */
function drugCounts(trials: AssessedTrial[]): { label: string; trials: AssessedTrial[] }[] {
  const by = new Map<string, { label: string; trials: AssessedTrial[] }>();
  for (const t of trials) {
    for (const x of t.drugs) {
      if (x.role !== "investigational") continue;
      const g = by.get(x.key) ?? { label: x.label, trials: [] };
      g.trials.push(t);
      by.set(x.key, g);
    }
  }
  return [...by.values()].sort((a, b) => b.trials.length - a.trials.length || a.label.localeCompare(b.label));
}

/** "Evolocumab (120), Alirocumab (80) and 3 more" */
function drugList(groups: { label: string; trials: AssessedTrial[] }[], max = 5): string {
  const shown = groups.slice(0, max).map((g) => `${g.label} (${g.trials.length.toLocaleString("en-US")})`);
  const rest = groups.length - shown.length;
  return rest > 0 ? `${shown.join(", ")} and ${rest} more` : listJoin(shown);
}

export function trialYearSpan(t: AssessedTrial): [number, number] | null {
  const s = year(t.startDate);
  if (!s) return null;
  const e = year(t.completionDate ?? t.primaryCompletionDate) ?? s;
  return [s, Math.max(s, e)];
}

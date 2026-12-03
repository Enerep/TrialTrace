/**
 * Evaluation of the stop-reason classifier against the Open Targets expert-curated dataset
 * "clinical_trial_reason_to_stop" (Apache-2.0): 3,747 ClinicalTrials.gov "why stopped" texts,
 * each hand-labelled with one or more of 17 categories.
 * https://huggingface.co/datasets/opentargets/clinical_trial_reason_to_stop
 *
 * The two taxonomies differ, so we compare only where they mean the same thing, and we
 * score the decision TrialTrace actually makes: which outcome family a stop falls into.
 */
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { classifyStopReason, NON_SCIENTIFIC } from "../src/lib/classify/stopReasons";
import type { StopReason } from "../src/lib/types";

export const DATASET = {
  name: "opentargets/clinical_trial_reason_to_stop",
  url: "https://huggingface.co/datasets/opentargets/clinical_trial_reason_to_stop",
  revision: "2c6c46871b025d47c494f0cfc2235dcf2cadc1fd",
  licence: "Apache-2.0",
  citation: "Razuvayevskaya O, Lopez I, Dunham I, Ochoa D. Genetic factors associated with reasons for clinical trial stoppage. Nat Genet. 2024;56:1862–1867.",
};

const CACHE = join(process.cwd(), "node_modules", ".cache", "trialtrace-eval", `${DATASET.revision}.jsonl`);

export interface Row {
  text: string;
  labels: string[];
  /** Split key: the HTML-decoded text before any further cleaning, so cleaning can never move rows between halves. */
  key: string;
}

/** Download (once) the pinned revision of the dataset and parse it. */
export async function loadDataset(): Promise<Row[]> {
  if (!existsSync(CACHE)) {
    const res = await fetch(`${DATASET.url}/resolve/${DATASET.revision}/data.json`);
    if (!res.ok) throw new Error(`Dataset download failed: HTTP ${res.status}`);
    mkdirSync(dirname(CACHE), { recursive: true });
    writeFileSync(CACHE, await res.text());
  }
  return readFileSync(CACHE, "utf8")
    .split("\n")
    .filter((l) => l.trim())
    .map((l) => {
      const r = JSON.parse(l) as { text: string; label_descriptions: string[] };
      const key = unescapeHtml(r.text);
      return { text: key.replace(/Ê ?/g, " "), labels: r.label_descriptions, key }; // "Ê": a non-breaking space mis-decoded in the dataset export
    });
}

/** The dataset stores registry text HTML-escaped; the live API returns it plain. */
function unescapeHtml(s: string): string {
  return s
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
    .replace(/&amp;/g, "&");
}

/**
 * Fixed 50/50 split by a hash of the text. Rules are tuned looking only at "dev" errors;
 * the published numbers come from "test", which is never inspected example by example.
 */
export function splitOf(key: string): "dev" | "test" {
  return createHash("sha256").update(key).digest()[0] % 2 === 0 ? "dev" : "test";
}

// ---------------------------------------------------------------------------------------------
// Category mapping. Only categories that mean the same thing in both taxonomies are compared.

export type Category = "safety" | "efficacy" | "benefit" | "enrollment" | "business_funding" | "logistics" | "regulatory" | "covid";

export const CATEGORIES: { id: Category; label: string; ours: StopReason[]; theirs: string[] }[] = [
  { id: "safety", label: "Safety / tolerability", ours: ["safety"], theirs: ["Safety_Sideeffects"] },
  { id: "efficacy", label: "Lack of efficacy / futility", ours: ["efficacy"], theirs: ["Negative"] },
  { id: "benefit", label: "Early benefit", ours: ["benefit"], theirs: ["Success", "Endpoint_Met"] },
  { id: "enrollment", label: "Recruitment / enrollment", ours: ["enrollment"], theirs: ["Insufficient_Enrollment"] },
  { id: "business_funding", label: "Business / funding", ours: ["business", "funding"], theirs: ["Business_Administrative"] },
  { id: "logistics", label: "Logistics / personnel / supply", ours: ["logistics"], theirs: ["Logistics_Resources", "Study_Staff_Moved"] },
  { id: "regulatory", label: "Regulatory / ethics", ours: ["regulatory"], theirs: ["Regulatory"] },
  { id: "covid", label: "COVID-19 disruption", ours: ["covid"], theirs: ["Covid19"] },
];

// ---------------------------------------------------------------------------------------------
// Outcome families: the decision a user actually sees.

export type Family = "against" | "signal" | "unanswered" | "unclear";

const OT_UNANSWERED = ["Insufficient_Enrollment", "Business_Administrative", "Logistics_Resources", "Study_Staff_Moved", "Regulatory", "Covid19"];

/** Gold family from the curators' labels, with the same "science first" precedence TrialTrace uses. */
export function goldFamily(labels: string[]): Family {
  if (labels.includes("Safety_Sideeffects") || labels.includes("Negative")) return "against";
  if (labels.includes("Success") || labels.includes("Endpoint_Met")) return "signal";
  if (labels.some((l) => OT_UNANSWERED.includes(l))) return "unanswered";
  return "unclear";
}

/** Family TrialTrace assigns to a terminated trial with this reason (see assignVerdict). */
export function predictedFamily(primary: StopReason | null): Family {
  if (primary === "safety" || primary === "efficacy" || primary === "external") return "against";
  if (primary === "benefit") return "signal";
  if (primary && NON_SCIENTIFIC.includes(primary)) return "unanswered";
  return "unclear";
}

// ---------------------------------------------------------------------------------------------

export interface Prediction extends Row {
  split: "dev" | "test";
  reasons: StopReason[];
  primary: StopReason | null;
  gold: Family;
  predicted: Family;
}

export function predict(rows: Row[]): Prediction[] {
  return rows.map((r) => {
    const res = classifyStopReason(r.text);
    const reasons = res?.reasons ?? [];
    const primary = res?.primary ?? null;
    return { ...r, split: splitOf(r.key), reasons, primary, gold: goldFamily(r.labels), predicted: predictedFamily(primary) };
  });
}

export interface CategoryScore {
  id: Category;
  label: string;
  theirs: string[];
  support: number;
  precision: number;
  recall: number;
  f1: number;
}

export function scoreCategories(preds: Prediction[]): CategoryScore[] {
  return CATEGORIES.map((c) => {
    let tp = 0,
      fp = 0,
      fn = 0;
    for (const p of preds) {
      const gold = p.labels.some((l) => c.theirs.includes(l));
      const ours = p.reasons.some((r) => c.ours.includes(r));
      if (gold && ours) tp++;
      else if (ours) fp++;
      else if (gold) fn++;
    }
    const precision = tp + fp ? tp / (tp + fp) : 0;
    const recall = tp + fn ? tp / (tp + fn) : 0;
    const f1 = precision + recall ? (2 * precision * recall) / (precision + recall) : 0;
    return { id: c.id, label: c.label, theirs: c.theirs, support: tp + fn, precision, recall, f1 };
  });
}

export const FAMILIES: Family[] = ["against", "signal", "unanswered", "unclear"];

export interface FamilyScore {
  n: number;
  /** Rows whose gold family is decidable (not "unclear"). */
  decidable: number;
  /** Share of decidable rows put in the right family. */
  accuracy: number;
  /** confusion[gold][predicted] */
  confusion: Record<Family, Record<Family, number>>;
  /** Gold "evidence against", called "never answered": the error that would wrongly reopen a failed idea. */
  falseReassurance: { count: number; of: number; rate: number };
  /** Gold "never answered", called "evidence against": the error that would wrongly close an open idea. */
  falseAlarm: { count: number; of: number; rate: number };
}

export function scoreFamilies(preds: Prediction[]): FamilyScore {
  const confusion = Object.fromEntries(FAMILIES.map((g) => [g, Object.fromEntries(FAMILIES.map((p) => [p, 0]))])) as FamilyScore["confusion"];
  for (const p of preds) confusion[p.gold][p.predicted]++;
  const decidable = preds.filter((p) => p.gold !== "unclear");
  const correct = decidable.filter((p) => p.gold === p.predicted).length;
  const against = preds.filter((p) => p.gold === "against");
  const unanswered = preds.filter((p) => p.gold === "unanswered");
  const fr = against.filter((p) => p.predicted === "unanswered").length;
  const fa = unanswered.filter((p) => p.predicted === "against").length;
  return {
    n: preds.length,
    decidable: decidable.length,
    accuracy: decidable.length ? correct / decidable.length : 0,
    confusion,
    falseReassurance: { count: fr, of: against.length, rate: against.length ? fr / against.length : 0 },
    falseAlarm: { count: fa, of: unanswered.length, rate: unanswered.length ? fa / unanswered.length : 0 },
  };
}

import type { DrugRole, Trial } from "../types";

const PLACEBO = /\b(placebo|sham|vehicle|saline|standard (of )?care|usual care|no (intervention|treatment)|control)\b/i;
const DRUGLIKE_TYPES = new Set(["DRUG", "BIOLOGICAL", "COMBINATION_PRODUCT", "DIETARY_SUPPLEMENT", "GENETIC"]);

function escapeRe(s: string) {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/**
 * Build a matcher for a drug from its names. Short / code-like synonyms are ignored to avoid
 * false hits. Long single-word names also tolerate one typo (registries are full of
 * "Hydroxycloroquine", "Metfromin" …).
 */
export function buildDrugMatcher(names: string[]): (text: string) => boolean {
  const usable = [...new Set(names.map((n) => n.trim().toLowerCase()))].filter((n) => n.length >= 4 && /[a-z]/.test(n));
  if (usable.length === 0) return () => false;
  usable.sort((a, b) => b.length - a.length);
  const re = new RegExp(`(^|[^a-z0-9])(${usable.map(escapeRe).join("|")})([^a-z0-9]|$)`, "i");
  const fuzzyTargets = usable.filter((n) => n.length >= 9 && /^[a-z]+$/.test(n));
  return (text: string) => {
    if (re.test(text)) return true;
    if (fuzzyTargets.length === 0) return false;
    const words = text.toLowerCase().match(/[a-z]{8,}/g) ?? [];
    return words.some((w) => fuzzyTargets.some((t) => Math.abs(t.length - w.length) <= 1 && withinOneEdit(w, t)));
  };
}

/** True if a and b differ by at most one insertion, deletion, substitution or adjacent swap. */
export function withinOneEdit(a: string, b: string): boolean {
  if (a === b) return true;
  if (Math.abs(a.length - b.length) > 1) return false;
  let i = 0;
  while (i < a.length && i < b.length && a[i] === b[i]) i++;
  if (a.length === b.length) {
    if (a.slice(i + 1) === b.slice(i + 1)) return true; // substitution
    return a[i] === b[i + 1] && a[i + 1] === b[i] && a.slice(i + 2) === b.slice(i + 2); // swap
  }
  return a.length > b.length ? a.slice(i + 1) === b.slice(i) : a.slice(i) === b.slice(i + 1);
}

/** Strip the "Drug: " prefix ClinicalTrials.gov uses in arm → intervention links. */
function bare(name: string) {
  return name.replace(/^[A-Za-z_ ]+:\s*/, "").trim().toLowerCase();
}

export interface RoleResult {
  role: DrugRole;
  note: string;
  coInterventions: string[];
}

/**
 * Decide what role the queried drug plays in a trial:
 *  - investigational: in the experimental arm(s), or single-arm
 *  - background: in every arm, so the trial does not test it (e.g. "X + metformin vs placebo + metformin")
 *  - comparator: only in active-comparator arms
 *  - unmatched: the registry search returned the trial but no intervention names the drug
 */
export function assignRole(trial: Pick<Trial, "interventions" | "arms" | "interventionMesh">, matches: (text: string) => boolean): RoleResult {
  const matched = trial.interventions.filter((iv) => matches(iv.name) || iv.otherNames.some(matches));
  const others = trial.interventions
    .filter((iv) => !matched.includes(iv) && DRUGLIKE_TYPES.has(iv.type) && !PLACEBO.test(iv.name))
    .map((iv) => iv.name);
  const coInterventions = [...new Set(others)];

  if (matched.length === 0) {
    if (trial.interventionMesh.some((m) => matches(m.term))) {
      return { role: "investigational", note: "Matched via the registry's MeSH drug mapping.", coInterventions };
    }
    return { role: "unmatched", note: "Returned by registry search, but no listed intervention names this drug.", coInterventions };
  }

  const matchedNames = new Set(matched.map((m) => m.name.trim().toLowerCase()));
  const arms = trial.arms.filter((a) => a.interventionNames.length > 0);
  if (arms.length <= 1) {
    return { role: "investigational", note: arms.length === 1 ? "Single-arm trial." : "Arm details not reported.", coInterventions };
  }

  const armHasDrug = (a: (typeof arms)[number]) => a.interventionNames.some((n) => matchedNames.has(bare(n)) || matches(n));
  const withDrug = arms.filter(armHasDrug);
  const without = arms.filter((a) => !armHasDrug(a));

  if (withDrug.length === arms.length) {
    // Every arm gets the drug. Dose-comparison trials (only this drug + placebo) still test it.
    if (coInterventions.length === 0) return { role: "investigational", note: "All arms receive this drug (dose or regimen comparison).", coInterventions };
    return { role: "background", note: "Given in every arm. The trial tests something else on top of it.", coInterventions };
  }

  const isComparator = withDrug.every((a) => a.type === "ACTIVE_COMPARATOR") && without.some((a) => a.type === "EXPERIMENTAL");
  if (isComparator) return { role: "comparator", note: "Used as the active comparator, not the tested intervention.", coInterventions };

  return { role: "investigational", note: "Given in the experimental arm(s).", coInterventions };
}

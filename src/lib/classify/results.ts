import type { PostedAnalysis, PrimaryResult } from "../types";

/**
 * Parse a registry p-value string. Registries store text like "0.0112", "<0.001",
 * "> 0.05", "=0.04", "0.3 (two-sided)". Returns the numeric bound, or null if unparseable.
 */
export function parsePValue(raw: string | null | undefined): number | null {
  if (!raw) return null;
  const s = raw.replace(/\s+/g, "").replace(/,/g, ".").replace(/^p/i, "");
  const m = s.match(/^([<>≤≥=]{0,2})(\d*\.?\d+(?:e-?\d+)?)/i);
  if (!m) return null;
  const v = Number(m[2]);
  if (!Number.isFinite(v) || v < 0 || v > 1) return null;
  return v;
}

const NI_TYPES = new Set(["NON_INFERIORITY", "EQUIVALENCE", "NON_INFERIORITY_OR_EQUIVALENCE"]);

export interface PrimaryResultSummary {
  result: PrimaryResult;
  significant: number;
  tested: number;
  note: string | null;
}

/**
 * Summarise posted PRIMARY-outcome analyses.
 *
 * Deliberately conservative:
 *  - "significant" means p < 0.05 on at least one primary analysis. It does NOT mean the
 *    drug helped: the effect may favour the comparator, the comparison may be dose vs dose,
 *    and multiplicity is not adjusted. The UI says so.
 *  - Non-inferiority / equivalence analyses are not interpreted (their p-values answer a
 *    different question).
 */
export function summarisePrimaryResult(hasResults: boolean, analyses: PostedAnalysis[]): PrimaryResultSummary {
  if (!hasResults) return { result: "none", significant: 0, tested: 0, note: null };

  const superiority = analyses.filter((a) => a.pValue !== null && !NI_TYPES.has(a.nonInferiorityType ?? ""));
  const ni = analyses.filter((a) => NI_TYPES.has(a.nonInferiorityType ?? ""));

  if (superiority.length === 0) {
    if (ni.length > 0) {
      return { result: "noninferiority", significant: 0, tested: 0, note: "Only non-inferiority/equivalence analyses posted — not interpreted." };
    }
    return { result: "descriptive", significant: 0, tested: 0, note: "Results posted without a statistical test on the primary outcome." };
  }

  const significant = superiority.filter((a) => (a.pValue as number) < 0.05).length;
  const tested = superiority.length;
  if (significant > 0) {
    return {
      result: "significant",
      significant,
      tested,
      note: `${significant} of ${tested} posted primary analyses had p < 0.05. Direction of effect and comparison type are not interpreted automatically.`,
    };
  }
  return {
    result: "null",
    significant: 0,
    tested,
    note: `All ${tested} posted primary ${tested === 1 ? "analysis" : "analyses"} had p ≥ 0.05.`,
  };
}

import type { PrimaryResult, StopReasonResult, Trial, Verdict, VerdictFamily } from "../types";
import { isDsmbStop, NON_SCIENTIFIC } from "./stopReasons";

const ONGOING = new Set(["RECRUITING", "NOT_YET_RECRUITING", "ACTIVE_NOT_RECRUITING", "ENROLLING_BY_INVITATION"]);

export interface VerdictResult {
  verdict: Verdict;
  notes: string[];
}

/**
 * Map a trial's registry status + stop reason + posted results onto one verdict.
 * The rules are intentionally simple so they can be printed on the methodology page.
 */
export function assignVerdict(trial: Pick<Trial, "status" | "whyStopped" | "publications" | "enrollment" | "enrollmentType">, stop: StopReasonResult | null, primary: PrimaryResult, primaryNote: string | null): VerdictResult {
  const notes: string[] = [];
  const status = trial.status;
  const reasons = stop?.reasons ?? [];
  const resultPubs = trial.publications.length;
  const onlyFound = resultPubs > 0 && trial.publications.every((p) => p.type === "FOUND");

  if (stop && isDsmbStop(stop.text)) notes.push("Stopped on the recommendation of a data monitoring committee.");

  if (ONGOING.has(status)) return { verdict: "ongoing", notes: [...notes, `Registry status is “${status.toLowerCase().replace(/_/g, " ")}”.`] };

  if (status === "SUSPENDED") {
    if (reasons.includes("safety")) return { verdict: "safety_stop", notes: [...notes, "Suspended (paused) for a stated safety reason."] };
    return { verdict: "ongoing", notes: [...notes, "Suspended — temporarily paused, may resume."] };
  }

  if (status === "TERMINATED" || status === "WITHDRAWN") {
    const withdrawn = status === "WITHDRAWN";
    if (withdrawn) notes.push("Withdrawn before enrolling its first participant.");
    if (primary === "null") notes.push(`Posted primary analysis was non-significant, but the trial ended early, so it was likely underpowered. ${primaryNote ?? ""}`.trim());
    if (primary === "significant") notes.push(primaryNote ?? "Posted primary analysis reached p < 0.05.");

    const external = reasons.includes("external");
    if (reasons.includes("safety")) {
      if (withdrawn && external) {
        return { verdict: "superseded", notes: [...notes, "Outside evidence raised a safety concern. This trial never enrolled, so it observed nothing itself."] };
      }
      notes.push("The stated reason cites safety, tolerability or adverse events.");
      if (withdrawn) notes.push("The safety concern arose outside this trial, which never enrolled.");
      return { verdict: "safety_stop", notes };
    }
    if (reasons.includes("efficacy")) {
      // A withdrawn trial never ran, so "lack of efficacy" must refer to someone else's data;
      // a terminated one that also cites other trials is usually reacting to them.
      if (withdrawn || external) {
        return { verdict: "superseded", notes: [...notes, "The stated reason cites lack of efficacy shown by evidence outside this trial."] };
      }
      return { verdict: "efficacy_stop", notes: [...notes, "The stated reason cites futility or lack of efficacy in this trial."] };
    }
    if (reasons.includes("benefit")) return { verdict: "early_benefit", notes: [...notes, "The stated reason cites benefit or meeting the primary endpoint early."] };
    if (external) return { verdict: "superseded", notes: [...notes, "The stated reason cites new outside evidence or a changed standard of care."] };
    if (reasons.some((r) => NON_SCIENTIFIC.includes(r))) {
      notes.push("Ended for reasons unrelated to whether the drug works. The hypothesis was not answered.");
      return { verdict: "not_tested", notes };
    }
    if (withdrawn) return { verdict: "not_tested", notes: [...notes, stop ? "Stated reason does not fit a known category." : "No reason given."] };
    notes.push(stop ? "Stated reason does not fit a known category — read it yourself." : "No reason given for stopping.");
    return { verdict: "stopped_unclear", notes };
  }

  if (status === "COMPLETED") {
    if (primary === "null") return { verdict: "null_result", notes: [...notes, primaryNote ?? ""] };
    if (primary === "significant") return { verdict: "significant", notes: [...notes, primaryNote ?? ""] };
    if (primary === "noninferiority" || primary === "descriptive") {
      return { verdict: "published", notes: [...notes, primaryNote ?? "Results posted on the registry."] };
    }
    if (resultPubs > 0) {
      if (onlyFound) return { verdict: "published", notes: [...notes, "Found in PubMed: a paper citing this trial's NCT number, which the registry does not link. Outcome must be read from the paper."] };
      return { verdict: "published", notes: [...notes, `${resultPubs} linked publication${resultPubs > 1 ? "s" : ""} — outcome must be read from the paper.`] };
    }
    return { verdict: "silent", notes: [...notes, "Completed, but no results posted, no linked publication, and no paper citing it found in PubMed."] };
  }

  if (status === "UNKNOWN") {
    if (resultPubs > 0) {
      return { verdict: "published", notes: [...notes, onlyFound ? "Status not verified for 2+ years, but a paper citing it was found in PubMed." : "Status not verified for 2+ years, but publications are linked."] };
    }
    return { verdict: "lapsed", notes: [...notes, "Status not verified by the sponsor for 2+ years — fate unknown."] };
  }

  return { verdict: "lapsed", notes: [...notes, `Registry status: ${status}.`] };
}

export const VERDICT_META: Record<Verdict, { label: string; short: string; family: VerdictFamily; description: string }> = {
  safety_stop: { label: "Stopped for safety", short: "Safety", family: "negative", description: "Stopped (or paused) for a stated safety or tolerability reason." },
  efficacy_stop: { label: "Stopped for futility", short: "Futility", family: "negative", description: "Stopped because the drug was not working (futility / lack of efficacy)." },
  null_result: { label: "Null primary result", short: "Null result", family: "negative", description: "Completed; every posted primary analysis had p ≥ 0.05." },
  superseded: { label: "Superseded", short: "Superseded", family: "negative", description: "Stopped because outside evidence or practice changed." },
  not_tested: { label: "Never answered", short: "Unanswered", family: "untested", description: "Stopped for recruitment, funding, business or logistics reasons. The question is still open." },
  // Not "never answered": in the Open Targets evaluation, stops without a classifiable reason were often failures (see /methodology).
  stopped_unclear: { label: "Stopped, reason unclear", short: "Unclear stop", family: "unknown", description: "Stopped without a stated or classifiable reason. Read the record." },
  significant: { label: "Significant difference", short: "p < 0.05", family: "signal", description: "Completed; a posted primary analysis had p < 0.05. Direction not interpreted." },
  early_benefit: { label: "Stopped for benefit", short: "Benefit", family: "signal", description: "Stopped early because of apparent benefit." },
  published: { label: "Outcome reported", short: "Read paper", family: "elsewhere", description: "Outcome exists in a publication or descriptive results. Read it." },
  silent: { label: "Silent", short: "Silent", family: "unknown", description: "Completed, but no results and no publication can be found." },
  ongoing: { label: "Ongoing", short: "Ongoing", family: "ongoing", description: "Recruiting, active or not yet started." },
  lapsed: { label: "Lapsed", short: "Lapsed", family: "unknown", description: "Status not updated for over 2 years." },
};

export const FAMILY_META: Record<VerdictFamily, { label: string; description: string }> = {
  negative: { label: "Evidence against", description: "Safety stops, futility stops, null results, superseded" },
  untested: { label: "Never answered", description: "Abandoned before the question was answered" },
  signal: { label: "Signal", description: "Statistically significant or stopped for benefit" },
  elsewhere: { label: "Read the paper", description: "Outcome published but not machine-readable" },
  unknown: { label: "Unknown", description: "Stopped without a classifiable reason, silent or lapsed records" },
  ongoing: { label: "Ongoing", description: "Still running" },
};

export const VERDICT_ORDER: Verdict[] = [
  "safety_stop",
  "efficacy_stop",
  "null_result",
  "superseded",
  "not_tested",
  "significant",
  "early_benefit",
  "published",
  "stopped_unclear",
  "silent",
  "lapsed",
  "ongoing",
];

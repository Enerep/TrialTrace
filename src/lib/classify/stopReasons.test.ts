import { describe, expect, it } from "vitest";
import { classifyStopReason } from "./stopReasons";
import type { StopReason } from "../types";

/**
 * Gold set: real "why stopped" strings from ClinicalTrials.gov, hand-labelled.
 * [text, expected primary reason, other reasons that must also be present, reasons that must NOT be present]
 */
const GOLD: [string, StopReason | null, StopReason[], StopReason[]][] = [
  ["Institutional and funding constrains", "funding", [], ["safety"]],
  ["Sponsor decision to cancel TRIAL, not related to safety concern.", "business", [], ["safety"]],
  [
    "Numerically modest lowering of HbA1c with canakinumab in combination with metformin was inadequate to continue patients with T2DM into Period IV of this study.",
    "efficacy",
    [],
    [],
  ],
  ["Interim analyses demonstrated futility. Thus, recruitment curtailed 10/08.", "efficacy", ["enrollment"], ["benefit"]],
  ["Merck terminated the study for business reasons in November 2013.", "business", [], []],
  ["Recruitment challenges", "enrollment", [], []],
  ["The funding ended before the study was completed.", "funding", [], []],
  ["Release of Post Marketing Requirement for this study. Terminated November 2013.", "regulatory", [], []],
  ["Program Development discontinued", "business", [], []],
  ["Slow recruitment due to COVID-19, the study was stopped when recruited numbers fulfilled the pre-defined lower sample size.", "enrollment", ["covid"], []],
  ["Unable to secure supply of the study medication", "logistics", [], []],
  ["Komen Foundation Funding Terminated", "funding", [], []],
  [
    "On 25April2014, study was terminated before any dosing due to an AE of safety concern that occurred in protocol B1731003 with the same drug.",
    "safety",
    [],
    [],
  ],
  ["Program Terminated", "business", [], []],
  ["Lack of Efficacy", "efficacy", [], []],
  ["PI job change", "logistics", [], []],
  ["Previous studies have been done regarding same condition", "external", [], []],
  ["Low Accrual", "enrollment", [], []],
  ["Strategic company decision - not related to a safety concern", "business", [], ["safety"]],
  ["All investigators/co-investigators relocating to other institutions.", "logistics", [], []],
  ["Terminated due to nonclinical safety findings", "safety", [], []],
  ["PI moved to different institution. Decided to concentrate on different studies.", "logistics", [], ["external"]],
  [
    "Due to non-recruitment, the study is being halted. There are no major safety or tolerability concerns in the study conducted so far.",
    "enrollment",
    [],
    ["safety"],
  ],
  ["Due to internal reprioritization, trial was cancelled.", "business", [], []],
  [
    "high discontinuation rates mainly due to GI tolerability and implementation of risk mitigation plan to address hypersensitivity reactions",
    "safety",
    [],
    [],
  ],
  ["Drug intervention no longer relevant for the proposed population", "business", [], ["external"]],
  ["Due to technical issues relating to the Electronic diary data.", "logistics", [], []],
  [
    "Results of interim analysis indicate no statistically significant difference in the primary objective between the two arms at baseline and 12 months of follow-up.",
    "efficacy",
    [],
    [],
  ],
  ["Slow patient recruitment and expiry of study medication(aug2009)", "enrollment", ["logistics"], []],
  ["Poor enrollment, administrative challenges, and lack of funding", "enrollment", ["funding", "logistics"], []],
  ["DSMB recommended study suspension slow accrual", "enrollment", [], ["safety"]],
  ["COVID-19 led to changes in study design and an early end to data collection.", "covid", [], []],
  ["The study met its primary endpoint at the interim analysis", "benefit", [], ["efficacy"]],
  ["The study did not meet its primary endpoint", "efficacy", [], ["benefit"]],
  ["Death of the principal investigator", "logistics", [], ["safety"]],
  ["Difficult to obtain informed consent", "enrollment", [], []],
  ["Insufficient staff to conduct the trial", "logistics", [], []],
  ["Protocol Withdrawn", null, [], []],
  ["Terminated in lieu of similar,competing large, multi-site study.", "business", [], ["external"]],
  ["Data safety monitoring board recommendation", "other", [], ["safety"]],
  // "Enrollment" as the thing that was stopped is not a recruitment problem: these stops are unclear, not "never answered".
  ["Enrollment suspended based upon interim analysis; subjects allowed to stay on study until disease progression.", "other", [], ["enrollment"]],
  ["Accrual and treatment with CG1940/CG8711 stopped due to IDMC recommendation.", "other", [], ["enrollment"]],
  ["Enrollment was temporarily halted pending DSMB review", "other", [], ["enrollment"]],
  ["Enrollment was stopped due to slow recruitment", "enrollment", [], []],
  ["Slow accrual stopped the trial", "enrollment", [], []],
  ["Closed to accrual", "enrollment", [], []],
];

describe("classifyStopReason — gold set", () => {
  it.each(GOLD)("%s", (text, primary, alsoPresent, absent) => {
    const r = classifyStopReason(text)!;
    expect(r.primary).toBe(primary);
    for (const reason of alsoPresent) expect(r.reasons).toContain(reason);
    for (const reason of absent) expect(r.reasons).not.toContain(reason);
  });

  it("returns null for empty input", () => {
    expect(classifyStopReason(null)).toBeNull();
    expect(classifyStopReason("   ")).toBeNull();
  });

  it("treats tautological text as no reason", () => {
    expect(classifyStopReason("Withdrawn")!.primary).toBeNull();
    expect(classifyStopReason("Study was terminated.")!.primary).toBeNull();
  });

  it("returns auditable spans that point into the original text", () => {
    const text = "Terminated due to slow accrual and lack of funding";
    const r = classifyStopReason(text)!;
    for (const m of r.matches) expect(text.slice(m.start, m.end)).toBe(m.text);
  });
});

describe("published evaluation", () => {
  it("was produced by the current classifier version (re-run `EVAL_WRITE=1 npm run eval` after changing the rules)", async () => {
    const results = (await import("./stopReasons.eval.json")).default;
    const { CLASSIFIER_VERSION } = await import("./stopReasons");
    expect(results.classifierVersion).toBe(CLASSIFIER_VERSION);
  });
});

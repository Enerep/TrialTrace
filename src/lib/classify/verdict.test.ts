import { describe, expect, it } from "vitest";
import { assignVerdict } from "./verdict";
import { classifyStopReason } from "./stopReasons";
import { parsePValue, summarisePrimaryResult } from "./results";
import { assignRole, buildDrugMatcher } from "./role";
import type { PostedAnalysis } from "../types";

const base = { publications: [], enrollment: 100, enrollmentType: "ACTUAL" as const };

function verdictOf(status: string, why: string | null, hasResults = false, analyses: PostedAnalysis[] = [], pubs = 0) {
  const stop = classifyStopReason(why);
  const p = summarisePrimaryResult(hasResults, analyses);
  return assignVerdict(
    { ...base, status, whyStopped: why, publications: Array.from({ length: pubs }, () => ({ pmid: "1", citation: "x", type: "RESULT" as const })) },
    stop,
    p.result,
    p.note,
  ).verdict;
}

const a = (p: string, ni = "SUPERIORITY"): PostedAnalysis => ({ outcome: "o", pValueText: p, pValue: parsePValue(p), nonInferiorityType: ni });

describe("parsePValue", () => {
  it.each([
    ["0.0112", 0.0112],
    ["<0.001", 0.001],
    ["< 0.05", 0.05],
    ["> 0.05", 0.05],
    ["=0.04", 0.04],
    ["0,03", 0.03],
    ["p=0.2", 0.2],
    ["NS", null],
    ["", null],
    ["1.5", null],
  ])("%s → %s", (raw, expected) => expect(parsePValue(raw)).toBe(expected));
});

describe("assignVerdict", () => {
  it("ongoing statuses", () => expect(verdictOf("RECRUITING", null)).toBe("ongoing"));
  it("futility stop", () => expect(verdictOf("TERMINATED", "Lack of Efficacy")).toBe("efficacy_stop"));
  it("safety stop beats everything", () => expect(verdictOf("TERMINATED", "slow accrual and safety concerns")).toBe("safety_stop"));
  it("non-scientific stop = never answered", () => expect(verdictOf("TERMINATED", "Low Accrual")).toBe("not_tested"));
  it("withdrawn with no reason = never answered", () => expect(verdictOf("WITHDRAWN", null)).toBe("not_tested"));
  it("withdrawn for efficacy = superseded (evidence came from elsewhere)", () => expect(verdictOf("WITHDRAWN", "lack of efficacy in a similar trial")).toBe("superseded"));
  it("withdrawn because outside evidence suggested harm = superseded", () =>
    expect(
      verdictOf(
        "WITHDRAWN",
        "Study was not initiated due to evidence becoming available that did not support the use of hydroxychloroquine in this population, with potential risk of added harm.",
      ),
    ).toBe("superseded"));
  it("withdrawn for a safety finding in another protocol stays a safety stop", () =>
    expect(verdictOf("WITHDRAWN", "terminated before any dosing due to an AE of safety concern that occurred in protocol B1731003")).toBe("safety_stop"));
  it("terminated, no reason = unclear", () => expect(verdictOf("TERMINATED", null)).toBe("stopped_unclear"));
  it("completed with null posted primary", () => expect(verdictOf("COMPLETED", null, true, [a("0.43"), a("0.2")])).toBe("null_result"));
  it("completed with one significant analysis", () => expect(verdictOf("COMPLETED", null, true, [a("0.43"), a("<0.001")])).toBe("significant"));
  it("non-inferiority analyses are not interpreted", () => expect(verdictOf("COMPLETED", null, true, [a("0.01", "NON_INFERIORITY")])).toBe("published"));
  it("completed with paper only", () => expect(verdictOf("COMPLETED", null, false, [], 2)).toBe("published"));
  it("completed with nothing = silent", () => expect(verdictOf("COMPLETED", null)).toBe("silent"));
  it("unknown status = lapsed", () => expect(verdictOf("UNKNOWN", null)).toBe("lapsed"));
  it("a paper found in PubMed makes a silent or lapsed trial 'outcome reported', and says where it came from", () => {
    const found = [{ pmid: "33773207", citation: "x", type: "FOUND" as const }];
    for (const status of ["COMPLETED", "UNKNOWN"]) {
      const v = assignVerdict({ ...base, status, whyStopped: null, publications: found }, null, "none", null);
      expect(v.verdict).toBe("published");
      expect(v.notes.join(" ")).toMatch(/found in PubMed/i);
    }
  });
  it("suspended without safety reason stays ongoing", () => expect(verdictOf("SUSPENDED", "funding review")).toBe("ongoing"));
});

describe("assignRole", () => {
  const m = buildDrugMatcher(["Metformin", "Glucophage", "metformin hydrochloride", "LA"]);
  const iv = (name: string, type = "DRUG", otherNames: string[] = []) => ({ name, type, otherNames });

  it("ignores too-short synonyms", () => expect(m("LA-2")).toBe(false));
  it("matches brand names as whole words", () => expect(m("Glucophage XR 500mg")).toBe(true));
  it("does not match inside other words", () => expect(buildDrugMatcher(["statin"])("simvastatin")).toBe(false));
  it("tolerates one typo in long names", () => {
    const hcq = buildDrugMatcher(["Hydroxychloroquine"]);
    expect(hcq("Hydroxycloroquine and Azythromycine")).toBe(true);
    expect(hcq("Hydroxychloroqiune")).toBe(true);
    expect(buildDrugMatcher(["chloroquine"])("hydroxychloroquine")).toBe(false);
    expect(buildDrugMatcher(["dapagliflozin"])("canagliflozin")).toBe(false);
  });

  it("background when drug is in every arm alongside a tested drug", () => {
    const r = assignRole(
      {
        interventions: [iv("Metformin"), iv("Canakinumab", "BIOLOGICAL"), iv("Placebo")],
        interventionMesh: [],
        arms: [
          { label: "A", type: "EXPERIMENTAL", interventionNames: ["Drug: Metformin", "Biological: Canakinumab"] },
          { label: "B", type: "PLACEBO_COMPARATOR", interventionNames: ["Drug: Metformin", "Drug: Placebo"] },
        ],
      },
      m,
    );
    expect(r.role).toBe("background");
    expect(r.coInterventions).toEqual(["Canakinumab"]);
  });

  it("investigational when only in experimental arm", () => {
    const r = assignRole(
      {
        interventions: [iv("Metformin"), iv("Placebo")],
        interventionMesh: [],
        arms: [
          { label: "A", type: "EXPERIMENTAL", interventionNames: ["Drug: Metformin"] },
          { label: "B", type: "PLACEBO_COMPARATOR", interventionNames: ["Drug: Placebo"] },
        ],
      },
      m,
    );
    expect(r.role).toBe("investigational");
  });

  it("dose-comparison trials still test the drug", () => {
    const r = assignRole(
      {
        interventions: [iv("Metformin 500 mg"), iv("Metformin 1000 mg")],
        interventionMesh: [],
        arms: [
          { label: "A", type: "EXPERIMENTAL", interventionNames: ["Drug: Metformin 500 mg"] },
          { label: "B", type: "EXPERIMENTAL", interventionNames: ["Drug: Metformin 1000 mg"] },
        ],
      },
      m,
    );
    expect(r.role).toBe("investigational");
  });

  it("comparator when only in the active-comparator arm", () => {
    const r = assignRole(
      {
        interventions: [iv("Metformin"), iv("Newdrug")],
        interventionMesh: [],
        arms: [
          { label: "A", type: "EXPERIMENTAL", interventionNames: ["Drug: Newdrug"] },
          { label: "B", type: "ACTIVE_COMPARATOR", interventionNames: ["Drug: Metformin"] },
        ],
      },
      m,
    );
    expect(r.role).toBe("comparator");
  });
});

import { therapeuticArea } from "./areas";
describe("therapeuticArea", () => {
  it("PCOS is not oncology despite MeSH Cysts → Neoplasms", () => {
    const pcos = [{ id: "D011085", term: "Polycystic Ovary Syndrome" }];
    const anc = ["D010049", "D003560", "D009369", "D010049", "D000291", "D006058", "D004700"].map((id) => ({ id, term: id }));
    expect(therapeuticArea(pcos, anc)).toBe("Endocrine");
  });
  it("breast cancer is oncology", () => {
    expect(therapeuticArea([{ id: "D001943", term: "Breast Neoplasms" }], [{ id: "D009371", term: "Neoplasms by Site" }, { id: "D009369", term: "Neoplasms" }])).toBe("Oncology");
  });
});

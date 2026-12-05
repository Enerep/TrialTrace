import { describe, expect, it } from "vitest";
import { buildGroups, countedTrials, groupsByDrug, headline } from "./analyze";
import type { AssessedTrial, Dossier, TrialDrug } from "./types";

const drug = (label: string, role: TrialDrug["role"] = "investigational", approval: TrialDrug["approval"] = "none"): TrialDrug => ({
  key: label.toLowerCase(),
  label,
  role,
  chemblId: null,
  approval,
  approvedAnywhere: true,
});

let n = 0;
function trial(condition: string, drugs: TrialDrug[], extra: Partial<AssessedTrial> = {}): AssessedTrial {
  const tested = drugs.filter((x) => x.role === "investigational");
  return {
    nctId: `NCT${String(++n).padStart(8, "0")}`,
    conditions: [condition],
    conditionMesh: [{ id: condition, term: condition }],
    phases: ["PHASE2"],
    enrollment: 10,
    enrollmentType: "ACTUAL",
    verdict: "not_tested",
    role: tested.length ? "investigational" : (drugs[0]?.role ?? "unmatched"),
    approval: tested[0]?.approval ?? null,
    drugs,
    area: "Other",
    ...extra,
  } as AssessedTrial;
}

function dossier(mode: Dossier["mode"], trials: AssessedTrial[], condition: string | null = null): Dossier {
  return {
    mode,
    query: { drug: null, condition, target: "pcsk9" },
    drug: null,
    target: { query: "pcsk9", source: "Open Targets", id: "ENSG00000169174", symbol: "PCSK9", name: "proprotein convertase subtilisin/kexin type 9", drugs: Array.from({ length: 9 }, (_, i) => ({ name: `Drug ${i}` })), totalDrugs: 9 },
    trials,
  } as unknown as Dossier;
}

describe("target searches", () => {
  const trials = [
    trial("Hypercholesterolemia", [drug("Evolocumab", "investigational", "exact")]),
    trial("Hypercholesterolemia", [drug("Alirocumab", "investigational", "exact")]),
    trial("Sepsis", [drug("Alirocumab")]),
    trial("HIV", [drug("Evolocumab"), drug("Alirocumab", "comparator")]),
    trial("Diabetes", [drug("Evolocumab", "background")]),
  ];

  it("a target alone is grouped by condition and counts trials where one of its drugs is tested", () => {
    const d = dossier("target", trials);
    expect(groupsByDrug(d)).toBe(false);
    expect(countedTrials(d)).toHaveLength(4);
    expect(buildGroups(d, countedTrials(d)).map((g) => g.label)).toEqual(["Hypercholesterolemia", "HIV", "Sepsis"]);
    const h = headline(d);
    expect(h.title).toBe("Drugs acting on PCSK9 have been tested in 4 trials across 3 conditions.");
    expect(h.sentences[0]).toBe("2 of the 9 drugs Open Targets lists for PCSK9 were the tested drug: Alirocumab (2) and Evolocumab (2).");
    expect(h.sentences[1]).toMatch(/^2 conditions \(2 trials\) are unrelated to the approved indications/);
  });

  it("a target with a condition is grouped by drug, and says which drugs were tried", () => {
    const d = dossier("target_pair", trials.slice(2, 4), "Sepsis");
    expect(groupsByDrug(d)).toBe(true);
    expect(buildGroups(d, countedTrials(d)).map((g) => g.label)).toEqual(["Evolocumab", "Alirocumab"].sort());
    const h = headline(d);
    expect(h.title).toBe("Yes. Drugs acting on PCSK9 have been tested in Sepsis in 2 registered trials.");
    expect(h.sentences[0]).toBe("Drugs tested: Alirocumab (1) and Evolocumab (1).");
    expect(h.sentences[1]).toMatch(/^2 are approved drugs for other conditions/);
  });

  it("says so when the target's drugs appear only as background therapy", () => {
    const h = headline(dossier("target_pair", [trials[4]], "Diabetes"));
    expect(h.answer).toBe("not_as_test");
    expect(h.title).toBe("Drugs acting on PCSK9 show up in 1 trial for Diabetes, but never as the drug being tested.");
  });

  it("and when nothing was found", () => {
    expect(headline(dossier("target_pair", [], "Gout")).title).toBe("No registered interventional trials of drugs acting on PCSK9 in Gout found.");
  });
});

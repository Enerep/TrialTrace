import { afterEach, describe, expect, it, vi } from "vitest";
import { drugKey, phaseOf, registryName, resolveDrug, resolveDrugsBatch, resolveTarget } from "./opentargets";
import { UpstreamError } from "./http";

/* eslint-disable @typescript-eslint/no-explicit-any */

/** Stub the GraphQL endpoint: each handler gets the query text and variables and returns `data`. */
function stubApi(handler: (query: string, variables: any) => any) {
  vi.stubGlobal(
    "fetch",
    vi.fn(async (_url: string, init: RequestInit) => {
      const { query, variables } = JSON.parse(String(init.body));
      return new Response(JSON.stringify(handler(query, variables)), { status: 200, headers: { "content-type": "application/json" } });
    }),
  );
}

afterEach(() => vi.unstubAllGlobals());

const rows = (...xs: [string, string][]) => ({ rows: xs.map(([stage, id]) => ({ maxClinicalStage: stage, disease: { id } })) });

describe("resolveDrug", () => {
  it("picks the exact name, keeps only ChEMBL synonyms and counts approvals recorded on salts", async () => {
    stubApi((q, v) => {
      if (q.includes("search(")) return { data: { search: { hits: [{ id: "CHEMBL121", name: "ROSIGLITAZONE" }, { id: "CHEMBL1431", name: "METFORMIN" }] }, mapIds: { mappings: [] } } };
      if (q.includes("diseases(")) {
        expect(v.ids.sort()).toEqual(["HP_1", "MONDO_1"]);
        return {
          data: {
            diseases: [
              { id: "MONDO_1", name: "type 2 diabetes mellitus", dbXRefs: ["MESH:D003924", "UMLS:C0011860"], synonyms: [{ relation: "hasExactSynonym", terms: ["T2DM"] }] },
              { id: "HP_1", name: "Polycystic ovary syndrome", dbXRefs: [], synonyms: [{ relation: "hasRelatedSynonym", terms: ["PCOS"] }] },
            ],
          },
        };
      }
      expect(v.ids).toEqual(["CHEMBL1431"]);
      return {
        data: {
          drugs: [
            {
              id: "CHEMBL1431",
              name: "METFORMIN",
              maximumClinicalStage: "APPROVAL",
              synonyms: [
                { label: "Glucophage", source: "ChEMBL" },
                { label: "rosiglitazone", source: "AACT" },
              ],
              tradeNames: [],
              indications: rows(["APPROVAL", "MONDO_1"], ["PHASE_3", "MONDO_2"]),
              childMolecules: [{ id: "CHEMBL1703", name: "METFORMIN HYDROCHLORIDE", maximumClinicalStage: "APPROVAL", synonyms: [], tradeNames: [], indications: rows(["APPROVAL", "HP_1"]) }],
              parentMolecule: null,
              mechanismsOfAction: { rows: [{ mechanismOfAction: "Complex I inhibitor", targets: [{ approvedSymbol: "MT-ND1" }] }] },
            },
          ],
        },
      };
    });

    const d = (await resolveDrug("Metformin"))!;
    expect(d.source).toBe("Open Targets");
    expect(d.chemblId).toBe("CHEMBL1431");
    expect(d.maxPhase).toBe(4);
    expect(d.synonyms).toContain("Glucophage");
    expect(d.synonyms).toContain("Metformin Hydrochloride");
    expect(d.synonyms).not.toContain("rosiglitazone");
    expect(d.approvedIndications.map((a) => a.id).sort()).toEqual(["HP_1", "MONDO_1"]);
    expect(d.approvedIndications.find((a) => a.id === "MONDO_1")).toMatchObject({ mesh: ["D003924"], synonyms: ["T2DM"] });
    expect(d.approvedIndications.find((a) => a.id === "HP_1")).toMatchObject({ mesh: [], synonyms: [] });
    expect(d.mechanisms).toEqual([{ action: "Complex I inhibitor", target: "MT-ND1" }]);
  });

  it("finds a drug by trade name", async () => {
    stubApi((q) => {
      if (q.includes("search(")) return { data: { search: { hits: [{ id: "CHEMBL1064", name: "SIMVASTATIN" }] }, mapIds: { mappings: [] } } };
      if (q.includes("parentMolecule"))
        return {
          data: {
            drugs: [{ id: "CHEMBL1064", name: "SIMVASTATIN", maximumClinicalStage: "APPROVAL", synonyms: [], tradeNames: [], indications: rows(), childMolecules: [], parentMolecule: null }],
          },
        };
      return { data: { drugs: [{ id: "CHEMBL1064", synonyms: [], tradeNames: [{ label: "Zocor", source: "ChEMBL" }] }] } };
    });
    expect((await resolveDrug("zocor"))?.name).toBe("Simvastatin");
  });

  it("returns null rather than guessing when no hit is this drug", async () => {
    stubApi((q) => {
      if (q.includes("search(")) return { data: { search: { hits: [{ id: "CHEMBL9", name: "OTHERDRUG" }] }, mapIds: { mappings: [] } } };
      return { data: { drugs: [{ id: "CHEMBL9", synonyms: [{ label: "notmydrug", source: "AACT" }], tradeNames: [] }] } };
    });
    expect(await resolveDrug("notmydrug")).toBeNull();
  });

  it("reports GraphQL errors as upstream failures", async () => {
    stubApi(() => ({ errors: [{ message: "Cannot query field" }] }));
    await expect(resolveDrug("brokenquery")).rejects.toThrow(UpstreamError);
  });
});

describe("resolveDrugsBatch", () => {
  it("matches exact names only and reads approvals from the parent and its salts", async () => {
    stubApi((q) => {
      if (q.includes("mapIds("))
        return {
          data: {
            mapIds: {
              mappings: [
                { term: "SILDENAFIL CITRATE", hits: [{ id: "CHEMBL1737", name: "SILDENAFIL CITRATE" }] },
                { term: "INSULIN", hits: [{ id: "CHEMBL1201497", name: "INSULIN GLARGINE" }] },
              ],
            },
          },
        };
      if (q.includes("diseases(")) return { data: { diseases: [{ id: "EFO_PAH", name: "pulmonary arterial hypertension", dbXRefs: ["MESH:D000081029"], synonyms: [] }] } };
      return {
        data: {
          drugs: [
            {
              id: "CHEMBL1737",
              name: "SILDENAFIL CITRATE",
              maximumClinicalStage: "APPROVAL",
              indications: rows(),
              childMolecules: [],
              parentMolecule: { id: "CHEMBL192", name: "SILDENAFIL", maximumClinicalStage: "APPROVAL", indications: rows(), childMolecules: [{ id: "CHEMBL1737", maximumClinicalStage: "APPROVAL", indications: rows(["APPROVAL", "EFO_PAH"]) }] },
            },
          ],
        },
      };
    });
    const out = await resolveDrugsBatch(["Sildenafil Citrate", "Insulin"]);
    expect([...out.keys()]).toEqual(["SILDENAFIL CITRATE"]);
    expect(out.get("SILDENAFIL CITRATE")).toMatchObject({ chemblId: "CHEMBL192", maxPhase: 4, approved: [{ id: "EFO_PAH", mesh: ["D000081029"] }] });
  });
});

describe("helpers", () => {
  it("maps clinical stages to ChEMBL-style phases", () => {
    expect([phaseOf("APPROVAL"), phaseOf("PHASE_2_3"), phaseOf("EARLY_PHASE_1"), phaseOf("UNKNOWN"), phaseOf(null)]).toEqual([4, 3, 0.5, null, null]);
  });
  it("compares drug names without case or punctuation", () => {
    expect(drugKey("Co-trimoxazole")).toBe(drugKey("CO TRIMOXAZOLE"));
  });
});

describe("resolveTarget", () => {
  const PCSK9 = "ENSG00000169174";
  const drug = (id: string, name: string, stage: string, extra: any = {}) => ({
    id,
    name,
    maximumClinicalStage: stage,
    synonyms: [],
    tradeNames: [],
    indications: rows(),
    childMolecules: [],
    parentMolecule: null,
    mechanismsOfAction: { rows: [{ mechanismOfAction: "Subtilisin/kexin type 9 inhibitor", actionType: "INHIBITOR", targets: [{ id: PCSK9 }] }] },
    ...extra,
  });

  it("finds the target by symbol and lists its drugs as parent molecules, salts merged, furthest phase first", async () => {
    stubApi((q, v) => {
      if (q.includes("search(")) return { data: { search: { hits: [{ id: PCSK9, name: "PCSK9", description: "proprotein convertase subtilisin/kexin type 9" }] }, mapIds: { mappings: [] } } };
      if (q.includes("diseases(")) {
        expect(v.ids).toEqual(["EFO_HC"]);
        return { data: { diseases: [{ id: "EFO_HC", name: "hypercholesterolemia", dbXRefs: ["MESH:D006937"], synonyms: [] }] } };
      }
      expect(v.id).toBe(PCSK9);
      const evolocumab = drug("CHEMBL3833373", "EVOLOCUMAB", "APPROVAL", { synonyms: [{ label: "Repatha", source: "ChEMBL" }, { label: "AMG-145", source: "ChEMBL" }], indications: rows(["APPROVAL", "EFO_HC"]) });
      const inclisiran = drug("CHEMBL3989974", "INCLISIRAN", "APPROVAL");
      return {
        data: {
          target: {
            id: PCSK9,
            approvedSymbol: "PCSK9",
            approvedName: "proprotein convertase subtilisin/kexin type 9",
            drugAndClinicalCandidates: {
              rows: [
                { drug: drug("CHEMBL3137352", "RALPANCIZUMAB", "PHASE_1") },
                { drug: inclisiran },
                // A salt with no parent link, named after its base: merged into it.
                { drug: drug("CHEMBL4594339", "INCLISIRAN SODIUM", "APPROVAL", { synonyms: [{ label: "Leqvio", source: "ChEMBL" }] }) },
                // A salt with a parent link: counted as the parent.
                { drug: drug("CHEMBL9", "EVOLOCUMAB SALT", "APPROVAL", { parentMolecule: evolocumab }) },
                { drug: evolocumab },
              ],
            },
          },
        },
      };
    });

    const { target } = await resolveTarget("pcsk9");
    expect(target!.symbol).toBe("PCSK9");
    expect(target!.drugs.map((d) => d.name)).toEqual(["Evolocumab", "Inclisiran", "Ralpancizumab"]);
    expect(target!.totalDrugs).toBe(3);
    const [evo, incl, ralp] = target!.drugs;
    expect(evo).toMatchObject({ chemblId: "CHEMBL3833373", maxPhase: 4, action: "inhibitor", mechanism: "Subtilisin/kexin type 9 inhibitor" });
    expect(evo.synonyms).toEqual(["AMG-145", "Evolocumab", "Repatha"]);
    expect(evo.approved.map((a) => a.mesh)).toEqual([["D006937"]]);
    expect(incl.synonyms).toEqual(["Inclisiran", "Inclisiran Sodium", "Leqvio"]);
    expect(ralp.maxPhase).toBe(1);
  });

  it("accepts a synonym only when one target has it, and otherwise offers the candidates", async () => {
    const ampk = [
      { id: "E1", name: "PRKAA1", description: "protein kinase AMP-activated catalytic subunit alpha 1" },
      { id: "E2", name: "PRKAB1", description: "protein kinase AMP-activated non-catalytic subunit beta 1" },
    ];
    stubApi((q) => {
      if (q.includes("search(")) return { data: { search: { hits: ampk }, mapIds: { mappings: [{ hits: [{ id: "E1" }, { id: "E2" }] }] } } };
      if (q.includes("targets(")) {
        return {
          data: {
            targets: [
              { id: "E1", approvedSymbol: "PRKAA1", approvedName: "x", symbolSynonyms: [{ label: "AMPK" }], nameSynonyms: [] },
              { id: "E2", approvedSymbol: "PRKAB1", approvedName: "y", symbolSynonyms: [{ label: "AMPK" }], nameSynonyms: [] },
            ],
          },
        };
      }
      throw new Error("should not fetch drugs for an ambiguous name");
    });
    const res = await resolveTarget("AMPK");
    expect(res.target).toBeNull();
    expect(res.candidates.map((c) => c.symbol)).toEqual(["PRKAA1", "PRKAB1"]);
  });
});

describe("registryName", () => {
  it.each([
    ["DACOMITINIB ANHYDROUS", "dacomitinib"],
    ["AV-412 FREE BASE", "av-412"],
    ["Evolocumab", "evolocumab"],
    ["CETUXIMAB SAROTALOCAN", "cetuximab sarotalocan"],
  ])("%s → %s", (name, expected) => expect(registryName(name)).toBe(expected));
});

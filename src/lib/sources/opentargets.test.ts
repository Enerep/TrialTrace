import { afterEach, describe, expect, it, vi } from "vitest";
import { drugKey, phaseOf, resolveDrug, resolveDrugsBatch } from "./opentargets";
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

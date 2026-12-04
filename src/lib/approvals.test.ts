import { describe, expect, it } from "vitest";
import { approvedMeshIds, nameKeys } from "./approvals";
import type { ApprovedIndication, MeshTerm } from "./types";

const ind = (term: string, mesh: string[] = [], synonyms: string[] = []): ApprovedIndication => ({ id: `X_${term}`, term, mesh, synonyms });

describe("nameKeys", () => {
  it.each([
    ["Diabetes Mellitus, Type 2", "type 2 diabetes mellitus"],
    ["Psychotic Disorders", "psychotic disorder"],
    ["Depressive Disorder, Major", "major depressive disorder"],
    ["Lymphoma, Large B-Cell, Diffuse", "diffuse large B-cell lymphoma"],
    ["Hyperlipidemias", "hyperlipidemia"],
    ["Hyperlipoproteinemia Type II", "hyperlipoproteinemia type II"],
  ])("“%s” meets “%s”", (mesh, name) => {
    expect(nameKeys(mesh).some((k) => nameKeys(name).includes(k))).toBe(true);
  });

  it("keeps different diseases apart", () => {
    expect(nameKeys("Diabetes Mellitus, Type 1").some((k) => nameKeys("type 2 diabetes mellitus").includes(k))).toBe(false);
    expect(nameKeys("Hypertension, Pulmonary").some((k) => nameKeys("hypertension").includes(k))).toBe(false);
  });
});

describe("approvedMeshIds", () => {
  const vocabulary: MeshTerm[] = [
    { id: "D006937", term: "Hypercholesterolemia" },
    { id: "D006938", term: "Hyperlipoproteinemia Type II" },
    { id: "D003924", term: "Diabetes Mellitus, Type 2" },
    { id: "D006973", term: "Hypertension" },
  ];

  it("uses the source's MeSH cross-references", () => {
    expect(approvedMeshIds([ind("type 2 diabetes mellitus", ["D003924"])], [])).toEqual(new Set(["D003924"]));
  });

  it("matches an approval without a MeSH cross-reference to the trials' MeSH terms by name or exact synonym", () => {
    const ids = approvedMeshIds([ind("Hypercholesterolemia"), ind("familial hypercholesterolemia", [], ["hyperlipoproteinemia type II"])], vocabulary);
    expect(ids).toEqual(new Set(["D006937", "D006938"]));
  });

  it("never treats an unnamed disease as approved", () => {
    expect(approvedMeshIds([ind("pulmonary arterial hypertension")], vocabulary).has("D006973")).toBe(false);
    expect(approvedMeshIds([], vocabulary).size).toBe(0);
  });
});

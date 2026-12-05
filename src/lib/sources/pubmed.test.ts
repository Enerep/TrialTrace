import { afterEach, describe, expect, it, vi } from "vitest";
import { citation, citedTrials, findPapersByNct, parseMedline } from "./pubmed";

const MEDLINE = `PMID- 33773207
DP  - 2021 Jun
TI  - The AMPK modulator metformin as adjunct to methotrexate in patients with
      rheumatoid arthritis: A proof-of-concept, randomized, double-blind,
      placebo-controlled trial.
AB  - BACKGROUND: Metformin may exert anti-rheumatic effects. RESULTS: 80.8% met ACR20.
      Trial registration ID: NCT04068246.
AU  - Abdallah MS
AD  - Department of Clinical Pharmacy, University of Sadat City, Sadat City, 
      Egypt.
AU  - Alarfaj SJ
AU  - Saif DS
AU  - El-Naggar ME
SI  - ClinicalTrials.gov/NCT04068246
PT  - Journal Article
PT  - Randomized Controlled Trial
TA  - Int Immunopharmacol

PMID- 31084381
DP  - 2019 Dec
TI  - Effect of green tea extract on arterial stiffness in type 2 diabetes.
AB  - Registered at ClinicalTrials.gov (NCT 02627898).
AU  - Quezada-Fernandez P
PT  - Journal Article
TA  - Int J Food Sci Nutr

PMID- 11111111
DP  - 2020
TI  - Metformin beyond diabetes: a systematic review.
AB  - Ongoing trials include NCT04068246 and NCT02627898.
PT  - Journal Article
PT  - Systematic Review

PMID- 22222222
DP  - 2018
TI  - Metformin in rheumatoid arthritis: study protocol for a randomised trial.
SI  - ClinicalTrials.gov/NCT04068246
PT  - Journal Article
`;

afterEach(() => vi.unstubAllGlobals());

describe("parseMedline", () => {
  const [a, b] = parseMedline(MEDLINE);

  it("joins continuation lines and reads every field", () => {
    expect(a.pmid).toBe("33773207");
    expect(a.title).toBe("The AMPK modulator metformin as adjunct to methotrexate in patients with rheumatoid arthritis: A proof-of-concept, randomized, double-blind, placebo-controlled trial.");
    expect(a.year).toBe("2021");
    expect(a.authors).toEqual(["Abdallah MS", "Alarfaj SJ", "Saif DS", "El-Naggar ME"]);
    expect(a.databank).toEqual(["NCT04068246"]);
    expect(a.types).toEqual(["Journal Article", "Randomized Controlled Trial"]);
    expect(b.journal).toBe("Int J Food Sci Nutr");
  });

  it("keeps results papers, from the databank list or the abstract, and drops reviews and protocols", () => {
    const [results, abstractOnly, review, protocol] = parseMedline(MEDLINE);
    expect(citedTrials(results)).toEqual(["NCT04068246"]);
    expect(citedTrials(abstractOnly)).toEqual(["NCT02627898"]); // "NCT 02627898" with a space
    expect(citedTrials(review)).toEqual([]);
    expect(citedTrials(protocol)).toEqual([]);
  });

  it("formats a short citation", () => {
    expect(citation(parseMedline(MEDLINE)[0])).toMatch(/^Abdallah MS, Alarfaj SJ, Saif DS, et al\. The AMPK modulator .* Int Immunopharmacol\. 2021\.$/);
    expect(citation(parseMedline(MEDLINE)[1])).toBe("Quezada-Fernandez P. Effect of green tea extract on arterial stiffness in type 2 diabetes. Int J Food Sci Nutr. 2019.");
  });
});

describe("findPapersByNct", () => {
  it("searches in chunks, then maps each paper back to the trials it cites", async () => {
    const searches: string[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string, init: RequestInit) => {
        const form = new URLSearchParams(String(init.body));
        if (url.endsWith("esearch.fcgi")) {
          searches.push(form.get("term")!);
          return Response.json({ esearchresult: { idlist: searches.length === 1 ? ["33773207", "11111111"] : ["31084381", "22222222"] } });
        }
        expect(form.get("rettype")).toBe("medline");
        return new Response(MEDLINE);
      }),
    );
    // 301 trials: two searches of at most 300.
    const ncts = ["NCT04068246", "NCT02627898", ...Array.from({ length: 299 }, (_, i) => `NCT9${String(i).padStart(7, "0")}`)];
    const found = await findPapersByNct(ncts);
    expect(searches).toHaveLength(2);
    expect(searches[0]).toContain("NCT04068246[si] OR NCT04068246[tiab]");
    expect([...found.keys()].sort()).toEqual(["NCT02627898", "NCT04068246"]);
    expect(found.get("NCT04068246")).toEqual([{ pmid: "33773207", citation: expect.stringContaining("Abdallah MS"), type: "FOUND" }]);
  });

  it("never starts more than 3 requests in a second, and retries once when NCBI says 429", async () => {
    const starts: number[] = [];
    let refused = false;
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string) => {
        starts.push(Date.now());
        if (url.endsWith("esearch.fcgi")) {
          if (!refused) {
            refused = true;
            return new Response("Too Many Requests", { status: 429 });
          }
          return Response.json({ esearchresult: { idlist: ["33773207"] } });
        }
        return new Response(MEDLINE);
      }),
    );
    // 601 trials: three searches, then the fetch. Unpaced, that's four requests at once.
    const ncts = ["NCT04068246", ...Array.from({ length: 600 }, (_, i) => `NCT8${String(i).padStart(7, "0")}`)];
    const found = await findPapersByNct(ncts);
    expect(found.get("NCT04068246")).toHaveLength(1);
    expect(starts).toHaveLength(5); // 3 searches + 1 retry + 1 fetch
    for (let i = 3; i < starts.length; i++) expect(starts[i] - starts[i - 3]).toBeGreaterThanOrEqual(1_000);
  }, 10_000);

  it("makes no request for an empty list", async () => {
    const fetch = vi.fn();
    vi.stubGlobal("fetch", fetch);
    expect((await findPapersByNct(["not-an-nct"])).size).toBe(0);
    expect(fetch).not.toHaveBeenCalled();
  });
});

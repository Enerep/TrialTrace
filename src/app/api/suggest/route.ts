import { getJson, qs } from "@/lib/sources/http";

/**
 * GET /api/suggest?kind=drug|condition&q=…
 * Autocomplete backed by ClinicalTrials.gov's own term dictionary, so suggestions are
 * phrased the way the registry indexes them. Fails soft (empty list).
 */
export async function GET(request: Request) {
  const url = new URL(request.url);
  const q = (url.searchParams.get("q") ?? "").trim().slice(0, 60);
  const kind = url.searchParams.get("kind") === "condition" ? "Condition" : "InterventionName";
  if (q.length < 2) return Response.json([]);

  try {
    const raw = await getJson<string[]>("ClinicalTrials.gov", `https://clinicaltrials.gov/api/int/suggest?${qs({ input: q, dictionary: kind })}`, 5_000);
    const seen = new Set<string>();
    const out = (Array.isArray(raw) ? raw : [])
      .filter((s) => typeof s === "string" && !/placebo/i.test(s))
      .filter((s) => (seen.has(s.toLowerCase()) ? false : (seen.add(s.toLowerCase()), true)))
      .slice(0, 8);
    return Response.json(out, { headers: { "cache-control": "public, max-age=86400" } });
  } catch {
    return Response.json([]);
  }
}

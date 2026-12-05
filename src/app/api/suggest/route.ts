import { getJson, qs } from "@/lib/sources/http";
import { drugKey, searchTargets } from "@/lib/sources/opentargets";

export interface TargetSuggestion {
  symbol: string;
  name: string;
}

/**
 * GET /api/suggest?kind=drug|condition|target&q=…
 * Drugs and conditions come from ClinicalTrials.gov's own term dictionary, so suggestions are
 * phrased the way the registry indexes them; targets come from Open Targets. Fails soft (empty list).
 */
export async function GET(request: Request) {
  const url = new URL(request.url);
  const q = (url.searchParams.get("q") ?? "").trim().slice(0, 60);
  const kind = url.searchParams.get("kind");
  if (q.length < 2) return Response.json([]);
  const headers = { "cache-control": "public, max-age=86400" };

  try {
    if (kind === "target") return Response.json(await targetSuggestions(q), { headers });
    const dictionary = kind === "condition" ? "Condition" : "InterventionName";
    const raw = await getJson<string[]>("ClinicalTrials.gov", `https://clinicaltrials.gov/api/int/suggest?${qs({ input: q, dictionary })}`, 5_000);
    const seen = new Set<string>();
    const out = (Array.isArray(raw) ? raw : [])
      .filter((s) => typeof s === "string" && !/placebo/i.test(s))
      .filter((s) => (seen.has(s.toLowerCase()) ? false : (seen.add(s.toLowerCase()), true)))
      .slice(0, 8);
    return Response.json(out, { headers });
  } catch {
    return Response.json([]);
  }
}

/** Open Targets' search also matches drug names to the targets they act on ("metformin" → complex I genes). */
const STRONG = 1_000;

/**
 * Targets the text plainly names: its symbol or a word of its name starts with the text, or a
 * strong synonym match ("HER1" → EGFR). Exact symbol first, then symbol, name and synonym
 * matches. At most 3, so drugs stay on top.
 */
async function targetSuggestions(q: string): Promise<TargetSuggestion[]> {
  const want = drugKey(q);
  const text = q.toLowerCase();
  const rank = (h: { symbol: string; name: string; score?: number }) => {
    const symbol = drugKey(h.symbol);
    if (symbol === want) return 4;
    if (symbol.startsWith(want)) return 3;
    const words = h.name.toLowerCase().split(/[\s,/-]+/);
    if (words.some((_, i) => words.slice(i).join(" ").startsWith(text))) return 2;
    return (h.score ?? 0) >= STRONG ? 1 : 0;
  };
  return (await searchTargets(q, 10))
    .map((h, i) => ({ h, r: rank(h), i }))
    .filter((x) => x.r > 0)
    .sort((a, b) => b.r - a.r || a.i - b.i)
    .slice(0, 3)
    .map(({ h }) => ({ symbol: h.symbol, name: h.name }));
}

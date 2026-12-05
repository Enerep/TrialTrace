import type { Publication } from "../types";
import { chunks } from "./chembl";
import { postForm } from "./http";

/**
 * PubMed (NCBI E-utilities): papers that cite a trial's NCT number, for trials the registry
 * links no paper to. A paper counts when its databank list or its title or abstract carries the
 * NCT number. The registry's own auto-links come from the databank list too, but they lag and
 * miss some, and abstract mentions are not linked at all.
 * https://www.ncbi.nlm.nih.gov/books/NBK25497/
 *
 * Without an API key NCBI allows 3 requests a second; NCBI_API_KEY raises that to 10. Every
 * request waits its turn (see `eutils`), so a big search can't trip the limit.
 */
const EUTILS = "https://eutils.ncbi.nlm.nih.gov/entrez/eutils";
const SOURCE = "PubMed";
/** Trials per search. PubMed silently returns nothing for very long queries (1,000+ NCT numbers). */
const PER_SEARCH = 300;
const MAX_PAPERS_PER_TRIAL = 5;

const NCT = /\bNCT\s?(\d{8})\b/gi;

/** Reviews, commentary and protocols cite trials without reporting their results. */
const NOT_RESULTS_TYPES = new Set(["Review", "Systematic Review", "Meta-Analysis", "Editorial", "Comment", "Letter", "News", "Published Erratum", "Retraction of Publication"]);
const PROTOCOL_TITLE = /\b(study|trial)? ?protocol\b|\brationale and design\b|\bdesign and rationale\b|\bstatistical analysis plan\b/i;

function common(): Record<string, string> {
  const key = process.env.NCBI_API_KEY;
  return { db: "pubmed", tool: "TrialTrace", ...(key ? { api_key: key } : {}) };
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Start times of this server's recent E-utilities requests, oldest first. */
const recent: number[] = [];

/** Wait until starting one more request keeps this server within NCBI's per-second limit. */
async function turn(): Promise<void> {
  const perSecond = process.env.NCBI_API_KEY ? 10 : 3;
  for (;;) {
    const now = Date.now();
    while (recent.length && now - recent[0] >= 1_000) recent.shift();
    if (recent.length < perSecond) {
      recent.push(now);
      return;
    }
    await sleep(1_000 - (now - recent[0]) + 10);
  }
}

/**
 * One E-utilities request, in turn. Retried once when NCBI answers 429 (too many requests),
 * which can still happen when several server instances share the limit.
 */
async function eutils<K extends "json" | "text">(tool: "esearch" | "efetch", fields: Record<string, string>, kind: K) {
  const send = async () => {
    await turn();
    return postForm(SOURCE, `${EUTILS}/${tool}.fcgi`, { ...common(), ...fields }, kind, 15_000);
  };
  try {
    return await send();
  } catch (e) {
    if (!/HTTP 429/.test((e as Error).message)) throw e;
    await sleep(1_000);
    return send();
  }
}

export interface MedlineRecord {
  pmid: string;
  title: string;
  abstract: string;
  journal: string;
  year: string;
  authors: string[];
  types: string[];
  /** NCT numbers in the databank list ("SI  - ClinicalTrials.gov/NCT01234567"). */
  databank: string[];
}

/** Parse PubMed's MEDLINE text format: "TAG - value" lines, continued by indented lines, records split by blank lines. */
export function parseMedline(text: string): MedlineRecord[] {
  const records: MedlineRecord[] = [];
  for (const block of text.split(/\n\s*\n/)) {
    const fields: [string, string][] = [];
    for (const line of block.split("\n")) {
      const m = /^([A-Z]{2,4})\s*- (.*)$/.exec(line);
      if (m) fields.push([m[1], m[2].trim()]);
      else if (/^\s{6}/.test(line) && fields.length) fields[fields.length - 1][1] += ` ${line.trim()}`;
    }
    const all = (tag: string) => fields.filter(([t]) => t === tag).map(([, v]) => v);
    const pmid = all("PMID")[0];
    if (!pmid) continue;
    records.push({
      pmid,
      title: all("TI")[0] ?? "",
      abstract: all("AB").join(" "),
      journal: all("TA")[0] ?? all("JT")[0] ?? "",
      year: (all("DP")[0] ?? "").slice(0, 4),
      authors: all("AU"),
      types: all("PT"),
      databank: all("SI").flatMap((v) => [...v.matchAll(NCT)].map((m) => `NCT${m[1]}`)),
    });
  }
  return records;
}

/** NCT numbers a record cites, and whether it looks like a results paper rather than a review or protocol. */
export function citedTrials(r: MedlineRecord): string[] {
  if (r.types.some((t) => NOT_RESULTS_TYPES.has(t)) || PROTOCOL_TITLE.test(r.title)) return [];
  const inText = [...`${r.title} ${r.abstract}`.matchAll(NCT)].map((m) => `NCT${m[1]}`);
  return [...new Set([...r.databank, ...inText])];
}

export function citation(r: MedlineRecord): string {
  const authors = r.authors.length > 3 ? `${r.authors.slice(0, 3).join(", ")}, et al` : r.authors.join(", ");
  return [authors, r.title.replace(/\.$/, ""), r.journal, r.year].filter(Boolean).join(". ") + ".";
}

/**
 * Papers in PubMed that cite each of these trials. Returns only trials with at least one paper,
 * newest papers first, as publications of type FOUND.
 */
export async function findPapersByNct(ncts: string[]): Promise<Map<string, Publication[]>> {
  const wanted = new Set(ncts.map((n) => n.toUpperCase()).filter((n) => /^NCT\d{8}$/.test(n)));
  const out = new Map<string, Publication[]>();
  if (wanted.size === 0) return out;

  // 1. Search, a few hundred trials at a time.
  const results = await Promise.all(
    chunks([...wanted], PER_SEARCH).map((g) => eutils("esearch", { term: g.map((n) => `${n}[si] OR ${n}[tiab]`).join(" OR "), retmax: "10000", retmode: "json" }, "json")),
  );
  const pmids = new Set<string>();
  for (const r of results) for (const id of (r as { esearchresult?: { idlist?: string[] } }).esearchresult?.idlist ?? []) pmids.add(id);
  if (pmids.size === 0) return out;

  // 2. Fetch the papers, and keep the trials each one cites.
  const text = await eutils("efetch", { id: [...pmids].join(","), rettype: "medline", retmode: "text" }, "text");
  const records = parseMedline(text).sort((a, b) => b.year.localeCompare(a.year));
  for (const r of records) {
    for (const nct of citedTrials(r)) {
      if (!wanted.has(nct)) continue;
      const list = out.get(nct) ?? [];
      if (list.length < MAX_PAPERS_PER_TRIAL) list.push({ pmid: r.pmid, citation: citation(r), type: "FOUND" });
      out.set(nct, list);
    }
  }
  return out;
}

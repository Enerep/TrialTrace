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
 * Without an API key NCBI allows 3 requests a second; NCBI_API_KEY raises that to 10.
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

  // 1. Search: at most 3 requests at a time, a second apart, to stay inside NCBI's rate limit.
  const groups = chunks([...wanted], PER_SEARCH);
  const pmids = new Set<string>();
  for (let i = 0; i < groups.length; i += 3) {
    if (i > 0) await new Promise((r) => setTimeout(r, 1_000));
    const results = await Promise.all(
      groups.slice(i, i + 3).map((g) =>
        postForm(SOURCE, `${EUTILS}/esearch.fcgi`, { ...common(), term: g.map((n) => `${n}[si] OR ${n}[tiab]`).join(" OR "), retmax: "10000", retmode: "json" }, "json", 15_000),
      ),
    );
    for (const r of results) for (const id of (r as { esearchresult?: { idlist?: string[] } }).esearchresult?.idlist ?? []) pmids.add(id);
  }
  if (pmids.size === 0) return out;

  // 2. Fetch the papers, and keep the trials each one cites.
  const text = await postForm(SOURCE, `${EUTILS}/efetch.fcgi`, { ...common(), id: [...pmids].join(","), rettype: "medline", retmode: "text" }, "text", 15_000);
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

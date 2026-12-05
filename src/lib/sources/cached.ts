import { cacheLife } from "next/cache";
import type { BatchDrugInfo, DrugIdentity, DrugSource, Publication, TargetMatch } from "../types";
import * as chembl from "./chembl";
import * as openTargets from "./opentargets";
import { findPapersByNct } from "./pubmed";

/*
 * Drug identity and approvals come from Open Targets, which serves ChEMBL's drug records from
 * faster infrastructure. ChEMBL's own API is the backup, used only when Open Targets fails
 * (not when it simply doesn't know a name: ChEMBL can be slow, and a typo shouldn't wait for it).
 *
 * Answers change on the scale of months, so they are cached for a day in the shared (remote)
 * cache: on Vercel every server instance sees the same entry. Failures are cached too, but
 * only for about a minute (cacheLife keeps the shortest lifetime set in a scope), so an outage
 * answers repeat searches at once and a recovery is picked up quickly. Failures are returned
 * as values rather than thrown, because production builds replace errors thrown inside a cache
 * scope with a generic message, and the dossier should say what actually went wrong.
 */

type Outcome<T> = { ok: true; value: T } | { ok: false; error: string };

const message = (e: unknown) => (e as Error).message;

function unwrap<T>(o: Outcome<T>): T {
  if (!o.ok) throw new Error(o.error);
  return o.value;
}

async function drugEntry(key: string): Promise<Outcome<DrugIdentity | null>> {
  "use cache: remote";
  cacheLife("days");
  try {
    return { ok: true, value: await openTargets.resolveDrug(key) };
  } catch (first) {
    try {
      return { ok: true, value: await chembl.resolveDrug(key) };
    } catch (second) {
      cacheLife("seconds");
      return { ok: false, error: `${message(first)}; ${message(second)}` };
    }
  }
}

export interface BatchResult {
  source: DrugSource;
  entries: [string, BatchDrugInfo][];
}

async function batchEntry(names: string[]): Promise<Outcome<BatchResult>> {
  "use cache: remote";
  cacheLife("days");
  try {
    return { ok: true, value: { source: "Open Targets", entries: [...(await openTargets.resolveDrugsBatch(names)).entries()] } };
  } catch (first) {
    try {
      return { ok: true, value: { source: "ChEMBL", entries: [...(await chembl.resolveDrugsBatch(names)).entries()] } };
    } catch (second) {
      cacheLife("seconds");
      return { ok: false, error: `${message(first)}; ${message(second)}` };
    }
  }
}

/** Papers citing these trials. `ncts` must be sorted, so the same set of trials shares an entry. */
async function papersEntry(ncts: string[]): Promise<Outcome<[string, Publication[]][]>> {
  "use cache: remote";
  cacheLife("days");
  try {
    return { ok: true, value: [...(await findPapersByNct(ncts)).entries()] };
  } catch (e) {
    cacheLife("seconds");
    return { ok: false, error: message(e) };
  }
}

export async function findPapersCached(ncts: string[]): Promise<Map<string, Publication[]>> {
  return new Map(unwrap(await papersEntry([...new Set(ncts)].sort())));
}

/** A target and its drugs. There is no backup source: ChEMBL's API has the same data, more slowly. */
async function targetEntry(key: string): Promise<Outcome<TargetMatch>> {
  "use cache: remote";
  cacheLife("days");
  try {
    return { ok: true, value: await openTargets.resolveTarget(key) };
  } catch (e) {
    cacheLife("seconds");
    return { ok: false, error: message(e) };
  }
}

/** `key` should be the normalised (trimmed, lower-case) target query. */
export async function resolveTargetCached(key: string): Promise<TargetMatch> {
  return unwrap(await targetEntry(key));
}

/** `key` should be the normalised (trimmed, lower-case) drug query, so "Metformin" and "metformin" share an entry. */
export async function resolveDrugCached(key: string): Promise<DrugIdentity | null> {
  return unwrap(await drugEntry(key));
}

export async function resolveDrugsBatchCached(names: string[]): Promise<BatchResult> {
  return unwrap(await batchEntry(names));
}

import { cacheLife } from "next/cache";
import type { DrugIdentity } from "../types";
import { resolveDrug, resolveDrugsBatch, type BatchDrugInfo } from "./chembl";

/*
 * Drug identities and approvals change on the scale of months, so ChEMBL answers are cached
 * for a day in the shared (remote) cache: on Vercel every server instance sees the same entry.
 * Repeat searches skip ChEMBL entirely and keep working through ChEMBL outages.
 *
 * Failures are cached too, but only for about a minute (cacheLife keeps the shortest lifetime
 * set in a scope). During an outage that answers repeat searches at once instead of making
 * each one wait, and a recovery is picked up quickly. Failures are returned as values rather
 * than thrown, because production builds replace errors thrown inside a cache scope with a
 * generic message, and the dossier should say what actually went wrong.
 */

type Outcome<T> = { ok: true; value: T } | { ok: false; error: string };

function unwrap<T>(o: Outcome<T>): T {
  if (!o.ok) throw new Error(o.error);
  return o.value;
}

async function drugEntry(key: string): Promise<Outcome<DrugIdentity | null>> {
  "use cache: remote";
  cacheLife("days");
  try {
    return { ok: true, value: await resolveDrug(key) };
  } catch (e) {
    cacheLife("seconds");
    return { ok: false, error: (e as Error).message };
  }
}

async function batchEntry(names: string[]): Promise<Outcome<[string, BatchDrugInfo][]>> {
  "use cache: remote";
  cacheLife("days");
  try {
    return { ok: true, value: [...(await resolveDrugsBatch(names)).entries()] };
  } catch (e) {
    cacheLife("seconds");
    return { ok: false, error: (e as Error).message };
  }
}

/** `key` should be the normalised (trimmed, lower-case) drug query, so "Metformin" and "metformin" share an entry. */
export async function resolveDrugCached(key: string): Promise<DrugIdentity | null> {
  return unwrap(await drugEntry(key));
}

export async function resolveDrugsBatchCached(names: string[]): Promise<[string, BatchDrugInfo][]> {
  return unwrap(await batchEntry(names));
}

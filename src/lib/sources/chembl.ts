import type { ApprovedIndication, BatchDrugInfo, DrugIdentity, MeshTerm } from "../types";
import { getJson, qs } from "./http";

/**
 * ChEMBL web services (EMBL-EBI). Data licensed CC BY-SA 3.0 — we display it with
 * attribution and do not redistribute a derived database.
 * https://www.ebi.ac.uk/chembl/api/data/docs
 */
const BASE = "https://www.ebi.ac.uk/chembl/api/data";

/* eslint-disable @typescript-eslint/no-explicit-any */

export async function resolveDrug(query: string): Promise<DrugIdentity | null> {
  const q = query.trim();
  const search = await getJson<any>(
    "ChEMBL",
    `${BASE}/molecule/search.json?${qs({ q, limit: 25, only: "molecule_chembl_id,pref_name,max_phase,molecule_hierarchy,molecule_synonyms" })}`,
  );
  const hits: any[] = search.molecules ?? [];
  if (hits.length === 0) return null;

  const lower = q.toLowerCase();
  const nameMatches = (m: any) =>
    m.pref_name?.toLowerCase() === lower || (m.molecule_synonyms ?? []).some((s: any) => s.molecule_synonym?.toLowerCase() === lower);
  const best = hits.find(nameMatches) ?? hits.find((m) => Number(m.max_phase) >= 4) ?? hits[0];
  const parentId: string = best.molecule_hierarchy?.parent_chembl_id ?? best.molecule_chembl_id;

  // Approved forms that ChEMBL keeps as separate, unlinked records ("LITHIUM" vs "LITHIUM CARBONATE").
  const related = hits
    .filter((m) => m.pref_name && m.pref_name.toLowerCase().startsWith(`${lower} `) && Number(m.max_phase) >= 4)
    .map((m) => ({ id: (m.molecule_hierarchy?.parent_chembl_id ?? m.molecule_chembl_id) as string, name: titleCase(m.pref_name) }))
    .filter((r, i, xs) => r.id !== parentId && xs.findIndex((x) => x.id === r.id) === i)
    .slice(0, 3);
  const ids = [parentId, ...related.map((r) => r.id)];

  const [parents, saltsRes, indRes, mechRes] = await Promise.all([
    Promise.all(ids.map((id) => getJson<any>("ChEMBL", `${BASE}/molecule/${id}.json?${qs({ only: "molecule_chembl_id,pref_name,max_phase,first_approval,molecule_synonyms" })}`))),
    getJson<any>("ChEMBL", `${BASE}/molecule.json?${qs({ molecule_hierarchy__parent_chembl_id__in: ids.join(","), limit: 100, only: "molecule_chembl_id,pref_name,max_phase,molecule_synonyms" })}`),
    getJson<any>("ChEMBL", `${BASE}/drug_indication.json?${qs({ parent_molecule_chembl_id__in: ids.join(","), max_phase_for_ind: 4, limit: 500, only: "mesh_id,mesh_heading" })}`),
    getJson<any>("ChEMBL", `${BASE}/mechanism.json?${qs({ parent_molecule_chembl_id__in: ids.join(","), limit: 50, only: "mechanism_of_action,action_type,target_chembl_id" })}`).catch(() => ({ mechanisms: [] })),
  ]);

  const synonyms = new Set<string>([q]);
  const addSyn = (m: any) => {
    if (m?.pref_name) synonyms.add(m.pref_name);
    for (const s of m?.molecule_synonyms ?? []) if (s.molecule_synonym) synonyms.add(s.molecule_synonym);
  };
  for (const m of parents) addSyn(m);
  for (const m of saltsRes.molecules ?? []) addSyn(m);

  const phases = [...parents, ...(saltsRes.molecules ?? [])].map((m: any) => (m.max_phase != null ? Number(m.max_phase) : null)).filter((x): x is number => x !== null);
  const approvals = parents.map((m: any) => m.first_approval).filter(Boolean) as number[];
  const main = parents[0];

  return {
    query: q,
    source: "ChEMBL",
    chemblId: parentId,
    name: titleCase(main.pref_name ?? best.pref_name ?? q),
    maxPhase: phases.length ? Math.max(...phases) : null,
    firstApproval: approvals.length ? Math.min(...approvals) : null,
    synonyms: [...synonyms].sort((a, b) => a.localeCompare(b)),
    approvedIndications: asApproved((indRes.drug_indications ?? []).map((i: any) => ({ id: i.mesh_id, term: i.mesh_heading }))),
    mechanisms: dedupeBy(
      (mechRes.mechanisms ?? []).map((m: any) => ({ action: m.mechanism_of_action as string, target: (m.target_chembl_id as string) ?? null })),
      (m) => m.action,
    ),
    relatedForms: related.map((r) => ({ chemblId: r.id, name: r.name })),
  };
}

/**
 * Batch-resolve many drug names (e.g. MeSH intervention terms in a condition search)
 * to ChEMBL parents + approved indications. Exact preferred-name match only — conservative
 * on purpose; unmatched drugs are shown as "approval status unknown".
 */
export async function resolveDrugsBatch(names: string[]): Promise<Map<string, BatchDrugInfo>> {
  const out = new Map<string, BatchDrugInfo>();
  const upper = [...new Set(names.map((n) => n.trim().toUpperCase()))].filter((n) => n && !n.includes(","));
  // Chunks run in parallel: a handful of concurrent requests, not one long chain.
  const pages = await Promise.all(
    chunks(upper, 60).map((chunk) =>
      getJson<any>("ChEMBL", `${BASE}/molecule.json?${qs({ pref_name__in: chunk.join(","), limit: 200, only: "molecule_chembl_id,pref_name,max_phase,molecule_hierarchy" })}`),
    ),
  );
  for (const res of pages) {
    for (const m of res.molecules ?? []) {
      const parent = m.molecule_hierarchy?.parent_chembl_id ?? m.molecule_chembl_id;
      out.set(m.pref_name.toUpperCase(), { chemblId: parent, name: titleCase(m.pref_name), maxPhase: m.max_phase != null ? Number(m.max_phase) : null, approved: [] });
    }
  }

  const parents = [...new Set([...out.values()].map((v) => v.chemblId))];
  const approvedByParent = new Map<string, MeshTerm[]>();
  const indications = await Promise.all(
    chunks(parents, 40).map(async (chunk) => {
      const rows: any[] = [];
      let url: string | null = `${BASE}/drug_indication.json?${qs({ parent_molecule_chembl_id__in: chunk.join(","), max_phase_for_ind: 4, limit: 1000, only: "parent_molecule_chembl_id,mesh_id,mesh_heading" })}`;
      while (url) {
        const res: any = await getJson<any>("ChEMBL", url);
        rows.push(...(res.drug_indications ?? []));
        url = res.page_meta?.next ? `https://www.ebi.ac.uk${res.page_meta.next}` : null;
      }
      return rows;
    }),
  );
  for (const ind of indications.flat()) {
    const list = approvedByParent.get(ind.parent_molecule_chembl_id) ?? [];
    list.push({ id: ind.mesh_id, term: ind.mesh_heading });
    approvedByParent.set(ind.parent_molecule_chembl_id, list);
  }
  for (const v of out.values()) v.approved = asApproved(approvedByParent.get(v.chemblId) ?? []);
  return out;
}

export function chunks<T>(xs: T[], size: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < xs.length; i += size) out.push(xs.slice(i, i + size));
  return out;
}


/** ChEMBL drug indications are MeSH-coded already. */
function asApproved(xs: MeshTerm[]): ApprovedIndication[] {
  return dedupeBy(
    xs.filter((x) => x.id),
    (x) => x.id,
  ).map((m) => ({ id: m.id, term: m.term, mesh: [m.id], synonyms: [] }));
}

export function dedupeBy<T>(xs: T[], key: (x: T) => string): T[] {
  const seen = new Set<string>();
  return xs.filter((x) => (seen.has(key(x)) ? false : (seen.add(key(x)), true)));
}

/** "METFORMIN HYDROCHLORIDE" → "Metformin Hydrochloride"; codes like "CK-2017357" stay upper-case. */
export function titleCase(s: string): string {
  return s
    .split(" ")
    .map((w) => (/\d/.test(w) ? w.toUpperCase() : w.toLowerCase().replace(/(^|-)([a-z])/g, (_, a, b) => a + b.toUpperCase())))
    .join(" ");
}

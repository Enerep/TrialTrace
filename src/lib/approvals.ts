import type { ApprovedIndication, MeshTerm } from "./types";

/**
 * Comparison keys for a disease name, so the registry's MeSH headings and the drug source's
 * names meet: "Diabetes Mellitus, Type 2" ↔ "type 2 diabetes mellitus", "Psychotic Disorders" ↔
 * "psychotic disorder", "Lymphoma, Large B-Cell, Diffuse" ↔ "diffuse large B-cell lymphoma".
 * Lower case, MeSH comma inversion undone, punctuation dropped, a plural "s" dropped.
 */
export function nameKeys(name: string): string[] {
  const parts = name.toLowerCase().split(",").map((p) => p.trim()).filter(Boolean);
  const forms = [parts.join(" ")];
  if (parts.length > 1) forms.push([...parts.slice(1), parts[0]].join(" "), [...parts].reverse().join(" "));
  return [...new Set(forms.map(key).filter(Boolean))];
}

function key(s: string): string {
  return s
    .replace(/[^a-z0-9]+/g, " ")
    .trim()
    .split(" ")
    .map((w) => (w.length > 3 && w.endsWith("s") ? w.slice(0, -1) : w))
    .join(" ");
}

/**
 * MeSH ids that count as approved indications: the source's own MeSH cross-references, plus
 * any MeSH term in `vocabulary` (the conditions of the trials being assessed, and their
 * ancestors) whose name matches an approved disease's name or exact synonym. Only exact
 * name matches count; a disease the source does not name is never assumed to be approved.
 */
export function approvedMeshIds(indications: ApprovedIndication[], vocabulary: Iterable<MeshTerm>): Set<string> {
  const ids = new Set<string>();
  const names = new Set<string>();
  for (const ind of indications) {
    for (const id of ind.mesh) ids.add(id);
    for (const n of [ind.term, ...ind.synonyms]) for (const k of nameKeys(n)) names.add(k);
  }
  if (names.size === 0) return ids;
  for (const m of vocabulary) if (!ids.has(m.id) && nameKeys(m.term).some((k) => names.has(k))) ids.add(m.id);
  return ids;
}

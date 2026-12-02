import type { MeshTerm } from "../types";

/**
 * Top-level MeSH "Diseases" (C) categories, verified against id.nlm.nih.gov.
 * Order matters: the first match wins, so more specific / clinically salient areas come first.
 */
const AREAS: { id: string; label: string }[] = [
  { id: "D009369", label: "Oncology" },
  { id: "D007239", label: "Infectious disease" },
  { id: "D001523", label: "Psychiatry" },
  { id: "D009422", label: "Neurology" },
  { id: "D002318", label: "Cardiovascular" },
  { id: "D004700", label: "Endocrine" },
  { id: "D009750", label: "Metabolic & nutritional" },
  { id: "D012140", label: "Respiratory" },
  { id: "D004066", label: "Gastroenterology & hepatology" },
  { id: "D007154", label: "Immunology" },
  { id: "D009140", label: "Musculoskeletal" },
  { id: "D017437", label: "Dermatology & connective tissue" },
  { id: "D005261", label: "Women's health & pregnancy" },
  { id: "D052801", label: "Urology & men's health" },
  { id: "D000091642", label: "Urology & nephrology" },
  { id: "D005128", label: "Ophthalmology" },
  { id: "D006425", label: "Hematology" },
  { id: "D009358", label: "Congenital & genetic" },
  { id: "D014947", label: "Injury" },
  { id: "D009057", label: "Oral & dental" },
  { id: "D010038", label: "ENT" },
  { id: "D064419", label: "Toxicity & drug-induced" },
  { id: "D013568", label: "Signs & symptoms" },
  { id: "D001520", label: "Behavior" },
];

/**
 * MeSH files some non-cancers under Neoplasms via "Cysts" (e.g. polycystic ovary syndrome).
 * Only call something oncology if it sits under "Neoplasms by Site" or "by Histologic Type".
 */
const TRUE_NEOPLASM = new Set(["D009371", "D009370"]);

export function therapeuticArea(mesh: MeshTerm[], ancestors: MeshTerm[]): string {
  const ids = new Set([...mesh, ...ancestors].map((m) => m.id));
  for (const a of AREAS) {
    if (!ids.has(a.id)) continue;
    if (a.id === "D009369" && !mesh.some((m) => m.id === "D009369") && ![...TRUE_NEOPLASM].some((id) => ids.has(id))) continue;
    return a.label;
  }
  return "Other";
}

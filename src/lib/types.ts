/**
 * Core domain model. Everything the UI shows is derived from these records,
 * and every derived field keeps a pointer back to the source text it came from.
 */

/** Categories for the free-text "why stopped" field. Multi-label. */
export type StopReason =
  | "safety"
  | "efficacy" // futility / lack of efficacy
  | "benefit" // stopped early because it worked / met endpoint
  | "external" // superseded by outside evidence or changed standard of care
  | "enrollment"
  | "funding"
  | "business" // sponsor / strategic / commercial decision
  | "logistics" // PI left, drug supply, operational problems
  | "regulatory"
  | "covid" // disrupted by the COVID-19 pandemic
  | "other";

export interface ReasonMatch {
  reason: StopReason;
  /** [start, end) character offsets into the original text. */
  start: number;
  end: number;
  /** The matched text, for display and audit. */
  text: string;
}

export interface StopReasonResult {
  text: string;
  reasons: StopReason[];
  primary: StopReason | null;
  matches: ReasonMatch[];
}

/** Interpretation of the posted primary-outcome statistical analyses. */
export type PrimaryResult =
  | "null" // every posted superiority-type primary analysis has p ≥ 0.05
  | "significant" // at least one primary analysis has p < 0.05 (direction NOT interpreted)
  | "noninferiority" // only non-inferiority / equivalence analyses posted (not interpreted)
  | "descriptive" // results posted, but no statistical test on primary outcome
  | "none"; // no results posted

export interface PostedAnalysis {
  outcome: string;
  pValueText: string;
  pValue: number | null;
  method?: string;
  paramType?: string;
  paramValue?: string;
  ciLower?: string;
  ciUpper?: string;
  nonInferiorityType?: string;
}

/**
 * The trial-level verdict: what this record tells a repurposing researcher.
 * Deliberately conservative — see /methodology.
 */
export type Verdict =
  | "safety_stop"
  | "efficacy_stop"
  | "null_result"
  | "superseded"
  | "not_tested" // ended for non-scientific reasons: the hypothesis was never answered
  | "stopped_unclear"
  | "significant"
  | "early_benefit"
  | "published" // completed; outcome lives in a linked or found publication
  | "silent" // completed; no posted results and no linked or found publication
  | "ongoing"
  | "lapsed"; // status not verified for 2+ years

export type VerdictFamily = "negative" | "untested" | "signal" | "elsewhere" | "unknown" | "ongoing";

/**
 * exact     — the condition IS an approved indication (approved or phase 4 for this indication)
 * narrower  — the condition is a MeSH subtype of an approved indication (e.g. type 1 diabetes under
 *             "Diabetes Mellitus"). Often still off-label in practice, so shown separately.
 * none      — unrelated to any approved indication: a repurposing attempt
 */
export type ApprovalRelation = "exact" | "narrower" | "none";

/** The role the queried drug plays in a trial. */
export type DrugRole = "investigational" | "background" | "comparator" | "unmatched";

export interface Publication {
  pmid: string | null;
  citation: string;
  /**
   * RESULT = provided by the sponsor as results; DERIVED = auto-linked by NLM via the NCT number;
   * FOUND = found by TrialTrace in PubMed (cites the NCT number) but not linked by the registry.
   */
  type: "RESULT" | "DERIVED" | "FOUND";
}

export interface MeshTerm {
  id: string;
  term: string;
}

/** Where drug identity and approvals came from. Open Targets first; ChEMBL when it is unavailable. */
export type DrugSource = "Open Targets" | "ChEMBL";

/** A disease the drug is approved for (or has reached phase 4 in), as the drug source records it. */
export interface ApprovedIndication {
  /** The source's disease id (EFO/MONDO/HP for Open Targets, MeSH for ChEMBL). */
  id: string;
  term: string;
  /** MeSH descriptor ids from the source's cross-references; may be empty. */
  mesh: string[];
  /** Exact synonyms. With `term`, matched against the trials' MeSH terms when `mesh` misses them. */
  synonyms: string[];
}

export interface Intervention {
  type: string;
  name: string;
  otherNames: string[];
}

export interface ArmGroup {
  label: string;
  type: string | null;
  interventionNames: string[];
}

/** A trial as normalised from the registry, before any query-specific interpretation. */
export interface Trial {
  nctId: string;
  title: string;
  acronym: string | null;
  status: string; // registry overallStatus, e.g. TERMINATED
  whyStopped: string | null;
  phases: string[];
  enrollment: number | null;
  enrollmentType: "ACTUAL" | "ESTIMATED" | null;
  startDate: string | null;
  primaryCompletionDate: string | null;
  completionDate: string | null;
  lastUpdate: string | null;
  statusVerified: string | null;
  sponsor: string | null;
  sponsorClass: string | null;
  conditions: string[];
  conditionMesh: MeshTerm[];
  conditionAncestors: MeshTerm[];
  interventions: Intervention[];
  interventionMesh: MeshTerm[];
  arms: ArmGroup[];
  allocation: string | null;
  masking: string | null;
  primaryPurpose: string | null;
  hasResults: boolean;
  primaryOutcomes: string[];
  analyses: PostedAnalysis[];
  publications: Publication[];
}

/** A trial interpreted for a specific query. */
export interface AssessedTrial extends Trial {
  role: DrugRole;
  roleNote: string;
  /** For drug queries: true if the trial's condition is NOT an approved indication of the drug (nor a subtype of one). */
  offLabel: boolean | null;
  /** How the trial's condition relates to the drug's approved indications. null = unknown. */
  approval: ApprovalRelation | null;
  stop: StopReasonResult | null;
  primaryResult: PrimaryResult;
  verdict: Verdict;
  verdictNotes: string[];
  /** Drugs (other than the queried one) in the trial, for combination context. */
  coInterventions: string[];
  /** Therapeutic area derived from MeSH ancestors. */
  area: string;
  /** Condition and target searches: the drugs that matter in the trial, with their role and approval context. */
  drugs: TrialDrug[];
}

export interface TrialDrug {
  key: string;
  label: string;
  role: DrugRole;
  chemblId: string | null;
  /** How the trial's condition relates to this drug's approved indications. null = unknown. */
  approval: ApprovalRelation | null;
  /** Is this drug approved for anything? null = unknown. */
  approvedAnywhere: boolean | null;
}

export interface DrugIdentity {
  query: string;
  source: DrugSource;
  chemblId: string | null;
  name: string;
  maxPhase: number | null;
  firstApproval: number | null;
  synonyms: string[];
  approvedIndications: ApprovedIndication[];
  mechanisms: { action: string; target: string | null }[];
  /**
   * Approved salt/forms merged in because the source does not link them to this record
   * (e.g. "Lithium" → Lithium Carbonate, Lithium Citrate). Shown to the user for transparency.
   */
  relatedForms: { chemblId: string; name: string }[];
}

/** A drug that acts on a target, with what's needed to find its trials and judge them. */
export interface TargetDrug {
  chemblId: string;
  name: string;
  maxPhase: number | null;
  /** How it acts on the target, e.g. "inhibitor", "agonist". */
  action: string | null;
  /** The mechanism as Open Targets words it, e.g. "Subtilisin/kexin type 9 inhibitor". */
  mechanism: string | null;
  synonyms: string[];
  approved: ApprovedIndication[];
}

/** A gene or protein target and the drugs Open Targets lists as acting on it. */
export interface TargetIdentity {
  query: string;
  source: "Open Targets";
  /** Ensembl gene id, e.g. ENSG00000169174. */
  id: string;
  symbol: string;
  name: string;
  /** Parent molecules (salts merged in), furthest phase first. */
  drugs: TargetDrug[];
  /** Drugs Open Targets lists, after merging salts, before any cap. */
  totalDrugs: number;
}

/** A target search either finds one target or offers the near misses. */
export type TargetMatch = { target: TargetIdentity; candidates: [] } | { target: null; candidates: { symbol: string; name: string }[] };

/** One drug from a batch lookup (condition mode): enough to say whether a trial is repurposing. */
export interface BatchDrugInfo {
  chemblId: string;
  name: string;
  maxPhase: number | null;
  approved: ApprovedIndication[];
}

export interface Coverage {
  source: string;
  searched: string;
  retrieved: number;
  totalAvailable: number | null;
  truncated: boolean;
  /** Human explanation of what was left out, when truncated. */
  note?: string;
  asOf: string;
}

/**
 * drug / pair (drug × condition): one drug, its trials grouped by condition.
 * condition: every drug tried for it, grouped by drug.
 * target / target_pair (target × condition): every drug acting on a target, treated like a
 * drug search (grouped by condition) or, with a condition, like a condition search (grouped by drug).
 */
export type QueryMode = "pair" | "drug" | "condition" | "target" | "target_pair";

export interface Dossier {
  version: 1;
  generatedAt: string;
  classifierVersion: string;
  /** ClinicalTrials.gov data version (date the registry snapshot was built), if reported. */
  registryVersion: string | null;
  mode: QueryMode;
  query: { drug: string | null; condition: string | null; target: string | null };
  drug: DrugIdentity | null;
  /** Target searches: the target and the drugs that were searched. */
  target: TargetIdentity | null;
  /** Drug searches: the "drug" is really a target's name, so a target search would answer better. */
  targetHint: { symbol: string; name: string } | null;
  conditionResolved: MeshTerm | null;
  trials: AssessedTrial[];
  coverage: Coverage[];
  warnings: string[];
  blindSpots: { label: string; url: string | null; why: string }[];
}

export type ProgressEvent =
  | { type: "progress"; step: string; detail?: string }
  | { type: "result"; dossier: Dossier }
  /**
   * `retryable`: an upstream source failed, so trying again may work. Otherwise the search itself
   * needs changing; `candidates` are targets the user may have meant.
   */
  | { type: "error"; message: string; retryable: boolean; candidates?: { symbol: string; name: string }[] };

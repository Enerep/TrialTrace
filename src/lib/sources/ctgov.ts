import type { ArmGroup, Intervention, MeshTerm, PostedAnalysis, Publication, Trial } from "../types";
import { parsePValue } from "../classify/results";
import { getJson, qs } from "./http";

/**
 * ClinicalTrials.gov API v2 client. Public domain data, no key required.
 * https://clinicaltrials.gov/data-api/api
 */
const BASE = "https://clinicaltrials.gov/api/v2/studies";

/** Only the fields we use — keeps 1,000 studies to a few MB instead of ~10 MB. */
const FIELDS = [
  "NCTId",
  "BriefTitle",
  "Acronym",
  "OverallStatus",
  "WhyStopped",
  "Phase",
  "EnrollmentCount",
  "EnrollmentType",
  "StartDate",
  "PrimaryCompletionDate",
  "CompletionDate",
  "StatusVerifiedDate",
  "LastUpdatePostDate",
  "LeadSponsorName",
  "LeadSponsorClass",
  "Condition",
  "InterventionType",
  "InterventionName",
  "InterventionOtherName",
  "ArmGroupLabel",
  "ArmGroupType",
  "ArmGroupInterventionName",
  "ConditionMeshTerm",
  "ConditionMeshId",
  "ConditionAncestorId",
  "ConditionAncestorTerm",
  "InterventionMeshTerm",
  "InterventionMeshId",
  "ReferencePMID",
  "ReferenceType",
  "ReferenceCitation",
  "HasResults",
  "DesignAllocation",
  "DesignMasking",
  "DesignPrimaryPurpose",
  "PrimaryOutcomeMeasure",
  "OutcomeMeasureType",
  "OutcomeMeasureTitle",
  "OutcomeAnalysisPValue",
  "OutcomeAnalysisStatisticalMethod",
  "OutcomeAnalysisParamType",
  "OutcomeAnalysisParamValue",
  "OutcomeAnalysisCILowerLimit",
  "OutcomeAnalysisCIUpperLimit",
  "OutcomeAnalysisNonInferiorityType",
].join(",");

const PAGE_SIZE = 1000;

export interface SearchParams {
  drug?: string | null;
  condition?: string | null;
  /** Restrict to drug/biological interventions (used for condition-only searches). */
  drugInterventionsOnly?: boolean;
  maxStudies: number;
  onPage?: (retrieved: number, total: number | null) => void;
  /** Stops paging (the page in flight still finishes). */
  signal?: AbortSignal;
}

export interface SearchResult {
  trials: Trial[];
  total: number | null;
  truncated: boolean;
  url: string;
}

export async function searchTrials(p: SearchParams): Promise<SearchResult> {
  const advanced = p.drugInterventionsOnly
    ? "AREA[StudyType]INTERVENTIONAL AND (AREA[InterventionType]DRUG OR AREA[InterventionType]BIOLOGICAL)"
    : "AREA[StudyType]INTERVENTIONAL";

  const baseParams = {
    "query.intr": p.drug ?? undefined,
    "query.cond": p.condition ?? undefined,
    "filter.advanced": advanced,
    fields: FIELDS,
    pageSize: PAGE_SIZE,
    countTotal: "true",
  };
  const firstUrl = `${BASE}?${qs(baseParams)}`;

  const trials: Trial[] = [];
  let total: number | null = null;
  let token: string | undefined;
  do {
    if (p.signal?.aborted) throw new Error("search abandoned");
    const url = token ? `${BASE}?${qs({ ...baseParams, pageToken: token })}` : firstUrl;
    const page = await getJson<RawPage>("ClinicalTrials.gov", url, 30_000);
    if (typeof page.totalCount === "number") total = page.totalCount;
    for (const s of page.studies ?? []) trials.push(mapStudy(s));
    token = page.nextPageToken;
    p.onPage?.(trials.length, total);
  } while (token && trials.length < p.maxStudies);

  return { trials: trials.slice(0, p.maxStudies), total, truncated: Boolean(token), url: firstUrl };
}

/** Human-facing search URL equivalent to the API query (for the coverage receipt). */
export function ctgovWebUrl(drug?: string | null, condition?: string | null) {
  return `https://clinicaltrials.gov/search?${qs({ intr: drug ?? undefined, cond: condition ?? undefined, aggFilters: "studyType:int" })}`;
}

// ---------------------------------------------------------------------------

/* eslint-disable @typescript-eslint/no-explicit-any */
type RawPage = { totalCount?: number; nextPageToken?: string; studies?: any[] };

const mesh = (xs: any[] | undefined): MeshTerm[] => (xs ?? []).map((m) => ({ id: m.id, term: m.term }));

function mapStudy(s: any): Trial {
  const p = s.protocolSection ?? {};
  const st = p.statusModule ?? {};
  const design = p.designModule ?? {};
  const arms = p.armsInterventionsModule ?? {};
  const derived = s.derivedSection ?? {};

  const interventions: Intervention[] = (arms.interventions ?? []).map((iv: any) => ({
    type: iv.type ?? "OTHER",
    name: iv.name ?? "",
    otherNames: iv.otherNames ?? [],
  }));
  const armGroups: ArmGroup[] = (arms.armGroups ?? []).map((a: any) => ({
    label: a.label ?? "",
    type: a.type ?? null,
    interventionNames: a.interventionNames ?? [],
  }));

  const publications: Publication[] = (p.referencesModule?.references ?? [])
    .filter((r: any) => r.type === "RESULT" || r.type === "DERIVED")
    .map((r: any) => ({ pmid: r.pmid ?? null, citation: r.citation ?? "", type: r.type }));

  const analyses: PostedAnalysis[] = [];
  for (const om of s.resultsSection?.outcomeMeasuresModule?.outcomeMeasures ?? []) {
    if (om.type !== "PRIMARY") continue;
    for (const a of om.analyses ?? []) {
      if (!a.pValue) continue;
      analyses.push({
        outcome: om.title ?? "",
        pValueText: String(a.pValue),
        pValue: parsePValue(String(a.pValue)),
        method: a.statisticalMethod,
        paramType: a.paramType,
        paramValue: a.paramValue,
        ciLower: a.ciLowerLimit,
        ciUpper: a.ciUpperLimit,
        nonInferiorityType: a.nonInferiorityType,
      });
    }
  }

  return {
    nctId: p.identificationModule?.nctId,
    title: p.identificationModule?.briefTitle ?? "",
    acronym: p.identificationModule?.acronym ?? null,
    status: st.overallStatus ?? "UNKNOWN",
    whyStopped: st.whyStopped ?? null,
    phases: design.phases ?? [],
    enrollment: design.enrollmentInfo?.count ?? null,
    enrollmentType: design.enrollmentInfo?.type ?? null,
    startDate: st.startDateStruct?.date ?? null,
    primaryCompletionDate: st.primaryCompletionDateStruct?.date ?? null,
    completionDate: st.completionDateStruct?.date ?? null,
    lastUpdate: st.lastUpdatePostDateStruct?.date ?? null,
    statusVerified: st.statusVerifiedDate ?? null,
    sponsor: p.sponsorCollaboratorsModule?.leadSponsor?.name ?? null,
    sponsorClass: p.sponsorCollaboratorsModule?.leadSponsor?.class ?? null,
    conditions: p.conditionsModule?.conditions ?? [],
    conditionMesh: mesh(derived.conditionBrowseModule?.meshes),
    conditionAncestors: mesh(derived.conditionBrowseModule?.ancestors),
    interventions,
    interventionMesh: mesh(derived.interventionBrowseModule?.meshes),
    arms: armGroups,
    allocation: design.designInfo?.allocation ?? null,
    masking: design.designInfo?.maskingInfo?.masking ?? null,
    primaryPurpose: design.designInfo?.primaryPurpose ?? null,
    hasResults: Boolean(s.hasResults),
    primaryOutcomes: (p.outcomesModule?.primaryOutcomes ?? []).map((o: any) => o.measure).filter(Boolean),
    analyses,
    publications,
  };
}

/** Registry data timestamp — recorded in every dossier so results are reproducible / citable. */
export async function getRegistryVersion(): Promise<{ apiVersion: string; dataTimestamp: string } | null> {
  try {
    return await getJson<{ apiVersion: string; dataTimestamp: string }>("ClinicalTrials.gov", "https://clinicaltrials.gov/api/v2/version", 8_000);
  } catch {
    return null;
  }
}

import type { ReasonMatch, StopReason, StopReasonResult } from "../types";

/**
 * Transparent, rule-based classifier for the ClinicalTrials.gov "why stopped" field.
 *
 * Design choices (see /methodology):
 *  - Multi-label. A trial can stop for slow accrual AND funding.
 *  - Every label carries the exact character span that triggered it, so the UI can
 *    highlight it and a reader can audit it. No black box.
 *  - Negation-aware for the scientifically loaded categories ("not related to safety").
 *  - Deterministic and versioned: same input → same output, forever.
 */
export const CLASSIFIER_VERSION = "stop-reasons/1.0.0";

interface Rule {
  reason: StopReason;
  patterns: RegExp[];
  /** Apply negation detection to matches of this rule. */
  negatable?: boolean;
}

const W = "[\\w/'’-]+"; // a "word" including hyphens and slashes

const RULES: Rule[] = [
  {
    reason: "safety",
    negatable: true,
    patterns: [
      /\bsafety\b/gi,
      /\badverse (drug )?(events?|effects?|reactions?)\b/gi,
      /\bS?AEs?\b/g, // case-sensitive on purpose: "AE", "SAEs"
      /\btoxicit(y|ies)\b/gi,
      /\b(hepato|cardio|nephro|neuro)?toxic\b/gi,
      /\b(hepato|cardio|nephro|neuro)toxicity\b/gi,
      /\bside[- ]effects?\b/gi,
      /\b(in)?tolerab(ility|le)\b/gi,
      /\bdeaths?\b(?! of (the |our |a )?(PI|principal investigator|investigator|sponsor|study (coordinator|doctor)))/gi,
      /\bfatal(ity|ities)?\b/gi,
      /\bhypersensitivity\b/gi,
      /\brisk[- /]?(to[- ])?benefit\b/gi,
      /\bharm(ful)?\b/gi,
    ],
  },
  {
    reason: "efficacy",
    negatable: true,
    patterns: [
      /\bfutil(e|ity)\b/gi,
      /\b(lack|absence) of (\w+ ){0,2}(efficacy|effect|effectiveness|benefit|response|activity|improvement)\b/gi,
      /\b(no|insufficient|inadequate|modest|limited|minimal|poor|low|weak) (\w+ ){0,3}(efficacy|effect|effectiveness|benefit|response|activity|improvement|lowering|reduction)\b/gi,
      /\b(not|non)[- ]?(efficacious|effective)\b/gi,
      /\bineffective(ness)?\b/gi,
      /\bno (statistically )?significant (\w+ ){0,2}(difference|effect|benefit|improvement|reduction|change)\b/gi,
      /\b(did not|didn'?t|failed to|unlikely to|would not|will not|could not) (\w+ ){0,2}(meet|achieve|reach|show|demonstrate|detect) (\w+ ){0,3}(end ?points?|objectives?|outcomes?|efficacy|benefit|significance|superiority|difference)\b/gi,
      /\bnegative (\w+ ){0,2}(results?|outcomes?|data|findings|trend)\b/gi,
      /\bconditional power\b/gi,
      /\bno (evidence|sign|signal) of (\w+ ){0,2}(efficacy|benefit|effect|activity)\b/gi,
    ],
  },
  {
    reason: "benefit",
    negatable: true,
    patterns: [
      /\b(early|overwhelming|clear|significant|positive) (evidence of )?(benefit|efficacy)\b/gi,
      /\b(efficacy|benefit|superiority) (was |has been |had been )?(demonstrated|established|shown|proven)\b/gi,
      /\b(met|achieved|reached) (its |the |all )?(\w+ )?(primary )?(end ?points?|objectives?)\b/gi,
      /\bpositive (interim )?(results?|outcomes?|findings)\b/gi,
    ],
  },
  {
    reason: "external",
    negatable: true,
    patterns: [
      /\b(new|emerging|recent|recently|published|external|other|another|previous|prior|similar) (\w+ ){0,3}(data|evidence|results?|stud(y|ies)|trials?|publications?|findings|literature|guidelines?)\b/gi,
      /\b(standard of care|treatment landscape|treatment paradigm|clinical practice|guidelines?) (\w+ ){0,2}(changed|evolved|updated)\b/gi,
      /\b(similar|competing|larger)\b[\s,]*([\w-]+[\s,]+){0,3}(stud(y|ies)|trials?)\b/gi,
      /\b(evidence|data|results?|information) (\w+ ){0,2}(became|becoming|become|now|has become) available\b/gi,
      /\b(did not|does not|do not|no longer) support (the |its )?(use|continuation|rationale)\b/gi,
      /\bno longer (\w+ ){0,1}(relevant|needed|necessary|justified|of interest|ethical|appropriate|recommended)\b/gi,
    ],
  },
  {
    reason: "enrollment",
    patterns: [
      /\brecruit\w*/gi,
      /\baccru\w*/gi,
      /\benrol\w*/gi,
      /\b(lack|shortage|paucity|insufficient|low|limited) (number )?(of )?(eligible |suitable )?(patients|participants|subjects|volunteers|cases|candidates)\b/gi,
      /\bscreen(ing)? fail\w*/gi,
      /\b(informed )?consent\b/gi,
      /\b(declin|decreas|drop|fall|fell|low|reduc)\w* (\w+ ){0,3}(incidence|cases|prevalence|infections?)\b/gi,
    ],
  },
  {
    reason: "funding",
    patterns: [/\bfund\w*/gi, /\bfinanc\w*/gi, /\bgrants?\b/gi, /\bbudget\w*/gi, /\bmoney\b/gi, /\bcosts?\b/gi, /\b(lack of|insufficient|limited) resources\b/gi],
  },
  {
    reason: "business",
    patterns: [
      /\bbusiness\b/gi,
      /\bcommercial\w*/gi,
      /\bstrateg\w*/gi,
      /\b(re)?prioriti[sz]\w*/gi,
      /\bportfolio\b/gi,
      /\b(sponsor|company|corporate|management|internal|marketing)('s)? (\w+ ){0,2}decision\b/gi,
      /\bsponsor\w* (has |have )?(decid|withdr|terminat|cancel|discontinu)\w*/gi,
      new RegExp(`\\b(program|programme|development|project|product|compound|collaboration|partnership|licen[cs]e) (${W} ){0,2}(terminated|discontinued|stopped|ended|halted|cancell?ed|withdrawn|closed)\\b`, "gi"),
      /\b(ended|terminated|discontinued|stopped) (the |its )?(\w+ )?(collaboration|partnership|program|programme|development|license|licence)\b/gi,
      /\b(acqui(red|sition)|merger)\b/gi,
    ],
  },
  {
    reason: "regulatory",
    patterns: [
      /\bFDA\b/g,
      /\bEMA\b/g,
      /\bIRBs?\b/g,
      /\b(MHRA|PMDA|NMPA|ANVISA|CDSCO)\b/g,
      /\bethic(s|al) (committee|board|approval|review)\b/gi,
      /\bregulator\w*/gi,
      /\bclinical hold\b/gi,
      /\bEUA\b/g,
      /\bemergency use authori[sz]ation\b/gi,
      /\bpost[- ]?marketing (requirement|commitment)s?\b/gi,
      /\b(health|competent) authorit\w*/gi,
      /\b(lack of|awaiting|without|failed to obtain|pending|no) (\w+ ){0,2}approvals?\b/gi,
    ],
  },
  {
    reason: "logistics",
    patterns: [
      new RegExp(
        `\\b(PIs?|principal investigators?|investigators?|co-investigators?|study (coordinator|staff|doctor|team)|(key )?personnel|staff)('s)? (${W} ){0,3}(left|leav\\w*|mov\\w*|relocat\\w*|retir\\w*|chang\\w*|depart\\w*|transferr?\\w*|no longer|illness|died|passed away)\\b`,
        "gi",
      ),
      /\binvestigator('s)? (choice|decision|request)\b/gi,
      /\b(death|illness|retirement|departure|relocation|loss|leave) of (the |our |a )?(PI|principal investigator|(co-)?investigator|study (coordinator|doctor))\b/gi,
      /\b(drug|medication|product|supply|supplies|IMP|placebo|vaccine)s? (\w+ ){0,3}(supply|availab\w*|unavailab\w*|expir\w*|shortage|manufactur\w*)\b/gi,
      /\b(unable to (secure|obtain|source|procure)|shortage of|expir(y|ed|ation) of|unavailab\w* of) (\w+ ){0,3}(drugs?|medications?|supply|supplies|products?|placebo)\b/gi,
      /\btechnical (issues?|problems?|difficult\w*|reasons?)\b/gi,
      /\badministrativ\w*/gi,
      /\blogistic\w*/gi,
      /\boperational\w*/gi,
      /\bfeasib\w*/gi,
      /\b(insufficient|lack of|shortage of|limited|no) (\w+ ){0,2}(staff\w*|personnel|study team|coordinators?)\b/gi,
      /\bsites? (clos\w*|issues?|problems?)\b/gi,
    ],
  },
  {
    reason: "covid",
    patterns: [/\bcovid([- ]?19)?\b/gi, /\bsars[- ]?cov[- ]?2\b/gi, /\bcoronavirus\b/gi, /\bpandemic\b/gi],
  },
];

/** Order used to pick the single most important reason. Science first. */
export const REASON_PRECEDENCE: StopReason[] = [
  "safety",
  "efficacy",
  "benefit",
  "external",
  "enrollment",
  "funding",
  "business",
  "regulatory",
  "logistics",
  "covid",
  "other",
];

/** "Withdrawn", "Terminated", "N/A" … — text that restates the status but gives no reason. */
const TAUTOLOGY =
  /^\s*(study |trial |protocol )?(was |has been )?(withdrawn|terminated|stopped|suspended|cancell?ed|closed|halted|n\/?a|none|other|unknown|see (above|below)|not applicable|-+|\.)\.?\s*$/i;

const NEGATOR = /\b(no|not|unrelated|without|none|nor|never|neither|nothing)\b/i;
const CLAUSE_BREAK = /[.;:!?()]/;

/**
 * True if the match is negated by a negator among the ≤5 words directly before it, within the
 * same clause: "no major safety …", "not related to a safety concern". A negator further back
 * ("Study was not initiated due to evidence …") does not count.
 */
function isNegated(text: string, start: number): boolean {
  let prefix = text.slice(Math.max(0, start - 60), start);
  const lastBreak = Math.max(...[...prefix].map((c, i) => (CLAUSE_BREAK.test(c) ? i : -1)));
  if (lastBreak >= 0) prefix = prefix.slice(lastBreak + 1);
  const words = prefix.trim().split(/[\s,/-]+/).filter(Boolean).slice(-5).join(" ");
  return NEGATOR.test(words);
}

export function isDsmbStop(text: string): boolean {
  return /\b(DSMB|DMC|IDMC|DSMC|data (and )?safety monitoring (board|committee)|data monitoring committee)\b/i.test(text);
}

export function classifyStopReason(raw: string | null | undefined): StopReasonResult | null {
  if (!raw || !raw.trim()) return null;
  const text = raw.trim();

  if (TAUTOLOGY.test(text)) {
    return { text, reasons: [], primary: null, matches: [] };
  }

  const matches: ReasonMatch[] = [];
  for (const rule of RULES) {
    for (const pattern of rule.patterns) {
      pattern.lastIndex = 0;
      for (const m of text.matchAll(pattern)) {
        const start = m.index ?? 0;
        // "DSMB recommended…" mentions "safety" inside the acronym expansion — not a safety finding.
        if (rule.reason === "safety" && /data (and )?safety monitoring/i.test(text.slice(Math.max(0, start - 10), start + 30))) continue;
        if (rule.negatable && isNegated(text, start)) continue;
        matches.push({ reason: rule.reason, start, end: start + m[0].length, text: m[0] });
      }
    }
  }

  // Resolve overlapping spans: keep the earliest, longest match; drop spans nested inside it.
  matches.sort((a, b) => a.start - b.start || b.end - a.end);
  const kept: ReasonMatch[] = [];
  for (const m of matches) {
    const overlaps = kept.find((k) => m.start < k.end && m.end > k.start);
    if (!overlaps) kept.push(m);
    else if (overlaps.reason !== m.reason && m.end > overlaps.end) {
      // partially overlapping different reason: keep both reasons, trim this span
      kept.push({ ...m, start: overlaps.end, text: text.slice(overlaps.end, m.end) });
    }
  }

  const reasonSet = new Set(kept.map((m) => m.reason));
  // "benefit" phrased as "did not meet primary endpoint" is caught by efficacy; never keep both from one span.
  if (reasonSet.has("benefit") && reasonSet.has("efficacy")) reasonSet.delete("benefit");

  const reasons = REASON_PRECEDENCE.filter((r) => reasonSet.has(r));
  if (reasons.length === 0) reasons.push("other");

  return {
    text,
    reasons,
    primary: reasons[0],
    matches: kept.filter((m) => reasonSet.has(m.reason)),
  };
}

export const REASON_LABEL: Record<StopReason, string> = {
  safety: "Safety / tolerability",
  efficacy: "Lack of efficacy / futility",
  benefit: "Early benefit",
  external: "Superseded by other evidence",
  enrollment: "Recruitment / enrollment",
  funding: "Funding",
  business: "Business / strategic",
  regulatory: "Regulatory / ethics",
  logistics: "Logistics / personnel / supply",
  covid: "COVID-19 disruption",
  other: "Other / unclassified",
};

/** Reasons that say nothing about whether the drug works. */
export const NON_SCIENTIFIC: StopReason[] = ["enrollment", "funding", "business", "regulatory", "logistics", "covid"];

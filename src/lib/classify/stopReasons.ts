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
export const CLASSIFIER_VERSION = "stop-reasons/2.1.0";

interface Rule {
  reason: StopReason;
  patterns: RegExp[];
  /** Apply negation detection to matches of this rule. */
  negatable?: boolean;
}

const W = "[\\w/'’-]+"; // a "word" including hyphens and slashes

// Words before a match that mean the drug is only being looked at, not that a problem was found:
// "to assess the safety", "pending review of safety data", "analysis of efficacy".
const REVIEW_CONTEXT = /\b(review(ing)?|pending|await\w*|collect\w*|assess\w*|evaluat\w*|characteri[sz]\w*|monitor\w*|regarding|analys[ie]s of|data on)\s*(the\s+|of\s+)?$/i;
const REVIEWED_THING = /^\s*(and (efficacy|tolerability|pharmacokinetics|PK)\b|data\b|analys[ie]s\b|reviews?\b|evaluations?\b|assessments?\b|information\b|profile\b|[.;:]|$)/i;
// Words after a match that make it neutral: "safety objective achieved", "safety … were not factors".
const NEUTRAL_AFTER =
  /^[\s\w()/,-]{0,40}?\b(objectives? (was |were |has been |have been )?(achieved|met)|end ?points? (was |were |has been )?(reached|met|achieved)|(has |have )?been (characteri[sz]ed|established|assessed|evaluated)|characteri[sz]ed|consistent with|acceptable|as expected|(were |was |are |is )?not (a |the )?(factors?|reasons?|issues?|concerns?|related|involved|cause))\b/i;

const ROLE =
  "(Dr\\.?|doctor|PIs?|principal investigators?|primary investigator|investigators?|sub-investigators?|co-investigators?|researchers?|therapists?|surgeons?|nurses?|chair|fellow|author|designer|study (coordinator|staff|doctor|team|chair|nurse|designer)|(key )?personnel|staff|person responsible)";
const ROLE_CHANGE =
  "(left|leav\\w*|mov\\w*|relocat\\w*|retir\\w*|chang\\w*|depart\\w*|transferr?\\w*|no longer|illness|died|passed away|resign\\w*|separat\\w*|completed|employ\\w*|assigned)";
const NOT_AN_EVENT = "(?!(screen|enrol|recruit|drop|withdraw|loss|lost|non-?complian|protocol|patients|participants|subjects|eligible|sites?|inclusions?))";

const RULES: Rule[] = [
  {
    reason: "safety",
    negatable: true,
    patterns: [
      /\bsafety\b/gi,
      /\badverse (drug )?(events?|effects?|reactions?|findings)\b/gi,
      /\bS?AEs?\b/g, // case-sensitive on purpose: "AE", "SAEs"
      /\btoxicit(y|ies)\b/gi,
      /\b(hepato|cardio|nephro|neuro)?toxic\b/gi,
      /\bhepa\w*toxic\w*/gi, // includes the common misspelling "hepatoxicity"
      /\b(cardio|nephro|neuro)toxicity\b/gi,
      /\btoxicolog\w*/gi,
      /\bcarcinogen\w*/gi,
      /\b(non-?clinical|pre-?clinical|animal) (\w+ ){0,2}(findings|toxicity)\b/gi,
      /\bside[- ]effects?\b/gi,
      /\b(in)?tolerab(ility|le)\b/gi,
      /\b(poorly|badly|not (well )?) ?tolerated\b/gi,
      /\b(DLTs?|dose[- ]limiting)\b/g,
      /\bdeaths?\b(?! of (the |our |a )?(PI|principal investigator|investigator|sponsor|study (coordinator|doctor)))/gi,
      /\bfatal(ity|ities)?\b/gi,
      /\bmortality\b/gi,
      /\bhypersensitivity\b/gi,
      /\bcomplications?\b/gi,
      /\bunsafe\b/gi,
      /\brisks? that\b/gi,
      /\brisk[- /]?(to[- ])?benefit\b/gi,
      /\bbenefit[- /]?(to[- ])?risk\b/gi,
      /\brisks? (to|for) (the )?(study )?(participants|patients|subjects|volunteers)\b/gi,
      /\bpos(e|es|ed|ing) (a |an )?(\w+ )?risk\b/gi,
      /\b(higher|increased|greater|elevated|excess\w*|unacceptabl[ey]) (\w+ ){0,2}risks? of\b/gi,
      /\b(elevat\w*|increas\w*|rais\w*|abnormal\w*) (\w+ ){0,3}(transaminases?|liver (enzymes?|function)|ALT|AST|LFTs?|bilirubin|creatinine|lipase|amylase|blood pressure|QTc?)\b/gi,
      /\b(no|not|without|failed to) (\w+ ){0,3}(well[- ]tolerated|tolerable|safe) doses?\b/gi,
      new RegExp(`\\b(high|higher|increased|greater|excess\\w*|unexpected\\w*|more) (than (expected|anticipated) )?(\\w+ ){0,2}(incidence|occurrence|frequency|rate|rates|cases|episodes|events) of ${NOT_AN_EVENT}`, "gi"),
      /^\s*(the )?(incidence|occurrence) of\b/gi,
      /\b(patients?|subjects?|participants?|volunteers?) (\w+ ){0,2}experienc\w*/gi,
      /\bharm(ful)?\b/gi,
    ],
  },
  {
    reason: "efficacy",
    negatable: true,
    patterns: [
      /\bfutil(e|ity)\b/gi,
      /\b(lack(s|ed|ing)?( of)?|absence of) (\w+ ){0,2}(efficacy|effect|effectiveness|benefit|response|activity|improvement)\b(?![ /]+(\w+[ /]+)?(concerns?|issues?|data|analys[ie]s)\b)/gi,
      /\b(no|insufficient|insuficient|inadequate|modest|limited|minimal|poor|low|lower|weak|reduced|decreased) (\w+ ){0,3}(efficacy|effects?|effectiveness|benefit|responses?|activity|improvement|lowering|reduction)\b(?![ /]+(\w+[ /]+)?(concerns?|issues?|reasons?|problems?|factors?|related|implications?|analys[ie]s|evaluations?|assessments?|data|signals?|findings)\b)/gi,
      /\b(not|non)[- ]?(enough |sufficiently |very )?(efficacious|effective)\b/gi,
      /\bineffective(ness)?\b/gi,
      /\bnon-?significant\b/gi,
      /\bno (statistically |clinically )?(significant |meaningful |relevant )?(\w+ ){0,2}(differences?|diff|effect|benefit|improvement|reduction|changes?)\b(?![ /]+(\w+[ /]+)?concerns?\b)/gi,
      /\b(did not|didn'?t|failed to|unlikely to|would not|will not|could not|does not|do not) (\w+ ){0,2}(meet|achieve|reach|show|demonstrate|detect|see|observe|find) (\w+ ){0,4}((co-?)?end ?points?|objectives?|outcomes?|efficacy|benefit|beneficial|effective|significance|superiority|difference|differences|improvement|effect|response|activity|advantage)\b/gi,
      /\b(not|never) (\w+ ){0,2}(meet|meeting|met|reach|reached|reaching|achieve|achieved|achieving|attain\w*) ([\w'’]+ ){0,3}((co-?)?end ?points?|objectives?|hypothes[ie]s|significance)\b/gi,
      /\b(miss(ed|es|ing)?|fail(ed|s|ure|ing)?( to meet)?) (the |its |their )?(\w+ ){0,2}(co-?)?(end ?points?|objectives?)\b/gi,
      /\bhypothes[ie]s (\w+ ){0,8}(was |were )?not (supported|confirmed)\b/gi,
      /\b(end ?points?|objectives?|hypothes[ie]s) (\w+ ){0,4}(not|never|cannot|can ?not|could not|unlikely to) (be )?(met|reached|achieved|supported|confirmed|attained)\b/gi,
      /\b(inability|unable|unlikely|too small|failed|fail) (\w+ ){0,3}(to )?(reach|achieve|show|detect|demonstrate) (\w+ ){0,4}(statistical(ly)? )?significan\w*/gi,
      /\bnegativ(e|ity)\b (of (the )?)?(\w+ ){0,3}(results?|outcomes?|data|findings|trends?|pharmacodynamics|analys[ie]s|stud(y|ies)|trials?)\b/gi,
      /\b(efficacy|effects?|benefit|activity|responses?|results?) (\w+ ){0,7}(was |were |is |are )?(not (evident|sufficient|significant|satisfactory|seen|observed|demonstrated|good enough|large enough|favou?rable|encouraging|promising)|insufficient|disappointing|unsatisf\w*|discouraging|(lower|less) than|inferior)\b/gi,
      /\b(efficacy|benefit|effect) (\w+ ){0,7}(was |is |seems |appeared )?(unlikely|improbable)\b/gi,
      /\b(not|none|never|did not|failed to) (\w+ ){0,4}(fulfil\w*|meet|met) (\w+ ){0,1}expectations\b/gi,
      /\b(un|non-?)satisf\w* (\w+ ){0,2}(results?|outcomes?|efficacy|responses?|benefit|data)\b/gi,
      /\b(disappointing|poor|discouraging|unfavou?rable|non-?favou?rable|inconclusive|unconvincing) ([\w-]+ ){0,2}(results?|outcomes?|efficacy|data|responses?)\b/gi,
      /\b(results?|data|outcomes?) (\w+ ){0,2}(were |was )?(inconclusive|disappointing|discouraging|unfavou?rable|not favou?rable)\b/gi,
      /\b(low|lower|reduced|decreased|poor|inadequate) (\w+ ){0,1}(cure|response|success|remission|healing|survival) rates?\b/gi,
      /\b(high|higher|increased) (\w+ ){0,2}(treatment failures?|failure rates?)\b/gi,
      /\b(did not|does not|not) merit\b/gi,
      /\bno (\w+ ){0,2}(advantage|added value|additional benefit)\b/gi,
      /\b(results?|data|analys[ie]s|findings|profile|outcomes?) (\w+ ){0,5}(did not|does not|do not|would not|will not|could not) support\b/gi,
      /\b(low|small|poor|limited) (probability|likelihood|chance) of (\w+ ){0,2}(success|positive|benefit|efficacy|demonstrating|showing|reaching|achieving|meeting|detecting)\b/gi,
      /\bunlikely to (change|alter|affect) (the )?(results?|outcome|conclusions?)\b/gi,
      /\b(smaller|lower|less) than (expected|anticipated|hypothesi[sz]ed) (\w+ ){0,2}(effects?|decline|differences?|reduction|improvement|response|benefit|efficacy)\b/gi,
      /\bconditional power\b/gi,
      /\bno (evidence|sign|signal) of (\w+ ){0,2}(efficacy|benefit|effect|activity)\b/gi,
    ],
  },
  {
    reason: "benefit",
    negatable: true,
    patterns: [
      /\b(early|overwhelming|clear|significant|positive) (evidence of )?(benefit|efficacy)\b/gi,
      /\b(efficacy|benefit|superiority|advantage|effectiveness) (was |were |has been |had been )?(clearly )?(demonstrated|established|shown|proven)\b/gi,
      /\b(met|achieved|reached) (its |the |all )?(\w+ )?(primary )?(end ?points?|objectives?)\b/gi,
      /\bprimary (efficacy )?end ?points? (was |were |has been |have been |had been )?(met|reached|achieved)\b/gi,
      /\bpositive (interim )?(results?|outcomes?|findings)\b/gi,
      /\bsignificant(ly)? (\w+ ){0,2}(reduction|decrease|improvement|benefit|advantage|results?|better|superior|end ?point|efficacy)\b/gi,
      /\b(clear|clearly identifiable|obvious|evident|substantial|marked) (\w+ )?benefits?\b/gi,
    ],
  },
  {
    // Outside evidence about the drug or the question: other trials' results, new data, changed practice.
    // Competing or replacement studies are organisational and count as "business" below.
    reason: "external",
    negatable: true,
    patterns: [
      /\b(new|emerging|recent(ly)?|published|external|other|another|previous|prior(?! to)|similar|identical|sister|related|parallel|companion) (\w+ ){0,3}(data|evidence|results?|publications?|findings|literature|guidelines?|meta-?analys[ie]s|information|abstracts?|reports?)\b/gi,
      /\b(results?|data|findings|outcomes?|experience|evidence) (\w+ ){0,1}(of|from|in) (a |an |the )?(\w+ ){0,3}(similar|identical|sister|other|another|previous|prior|related|parallel|companion|recent|recently|completed|published) (\w+ ){0,2}(stud(y|ies)|trials?)\b/gi,
      /\b(similar|identical|sister|other|another|previous|prior|related|parallel|companion|follow-on|parent) (\w+ ){0,3}(stud(y|ies)|trials?)\b[^.;]{0,60}?\b(did not (meet|show|demonstrate|achieve|reach|support)|fail\w*|show(ed|n|s)?|demonstrat\w*|found|reported|reveal\w*|raised|proven|completed|done|conducted|performed|published)\b/gi,
      /\b(already|previously) (been )?(proven|shown|demonstrated|established|published|answered|addressed|reported)\b/gi,
      /\b(standard of care|standards of care|treatment landscape|treatment paradigm|clinical practice|(treatment |clinical )?guidelines?) (\w+ ){0,2}(changed|evolved|updated|changes)\b/gi,
      /\b(changes?|evolution|shift) (in|of) (the )?(standards? of care|treatment landscape|treatment paradigm|clinical practice|(treatment |clinical )?guidelines?)\b/gi,
      /\b(evidence|data|results?|information) (\w+ ){0,2}(became|becoming|become|now|has become) available\b/gi,
      /\b(did not|does not|do not|no longer) support (the |its )?(use|continuation|rationale)\b/gi,
      /\bno longer (\w+ ){0,1}(justified|ethical|appropriate|recommended)\b/gi,
      /\b(lack|loss) of (clinical )?equipoise\b/gi,
      /\bunethical\b/gi,
    ],
  },
  {
    reason: "enrollment",
    patterns: [
      /\brecrui?t\w*/gi, // includes the common misspelling "recrutment"
      /\ba?ccru\w*/gi,
      /\bacrual\w*/gi,
      /\benrol\w*/gi,
      /\binclusions?\b/gi,
      /\b(include|included|including|inclusion of) (\w+ ){0,2}(patients?|participants?|subjects?|cases)\b/gi,
      /\b(patients?|participants?|subjects?|cases) (\w+ ){0,2}(were |was |been |are )?(not )?included\b/gi,
      /\b(lack|shortage|paucity|insufficient|insuficient|inadequate|low|limited|small|few|too few|to few|not enough|no|decreas\w*|reduced) (number of |numbers of |pool of )?(\w+ ){0,2}(patients?|participants?|subjects?|volunteers?|cases|candidates|population)\b/gi,
      /\b(find|finding|identify\w*|locat\w*|getting|get|reach\w*) (\w+ ){0,3}(patients?|participants?|subjects?|volunteers?|cases|population)\b/gi,
      /\b(refus\w*|unwilling\w*|reluctan\w*|declin\w*) (\w+ ){0,2}(to )?(participate|enter|join|take part|be randomi[sz]ed|consent|enrol\w*)\b/gi,
      /\bwilling(ness)? to participate\b/gi,
      /\b(poor|inadequate|low|insufficient) retention\b/gi,
      /\b(drop[- ]?outs?|dropped out|loss to follow[- ]?up|lost to follow[- ]?up)\b/gi,
      /\b(target|required|planned|pre-?specified|projected|needed|expected|sufficient|minimum) (\w+ ){0,2}(number|sample size|no\.)/gi,
      /\bpopulation (\w+ ){0,2}(not available|unavailable|smaller|too small|lower|limited)\b/gi,
      /\beligi?b\w*/gi,
      /\bscreen(ing)? fail\w*/gi,
      /\b(informed )?consent\b/gi,
      /\b(declin|decreas|drop|fall|fell|low|reduc)\w* (\w+ ){0,3}(incidence|cases|prevalence|infections?)\b/gi,
      /\b(prevalence|prev\.|incidence|number of (cases|infections?)) (\w+ ){0,4}(lower|fell|fallen|decreas\w*|declin\w*|reduc\w*|dropped|smaller)\b/gi,
    ],
  },
  {
    reason: "funding",
    patterns: [
      /\b(under)?fund\w*/gi,
      /\bfinanc\w*/gi,
      /\bgrants?\b/gi,
      /\bbudget\w*/gi,
      /\bmoney\b/gi,
      /\bcosts?\b/gi,
      /\b(payment|reimburs\w*|insurance)\b/gi,
      /\b(lack of|insufficient|limited) resources\b/gi,
    ],
  },
  {
    reason: "business",
    patterns: [
      /\bbusiness\b/gi,
      /\bcommercial\w*/gi,
      /\bstrateg\w*/gi,
      /\b(re)?prioriti[sz]\w*/gi,
      /\bpriorit(y|ies)\b/gi,
      /\bport\w*folio\b/gi,
      /\bspons[oe]r\w*/gi,
      /\b(company|companies|corporate|corporation|management)\b/gi,
      /\b(?!(?:DSMB|DMC|IDMC|DSMC|IRB|FDA|EMA|IEC)\b)[A-Z][A-Za-z&]*[A-Z]('s)? (decision|decided)\b/g,
      /\b(PI|principal investigator)('s)? (decision|decided|request|discretion)\b/gi,
      /\b(withdrawn|terminated|closed|halted|stopped|cancell?ed) (by|at the request of) (the )?(PI|principal investigator)\b/gi,
      /\b(marketing|internal|executive)('s)? (\w+ ){0,2}decision\b/gi,
      new RegExp(`\\b(program|programme|development|project|product|compound|collaboration|partnership|licen[cs]e) (${W} ){0,2}(terminated|discontinued|stopped|ended|halted|cancell?ed|withdrawn|closed|suspended|ceased|abandoned|paused)\\b`, "gi"),
      /\b(ended|terminated|discontinu\w*|stopped|suspend\w*|ceas\w*|halt\w*|abandon\w*) (the |its )?(\w+ )?(collaboration|partnership|program|programme|development|license|licence)\b/gi,
      /\b(acqui(red|sition)|merger)\b/gi,
      /\b(bankrupt\w*|insolven\w*|liquidat\w*|restructur\w*|reorgani[sz]\w*|shut ?down|sold|ownership)\b/gi,
      /\b(contract\w*|agreements?|negotiat\w*|rights)\b/gi,
      /\bchange (in|of|to) (\w+ ){0,3}(development|direction|plans?|priorit\w*|strategy|portfolio|focus|company)\b/gi,
      /\b(re-?evaluat\w*|re-?assess\w*|review) (of )?(\w+ ){0,3}(development|program|programme|indications?|path|plans?|priorit\w*|port\w*folio)\b/gi,
      /\b(not|no longer) (\w+ ){0,2}(pursu\w*|proceed\w*)\b/gi,
      /\b(decided|chose|elected|decision|wish(ed)?|want(ed|s)?) (\w+ ){0,1}not to (pursue|proceed|renew|start|initiate|conduct|carry)\b/gi,
      /\bno longer (\w+ ){0,1}(relevant|needed|necessary|of interest|required)\b/gi,
      /\b(lost|loss of|no|no further|lack of|limited|declining|waning) (\w+ ){0,2}interest\b/gi,
      /\b(withdr\w*|lack of|terminated|loss of|lost|no) (\w+ ){0,2}support\b/gi,
      /\b(market(ing)? authori[sz]ation|label expansion|approved (\w+ ){0,2}label)\b/gi,
      // Competing or replacement studies: an organisational reason, not evidence about the drug.
      /\b(competing|similar|larger|bigger|another|new|other|subsequent|alternative|replacement|follow-?up|separate|combined)\b[\s,]*((?!than\b)[\w-]+[\s,]+){0,3}(stud(y|ies)|trials?|protocols?)\b/gi,
      /\b(replac\w*|incorporat\w*|merg\w*|combin\w*|absorb\w*|integrat\w*|superseded|substituted) (\w+ ){0,2}(by|with|into|in|to) (\w+ ){0,3}(stud(y|ies)|trials?|protocols?|programs?|programmes?)\b/gi,
      /\b(focus|refocus|redirect) (\w+ ){0,4}(on|to|towards|resources|efforts)\b/gi,
    ],
  },
  {
    reason: "regulatory",
    patterns: [
      /\bFDA\b/g,
      /\b(EMA|EMEA|MHRA|PMDA|NMPA|ANVISA|CDSCO|TGA|CMS|IEC|METC|HREC|IND|IDE)\b/g,
      /\bIRBs?\b/g,
      /\b(Health Canada|European Medicines? Agency|Swissmedic)\b/gi,
      /\binstitutional review board\b/gi,
      /\bethic(s|al) (committee|board|approval|review)\b/gi,
      /\bregulat(or|ion)\w*/gi,
      /\bcontinuing review\b/gi,
      /\bunder review\b/gi,
      /\bclinical hold\b/gi,
      /\bEUA\b/g,
      /\bemergency use authori[sz]ation\b/gi,
      /\bpost[- ]?marketing (requirement|commitment)s?\b/gi,
      /\b(health|competent) authorit\w*/gi,
      /\b(lack of|awaiting|without|failed to obtain|pending|no) (\w+ ){0,2}approvals?\b/gi,
      /\b(non-?approval|disapprov\w*|not (\w+ ){0,1}approved|approval (\w+ ){0,1}(lapse\w*|expir\w*|withdrawn|denied|revoked|suspended)|(lapse\w*|expir\w*) (of )?(\w+ ){0,1}approval)\b/gi,
      /\b(not|never|didn'?t|did not) (get|obtain|receive|granted|submitted)( \w+){0,2} (approval|IND|clearance)\b/gi,
      /\b(government\w*|legislat\w*|laws?)\b/gi,
      /\b(suspension|withdrawal|revocation) of (\w+ ){0,2}(licen[cs]e|authori[sz]ation|marketing)\b/gi,
    ],
  },
  {
    reason: "logistics",
    patterns: [
      new RegExp(`\\b${ROLE}('s)? (${W} ){0,3}${ROLE_CHANGE}\\b`, "gi"),
      /\binvestigator('s)? (choice|decision|request)\b/gi,
      /\b(death|illness|retirement|departure|relocation|loss|leave) of (the |our |a )?(PI|principal investigator|(co-)?investigator|study (coordinator|doctor))\b/gi,
      /\b(loss|change|changes|transfer|turnover|departure|leaving) (of|in|to) (the )?(\w+ ){0,2}(staff|personnel|investigator('s)?|PI|person|team|researcher)\b/gi,
      /\bstaffing\b/gi,
      /\b(resign\w*|relocat\w*)\b/gi,
      /\b(changed|change of|new) (\w+ ){0,1}(jobs?|employment|employer|position|affiliation|institution)\b/gi,
      /\bno longer (is |works |working )?(at|with|employed)\b/gi,
      /\b(study|trial) (was )?(moved|relocated|transferred)\b|\bmoved (the )?(study|trial)\b/gi,
      /\b(drug|medication|product|supply|supplies|IMP|placebo|vaccine)s? (\w+ ){0,3}(supply|availab\w*|unavailab\w*|expir\w*|shortage|manufactur\w*)\b/gi,
      /\b(unable to (secure|obtain|source|procure)|shortage of|expir(y|ed|ation) of|unavailab\w* of) (\w+ ){0,3}(drugs?|medications?|supply|supplies|products?|placebo)\b/gi,
      /\bunable to (procure|source|secure|obtain|receive|get)\b/gi,
      /\b(un)?availab\w* (of )?(the )?(\w+ ){0,2}(drugs?|medications?|agents?|products?|suppl(y|ies)|devices?|vaccines?|IMP|placebo|investigational|resources?|staff|personnel|equipment|materials?|reagents?)\b/gi,
      /\b(drugs?|medications?|agents?|products?|suppl(y|ies)|devices?|vaccines?|IMP|placebo|resources?|materials?) (\w+ ){0,3}(not |no longer |un)?availab\w*/gi,
      /\b(not|no longer|never) (\w+ ){0,1}available\b/gi,
      /\b(from|in|on) the market\b/gi,
      /\b(manufactur\w*|production|formulation|suppl(y|ies|ied|ier|iers)|re-?suppl\w*|procur\w*|deliver\w*|shipment|shipping|reagents?|expir\w*)\b/gi,
      /\b(not|never|didn'?t|did not) (\w+ ){0,1}(sent|delivered|receiv\w*|reciev\w*|supplied|shipped)\b/gi,
      /\b(off|from) the market\b|\bno longer (made|marketed|manufactured|supplied|produced|sold)\b|\bstopped (making|producing|supplying)\b/gi,
      /\b(device|devices|equipment|software|hardware|computers?|analy[sz]ers?|scanners?|instruments?|infrastructure|machines?|tools?|applicators?|catheters?|kits?|liners?) (\w+ ){0,4}(not|no longer|issues?|problems?|fail\w*|malfunction\w*|broke\w*|outdated|unserviceable|upgrad\w*|unsuitable|recalled|defect\w*)\b/gi,
      /\b(issues?|problems?|difficult\w*|challeng\w*) (with|in|of) (\w+ ){0,2}(data collection|devices?|equipment|software|hardware|tools?|technology|organi[sz]ation)\b/gi,
      /\bchallenging data collection\b/gi,
      /\b(loss of|lost) (\w+ ){0,1}data\b/gi,
      /\bnon-?diagnostic\b/gi,
      /\bnot usable\b/gi,
      /\btime(-| )(constraints?|limit\w*|resources?)\b/gi,
      /\bdelay\w*/gi,
      /\b(practical|organi[sz]ational) (\w+ ){0,2}(problems?|issues?|reasons?|difficult\w*)\b/gi,
      /\b(war|armed conflict|geopolitical|political (situation|unrest|instability)|unrest|earthquake|natural disaster|hurricane)\b/gi,
      /\bres+ources?\b/gi,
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
    patterns: [/\bcovid([- ]?19)?\b/gi, /\bsars[- ]?cov[- ]?2\b/gi, /\bcoronavirus\b/gi, /\bpandemi\w*/gi],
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
  if (/\bnon-?\s?$/i.test(text.slice(Math.max(0, start - 5), start))) return true; // "non-safety related"
  let prefix = text.slice(Math.max(0, start - 60), start);
  const lastBreak = Math.max(...[...prefix].map((c, i) => (CLAUSE_BREAK.test(c) ? i : -1)));
  if (lastBreak >= 0) prefix = prefix.slice(lastBreak + 1);
  const words = prefix.trim().split(/[\s,/-]+/).filter(Boolean).slice(-5).join(" ");
  return NEGATOR.test(words);
}

/** "to assess the safety …", "safety objective achieved", "safety and efficacy were not factors": a mention, not a finding. */
function isNeutralMention(text: string, start: number, end: number): boolean {
  const before = text.slice(Math.max(0, start - 40), start);
  const clauseStart = Math.max(...[...before].map((c, i) => (CLAUSE_BREAK.test(c) ? i + 1 : 0)));
  const after = text.slice(end, end + 60);
  if (REVIEW_CONTEXT.test(before.slice(clauseStart)) && REVIEWED_THING.test(after)) return true;
  const clauseEnd = [...after].findIndex((c) => CLAUSE_BREAK.test(c));
  return NEUTRAL_AFTER.test(clauseEnd >= 0 ? after.slice(0, clauseEnd) : after);
}

export function isDsmbStop(text: string): boolean {
  return /\b(DSMB|DMC|IDMC|DSMC|data (and )?safety monitoring (board|committee)|data monitoring committee)\b/i.test(text);
}

// Words that can sit between "enrollment" and the verb that stopped it: "Accrual and treatment with CG1940/CG8711 stopped".
const STOPPED_GAP = "((and|of|to|with|in|into|for|the|new|all|further|additional|study|trial|patients?|subjects?|participants?|treatment|dosing|[\\w/-]*\\d[\\w/-]*),?\\s+){0,5}";
const STOP_VERB = "(suspend\\w*|stop\\w*|halt\\w*|clos(ed|ing|ure)|paus\\w*|terminat\\w*|discontinu\\w*|ceas\\w*|put on hold|on hold)";
const STOPPED_AFTER = new RegExp(`^\\s+${STOPPED_GAP}(was |were |has been |have been |had been |is |are )?(temporarily |permanently |prematurely |early )?${STOP_VERB}\\b`, "i");
// "Slow accrual stopped the trial": here the word is the cause.
const CAUSE_BEFORE = /\b(low|slow|poor|insufficient|inadequate|limited|lack of|lagging|sluggish|reduced|decreased|difficult\w*|failure to|failed|no|not enough)\s+(\w+\s+)?$/i;

/**
 * "Enrollment suspended", "Accrual … stopped": the word names what was stopped, not why.
 * Counting it as a recruitment problem would call a trial halted after an interim look at the
 * data "never answered", the costliest mistake this classifier can make. The fixed phrase
 * "closed to accrual" is left alone: registry curators read it as a recruitment stop.
 */
function namesWhatStopped(text: string, m: ReasonMatch): boolean {
  if (!/^(recrui?t|a?ccru|acrual|enrol)/i.test(m.text)) return false;
  if (CAUSE_BEFORE.test(text.slice(Math.max(0, m.start - 30), m.start))) return false;
  return STOPPED_AFTER.test(text.slice(m.end, m.end + 80));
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
        if ((rule.reason === "safety" || rule.reason === "efficacy") && isNeutralMention(text, start, start + m[0].length)) continue;
        const match: ReasonMatch = { reason: rule.reason, start, end: start + m[0].length, text: m[0] };
        if (rule.reason === "enrollment" && namesWhatStopped(text, match)) continue;
        matches.push(match);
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

  // "Participant safety during the COVID-19 pandemic" is about the pandemic, not the drug: a bare
  // "safety"/"risk" next to COVID is dropped; a named harm (adverse events, toxicity, …) is kept.
  if (kept.some((m) => m.reason === "covid")) {
    for (let i = kept.length - 1; i >= 0; i--) if (kept[i].reason === "safety" && /^(safety|.*risk.*)$/i.test(kept[i].text)) kept.splice(i, 1);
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

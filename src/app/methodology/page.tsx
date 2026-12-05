import type { Metadata } from "next";
import { SiteFooter, SiteHeader } from "@/components/Brand";
import { VerdictChip } from "@/components/VerdictBar";
import { CLASSIFIER_VERSION, REASON_LABEL, REASON_PRECEDENCE, NON_SCIENTIFIC } from "@/lib/classify/stopReasons";
import { VERDICT_META, VERDICT_ORDER } from "@/lib/classify/verdict";
import { LIMITS } from "@/lib/dossier";
import { MAX_TARGET_DRUGS } from "@/lib/sources/opentargets";
import evaluation from "@/lib/classify/stopReasons.eval.json";

export const metadata: Metadata = {
  title: "Methodology",
  description: "How TrialTrace finds trials, decides a drug's role, detects repurposing, and classifies how each trial ended. Every rule, every limitation.",
};

const RULES: [string, string][] = [
  ["Recruiting, not yet recruiting, active, enrolling by invitation", "Ongoing"],
  ["Suspended", "Ongoing, unless the stated reason is safety, which gives Stopped for safety"],
  ["Terminated or withdrawn, reason mentions safety / adverse events / toxicity", "Stopped for safety (withdrawn + outside evidence → Superseded)"],
  ["Terminated, reason mentions futility / lack of efficacy", "Stopped for futility (if it cites other trials, or the trial was withdrawn → Superseded)"],
  ["Terminated, reason mentions early benefit / met endpoint", "Stopped for benefit"],
  ["Terminated or withdrawn, reason cites new outside evidence or changed practice", "Superseded"],
  ["Terminated or withdrawn for recruitment, funding, business, regulatory, logistics or COVID-19", "Never answered"],
  ["Withdrawn with no usable reason", "Never answered"],
  ["Terminated with no usable reason", "Stopped, reason unclear (counted as unknown, not as never answered)"],
  ["Completed, every posted superiority primary analysis p ≥ 0.05", "Null primary result"],
  ["Completed, any posted primary analysis p < 0.05", "Significant difference (direction not interpreted)"],
  ["Completed, only descriptive or non-inferiority results, or a linked publication", "Outcome reported (read it)"],
  ["Completed, no results or linked publication, but a PubMed paper cites its NCT number", "Outcome reported (read it)"],
  ["Completed, no results, no linked or citing publication", "Silent"],
  ["Status unknown (not verified for 2+ years)", "Lapsed (or Outcome reported if a paper is linked or found)"],
];

export default function Methodology() {
  return (
    <>
      <SiteHeader />
      <main className="mx-auto w-full max-w-3xl flex-1 px-4 py-14 sm:px-6">
        <p className="mb-2 text-xs font-medium uppercase tracking-[0.14em] text-muted">Methodology · classifier {CLASSIFIER_VERSION}</p>
        <h1 className="font-serif text-5xl leading-tight tracking-tight">How TrialTrace reads the evidence</h1>
        <p className="mt-5 text-lg leading-relaxed text-ink-2">
          TrialTrace turns public registry records into an auditable answer to one question:{" "}
          <em>has this drug–disease hypothesis already been tested, and what happened?</em> It uses deterministic rules, not a language model, so every label can be traced
          back to the exact words or numbers that produced it, and the same input always gives the same output.
        </p>

        <Section n="1" title="Finding trials">
          <p>
            Trials come live from the <A href="https://clinicaltrials.gov/data-api/api">ClinicalTrials.gov API v2</A>. The search covers interventional studies only, using the
            registry&rsquo;s own synonym expansion for drug and condition terms (so a brand name like “Glucophage” also finds metformin trials). Up to {LIMITS.drug.toLocaleString("en-US")}{" "}
            trials are analysed per drug, target or disease search and {LIMITS.pair.toLocaleString("en-US")} per drug × disease or target × disease search. If more exist, the dossier
            says so. Every dossier records the registry&rsquo;s data timestamp.
          </p>
          <p>
            <b>Searching by target.</b> A target search (a gene or protein, such as PCSK9) starts from the drugs Open Targets lists as acting on it, its “drugs and clinical
            candidates”. Salts count as their parent drug, and up to {MAX_TARGET_DRUGS} drugs are kept, furthest-developed first. The registry is searched for any of their names, and each
            trial is then judged for every one of those drugs it names, exactly as in a drug search. A target alone is laid out like a drug search, by condition; a target with a disease
            is laid out like a disease search, by drug. A drug search for a name Open Targets knows only as a target (“EGFR”) is run as a target search, and says so. Two cautions: a drug that acts on several targets is listed under each of them (brigatinib, an ALK inhibitor, also appears
            under EGFR), so some of its trials are about another target; and a trial that names a drug only by a development code Open Targets doesn&rsquo;t list is missed.
          </p>
        </Section>

        <Section n="2" title="Is the drug actually being tested?">
          <p>
            A registry search for “metformin” returns thousands of trials, and in many of them metformin is just background therapy or only mentioned in the eligibility criteria. TrialTrace
            looks at every trial&rsquo;s interventions and arm assignments and gives the drug one role:
          </p>
          <ul>
            <li>
              <b>Tested drug</b>: in the experimental arm(s), single-arm, or a dose-comparison of the drug itself.
            </li>
            <li>
              <b>Background therapy</b>: given in <em>every</em> arm alongside another tested drug, so the trial cannot tell you anything about it.
            </li>
            <li>
              <b>Active comparator</b>: only in active-comparator arms.
            </li>
            <li>
              <b>Not an intervention</b>: returned by search, but no listed intervention names the drug.
            </li>
          </ul>
          <p>
            Only tested-drug trials are counted by default. You can include the others with one click. Drug names are matched against every ChEMBL synonym, trade name and salt form as whole words,
            tolerating one typo in long names (registries contain “Hydroxycloroquine”).
          </p>
        </Section>

        <Section n="3" title="Is it repurposing?">
          <p>
            Each drug is resolved through the <A href="https://platform.opentargets.org/">Open Targets Platform</A>, which serves ChEMBL&rsquo;s drug records, to its parent molecule,
            its salts, and any approved forms recorded separately. Its <b>approved indications</b> are the diseases it has reached approval for, on any of these forms (from drug labels,
            or phase 4 trials, the same convention as ChEMBL&rsquo;s “max phase 4”). Diseases are matched to the trials&rsquo; MeSH conditions by MeSH cross-reference, or failing
            that by exact name or synonym; nothing is matched loosely. If Open Targets is unavailable, ChEMBL&rsquo;s own API is used instead. On twelve commonly searched drugs,
            this finds about 90% of the approved indications ChEMBL lists. A missed one shows as off-label: simvastatin trials coded only as “Dyslipidemias” are an example. The
            trial&rsquo;s condition is then compared through the MeSH hierarchy:
          </p>
          <ul>
            <li>
              <b>Approved indication</b>: the condition is an approved indication.
            </li>
            <li>
              <b>Subtype of approved</b>: the condition sits below an approved indication in MeSH (e.g. type 1 diabetes under “Diabetes Mellitus”). Often still off-label in practice, so
              shown separately and never silently counted as approved.
            </li>
            <li>
              <b>Off-label</b>: unrelated to any approved indication. These are the repurposing attempts.
            </li>
          </ul>
          <p>
            The comparison uses the lineage of the <em>specific</em> condition (the one searched for, or the trial&rsquo;s first-listed condition), so a trial of ALS with frontotemporal
            dementia doesn&rsquo;t make a dementia drug “approved for ALS”.
          </p>
          <p>
            In a target search each drug is compared against its own approvals. A trial counts as off-label when the approved drugs it tests are not approved for its condition. Trials
            that test only unapproved drugs are development, not repurposing, and get no approval label.
          </p>
        </Section>

        <Section n="4" title="Why did it stop?">
          <p>
            The free-text <em>why stopped</em> field is classified with published regular-expression rules into {REASON_PRECEDENCE.length} categories. The classifier is multi-label,
            negation-aware (“<em>not related to safety</em>” is not a safety stop) and returns the exact matched spans, which the app highlights in the original text.
          </p>
          <div className="not-prose my-5 flex flex-wrap gap-1.5">
            {REASON_PRECEDENCE.map((r, i) => (
              <span key={r} className="rounded-full border border-line bg-card px-2.5 py-1 text-xs">
                <span className="mr-1 font-mono text-muted">{i + 1}</span>
                {REASON_LABEL[r]}
                {NON_SCIENTIFIC.includes(r) && <span className="ml-1 text-muted">· non-scientific</span>}
              </span>
            ))}
          </div>
          <p>
            When several reasons are present, the most scientifically informative one (in the order above) drives the outcome. The rules are unit-tested against a gold set of real
            registry texts (<code>src/lib/classify/stopReasons.test.ts</code>) and measured against {fmtInt(evaluation.split.dev + evaluation.split.test)} texts
            labelled by experts; see section 6.
          </p>
        </Section>

        <Section n="5" title="From record to outcome">
          <div className="not-prose my-5 overflow-hidden rounded-2xl border border-line">
            <table className="w-full text-left text-sm">
              <thead className="bg-paper-2 text-xs text-muted">
                <tr>
                  <th className="px-4 py-2.5 font-medium">Registry record</th>
                  <th className="px-4 py-2.5 font-medium">Outcome</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line bg-card">
                {RULES.map(([a, b]) => (
                  <tr key={a}>
                    <td className="px-4 py-2.5 align-top text-ink-2">{a}</td>
                    <td className="px-4 py-2.5 align-top">{b}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="not-prose flex flex-wrap gap-2">
            {VERDICT_ORDER.map((v) => (
              <span key={v} title={VERDICT_META[v].description}>
                <VerdictChip verdict={v} />
              </span>
            ))}
          </div>
          <p>
            <b>About p-values.</b> “Significant difference” means a posted primary analysis had p &lt; 0.05. It doesn&rsquo;t mean the drug helped: the effect may favour the comparator, the
            comparison may be dose against dose, and multiple comparisons are not adjusted. Non-inferiority and equivalence analyses are not interpreted. A null result from a trial that
            stopped early is reported as underpowered, not as a failure.
          </p>
          <p>
            <b>About papers found in PubMed.</b> For completed or lapsed trials with no posted results and no linked paper, TrialTrace searches PubMed for papers whose databank list,
            title or abstract carries the trial&rsquo;s NCT number. Reviews, meta-analyses, commentary and protocols are skipped, because they cite a trial without reporting it. A
            found paper is marked “Found in PubMed”. It may report a secondary analysis rather than the primary result, so read it.
          </p>
        </Section>

        <Accuracy />

        <Section n="7" title="What this cannot see">
          <ul>
            <li>Trials registered only outside ClinicalTrials.gov (EU CTR/CTIS, ChiCTR, CTRI, ISRCTN, …). Links to search them are in every dossier.</li>
            <li>Unregistered studies, case reports and series, preprints and conference abstracts.</li>
            <li>Results that exist only in a paper which never cites the NCT number.</li>
            <li>Preclinical and animal studies, where many repurposing hypotheses fail first.</li>
            <li>Reasons sponsors don&rsquo;t state. “Business decision” sometimes hides weak efficacy.</li>
          </ul>
          <p>
            So a missing result doesn&rsquo;t mean the idea was never tried. A trial labelled “Never answered” means the registry gives no scientific reason for stopping; it doesn&rsquo;t prove the
            hypothesis is still viable.
          </p>
        </Section>

        <Section n="8" title="Sources and licences">
          <ul>
            <li>
              <A href="https://clinicaltrials.gov/about-site/terms-conditions">ClinicalTrials.gov</A>, U.S. National Library of Medicine. Public domain. Linked publications are the registry&rsquo;s
              RESULT and NLM auto-linked (DERIVED) references.
            </li>
            <li>
              <A href="https://platform.opentargets.org/">Open Targets Platform</A>. Its own data is CC0; the drug records it serves come from ChEMBL and other sources and keep their
              licences. Used live for drug identity, approvals, and the drugs acting on a target.
            </li>
            <li>
              <A href="https://www.ebi.ac.uk/chembl/">ChEMBL</A>, EMBL-EBI. CC BY-SA 3.0. The origin of the drug records, and queried directly when Open Targets is unavailable. Used
              live with attribution; no derived database is redistributed.
            </li>
            <li>
              <A href="https://pubmed.ncbi.nlm.nih.gov/">PubMed</A>, via NCBI E-utilities, U.S. National Library of Medicine. Used live to find papers that cite a trial&rsquo;s NCT
              number; only titles, authors and PMIDs are shown, with links back to PubMed.
            </li>
            <li>
              <A href="https://www.nlm.nih.gov/mesh/">MeSH</A>, U.S. National Library of Medicine. Used for condition codes, hierarchy and therapeutic areas.
            </li>
            <li>
              <A href={evaluation.dataset.url}>Open Targets clinical trial stop reasons</A>, {evaluation.dataset.licence}. Used only to measure the classifier; not redistributed.
            </li>
          </ul>
          <p>
            TrialTrace is open source under the MIT licence. It is a research tool, not medical advice, and must not be used for clinical decisions.
          </p>
        </Section>
      </main>
      <SiteFooter />
    </>
  );
}

const FAMILY_NAME = { against: "Evidence against", signal: "Signal", unanswered: "Never answered", unclear: "No clear reason" } as const;
const FAMILIES = ["against", "signal", "unanswered", "unclear"] as const;

const pct = (x: number) => `${(x * 100).toFixed(1)}%`;
const fmtInt = (n: number) => n.toLocaleString("en-US");

/** Section 6: generated from src/lib/classify/stopReasons.eval.json, written by `EVAL_WRITE=1 npm run eval`. */
function Accuracy() {
  const { families: f, categories } = evaluation.test;
  const runs = [...evaluation.history, { classifierVersion: evaluation.classifierVersion, accuracy: f.accuracy, falseReassurance: f.falseReassurance, falseAlarm: f.falseAlarm }];
  const stats = [
    { value: pct(f.accuracy), label: "put in the right outcome family", sub: `${fmtInt(f.decidable)} held-out texts with a clear expert label` },
    { value: pct(f.falseReassurance.rate), label: "of failed trials called “never answered”", sub: `${f.falseReassurance.count} of ${f.falseReassurance.of}. The costly error: it reopens a failed idea.` },
    { value: pct(f.falseAlarm.rate), label: "of non-scientific stops called “evidence against”", sub: `${f.falseAlarm.count} of ${fmtInt(f.falseAlarm.of)}. It closes an idea that is still open.` },
  ];
  return (
    <Section n="6" title="How accurate is it?">
      <p>
        We measured the stop-reason rules against the{" "}
        <A href={evaluation.dataset.url}>Open Targets clinical trial stop reasons dataset</A>: {fmtInt(evaluation.split.dev + evaluation.split.test)} registry “why stopped” texts,
        each labelled by experts ({evaluation.dataset.citation}). The texts were split in half by a fixed hash. The rules were tuned by reading mistakes in one half only. The numbers
        below come from the other {fmtInt(evaluation.split.test)} texts, which were never inspected one by one.
      </p>
      <div className="not-prose my-6 grid gap-3 sm:grid-cols-3">
        {stats.map((x) => (
          <div key={x.label} className="rounded-2xl border border-line bg-card p-4">
            <div className="tabular font-serif text-4xl leading-none text-ink">{x.value}</div>
            <div className="mt-2 text-sm font-medium text-ink">{x.label}</div>
            <div className="mt-1 text-xs leading-relaxed text-muted">{x.sub}</div>
          </div>
        ))}
      </div>
      <p>
        The two taxonomies differ, so results are compared on the decision a reader sees. The experts&rsquo; safety and lack-of-efficacy labels count as <b>evidence against</b>;
        success and endpoint-met as <b>signal</b>; recruitment, business, logistics, staff, regulatory and COVID-19 as <b>never answered</b>. Texts the experts labelled only as study
        design, another study, or no context have no clear family and are left out of the accuracy figure, but they are shown below.
      </p>
      <div className="not-prose my-5 overflow-x-auto rounded-2xl border border-line">
        <table className="w-full min-w-[520px] text-left text-sm">
          <caption className="sr-only">Experts&rsquo; outcome family (rows) against TrialTrace&rsquo;s (columns), held-out texts</caption>
          <thead className="bg-paper-2 text-xs text-muted">
            <tr>
              <th className="px-4 py-2.5 font-medium">Experts said ↓ · TrialTrace said →</th>
              {FAMILIES.map((p) => (
                <th key={p} className="px-3 py-2.5 text-right font-medium">
                  {FAMILY_NAME[p]}
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-line bg-card">
            {FAMILIES.map((g) => (
              <tr key={g}>
                <th scope="row" className="px-4 py-2.5 text-left font-normal text-ink-2">
                  {FAMILY_NAME[g]}
                </th>
                {FAMILIES.map((p) => (
                  <td key={p} className={`tabular px-3 py-2.5 text-right ${g === p ? "font-semibold text-ink" : "text-ink-2"}`}>
                    {fmtInt(f.confusion[g][p])}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="not-prose my-5 overflow-x-auto rounded-2xl border border-line">
        <table className="w-full min-w-[520px] text-left text-sm">
          <caption className="sr-only">Precision and recall by stop reason, held-out texts</caption>
          <thead className="bg-paper-2 text-xs text-muted">
            <tr>
              <th className="px-4 py-2.5 font-medium">Stop reason</th>
              <th className="px-3 py-2.5 text-right font-medium">Expert-labelled</th>
              <th className="px-3 py-2.5 text-right font-medium" title="When TrialTrace gives this reason, how often the experts agree">
                Precision
              </th>
              <th className="px-3 py-2.5 text-right font-medium" title="Of the texts the experts gave this reason, how many TrialTrace finds">
                Recall
              </th>
            </tr>
          </thead>
          <tbody className="divide-y divide-line bg-card">
            {categories.map((c) => (
              <tr key={c.id}>
                <td className="px-4 py-2.5 text-ink-2">{c.label}</td>
                <td className="tabular px-3 py-2.5 text-right text-ink-2">{fmtInt(c.support)}</td>
                <td className="tabular px-3 py-2.5 text-right">{pct(c.precision)}</td>
                <td className="tabular px-3 py-2.5 text-right">{pct(c.recall)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p>
        <b>What this means.</b> Non-scientific stops are recognised well. Failures are harder: many are described in words the rules miss, and many say only “stopped after an interim
        analysis” or “on the data monitoring committee&rsquo;s recommendation”. The experts counted those as negative. TrialTrace does not infer a reason that isn&rsquo;t written down,
        so it shows them as <em>Stopped, reason unclear</em>, grouped with the unknowns rather than with “never answered”. Early benefit is rarely stated in words; posted p-values are a
        better guide. {pct(f.falseReassurance.rate)} of failed trials are still labelled “never answered”. In the tuning half these were texts that phrase the scientific
        reason in words the rules miss, while an operational word (“enrollment”, “feasibility”) is caught. That is why every label shows the original text with the matched
        words highlighted.
      </p>
      <div className="not-prose my-5 overflow-x-auto rounded-2xl border border-line">
        <table className="w-full min-w-[520px] text-left text-sm">
          <caption className="sr-only">Every classifier version scored on the held-out texts</caption>
          <thead className="bg-paper-2 text-xs text-muted">
            <tr>
              <th className="px-4 py-2.5 font-medium">Version</th>
              <th className="px-3 py-2.5 text-right font-medium">Right family</th>
              <th className="px-3 py-2.5 text-right font-medium">Failed → “never answered”</th>
              <th className="px-3 py-2.5 text-right font-medium">Non-scientific → “evidence against”</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-line bg-card">
            {runs.map((r) => (
              <tr key={r.classifierVersion} className={r.classifierVersion === evaluation.classifierVersion ? "font-semibold text-ink" : "text-ink-2"}>
                <td className="px-4 py-2.5">
                  <code>{r.classifierVersion.replace("stop-reasons/", "")}</code>
                </td>
                <td className="tabular px-3 py-2.5 text-right">{pct(r.accuracy)}</td>
                <td className="tabular px-3 py-2.5 text-right">{pct(r.falseReassurance.rate)}</td>
                <td className="tabular px-3 py-2.5 text-right">{pct(r.falseAlarm.rate)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p>
        <b>How often the held-out half was used.</b> Every version scored on the held-out texts is listed above: {runs.length} so far.
        Nobody read them one by one, but each score says a little about them, and a rule change made after seeing a score is slightly fitted to it. Version 2.0.0 cut most errors
        but raised false “never answered” labels; 2.1.0 is a targeted fix for that, developed and checked on the tuning half before this half was scored once more. A fresh set of
        recently labelled texts would give a fully clean test.
      </p>
      <p>
        On the half used for tuning, the rules score {pct(evaluation.dev.accuracy)}. The gap to the held-out {pct(f.accuracy)} shows how much they fit the examples they were written
        from; the held-out figure is the honest one. Classifier <code>{evaluation.classifierVersion}</code>, dataset revision <code>{evaluation.dataset.revision.slice(0, 7)}</code>.
        Reproduce with <code>npm run eval</code>.
      </p>
    </Section>
  );
}

function Section({ n, title, children }: { n: string; title: string; children: React.ReactNode }) {
  return (
    <section className="mt-14">
      <h2 className="flex items-baseline gap-3 font-serif text-3xl tracking-tight">
        <span className="font-mono text-sm text-muted">{n}</span>
        {title}
      </h2>
      <div className="mt-4 space-y-4 leading-relaxed text-ink-2 [&_b]:font-semibold [&_b]:text-ink [&_code]:rounded [&_code]:bg-paper-2 [&_code]:px-1 [&_code]:font-mono [&_code]:text-[0.85em] [&_li]:pl-1 [&_ul]:list-disc [&_ul]:space-y-1.5 [&_ul]:pl-5">
        {children}
      </div>
    </section>
  );
}

function A({ href, children }: { href: string; children: React.ReactNode }) {
  return (
    <a href={href} target="_blank" rel="noreferrer" className="text-ink underline decoration-line-2 underline-offset-2 hover:decoration-ink">
      {children}
    </a>
  );
}

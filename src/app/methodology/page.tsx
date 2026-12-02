import type { Metadata } from "next";
import { SiteFooter, SiteHeader } from "@/components/Brand";
import { VerdictChip } from "@/components/VerdictBar";
import { CLASSIFIER_VERSION, REASON_LABEL, REASON_PRECEDENCE, NON_SCIENTIFIC } from "@/lib/classify/stopReasons";
import { VERDICT_META, VERDICT_ORDER } from "@/lib/classify/verdict";
import { LIMITS } from "@/lib/dossier";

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
  ["Terminated with no usable reason", "Stopped, reason unclear"],
  ["Completed, every posted superiority primary analysis p ≥ 0.05", "Null primary result"],
  ["Completed, any posted primary analysis p < 0.05", "Significant difference (direction not interpreted)"],
  ["Completed, only descriptive or non-inferiority results, or a linked publication", "Outcome reported (read it)"],
  ["Completed, no results, no linked publication", "Silent"],
  ["Status unknown (not verified for 2+ years)", "Lapsed (or Outcome reported if publications are linked)"],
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
            trials are analysed per drug or disease search and {LIMITS.pair.toLocaleString("en-US")} per drug × disease search. If more exist, the dossier says so. Every dossier records the
            registry&rsquo;s data timestamp.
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
            Only tested-drug trials are counted by default. You can include the others with one click. Drug names are matched against every ChEMBL synonym and salt form as whole words,
            tolerating one typo in long names (registries contain “Hydroxycloroquine”).
          </p>
        </Section>

        <Section n="3" title="Is it repurposing?">
          <p>
            Each drug is resolved in <A href="https://www.ebi.ac.uk/chembl/">ChEMBL</A> to its parent molecule, its salts, and any approved forms ChEMBL keeps as separate records. Its{" "}
            <b>approved indications</b> are the ChEMBL drug–indication records with max phase 4. The trial&rsquo;s condition is then compared through the MeSH hierarchy:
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
            registry texts; see <code>src/lib/classify/stopReasons.test.ts</code>.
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
        </Section>

        <Section n="6" title="What this cannot see">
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

        <Section n="7" title="Sources and licences">
          <ul>
            <li>
              <A href="https://clinicaltrials.gov/about-site/terms-conditions">ClinicalTrials.gov</A>, U.S. National Library of Medicine. Public domain. Linked publications are the registry&rsquo;s
              RESULT and NLM auto-linked (DERIVED) references.
            </li>
            <li>
              <A href="https://www.ebi.ac.uk/chembl/">ChEMBL</A>, EMBL-EBI. CC BY-SA 3.0. Used live for identity and approvals, with attribution. No derived database is redistributed.
            </li>
            <li>
              <A href="https://www.nlm.nih.gov/mesh/">MeSH</A>, U.S. National Library of Medicine. Used for condition codes, hierarchy and therapeutic areas.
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

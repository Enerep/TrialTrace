import Link from "next/link";
import { ArrowUpRight, FileSearch, Quote, Receipt, Sparkles } from "lucide-react";
import { SiteFooter, SiteHeader } from "@/components/Brand";
import { SearchSentence } from "@/components/SearchSentence";
import { StopReasonText, ReasonChips } from "@/components/StopReasonText";
import { VerdictChip } from "@/components/VerdictBar";
import { classifyStopReason } from "@/lib/classify/stopReasons";
import { FAMILY_META, VERDICT_META } from "@/lib/classify/verdict";
import { FAMILY_COLOR } from "@/components/tokens";
import type { VerdictFamily } from "@/lib/types";

const EXAMPLES: { drug?: string; target?: string; condition?: string; hint: string }[] = [
  { drug: "Hydroxychloroquine", condition: "COVID-19", hint: "a famous rush of trials" },
  { drug: "Metformin", hint: "every indication it was tried in" },
  { condition: "Amyotrophic Lateral Sclerosis", hint: "every drug tried for ALS" },
  { drug: "Simvastatin", condition: "Multiple Sclerosis", hint: "statins beyond cholesterol" },
  { drug: "Lithium", condition: "Amyotrophic Lateral Sclerosis", hint: "a classic repurposing story" },
  { drug: "Ivermectin", condition: "COVID-19", hint: "how did these end?" },
  { target: "GLP1R", condition: "Alzheimer Disease", hint: "every GLP-1 drug, beyond diabetes" },
];

const href = (e: { drug?: string; target?: string; condition?: string }) => `/search?${new URLSearchParams(Object.entries(e).filter(([k, v]) => k !== "hint" && v) as [string, string][])}`;

// Real "why stopped" texts from ClinicalTrials.gov, classified live by the same code the app uses.
const DEMO_REASONS = [
  { nct: "NCT04341727", text: "DSMB recommended study suspension slow accrual" },
  { nct: "—", text: "Due to non-recruitment, the study is being halted. There are no major safety or tolerability concerns in the study conducted so far." },
  { nct: "—", text: "Interim analyses demonstrated futility. Thus, recruitment curtailed 10/08." },
];

export default function Home() {
  return (
    <>
      <SiteHeader />
      <main className="flex-1">
        {/* Hero */}
        <section className="grain relative border-b border-line">
          <div className="mx-auto max-w-5xl px-4 pb-20 pt-16 text-center sm:px-6 sm:pt-24">
            <p className="rise mx-auto mb-8 inline-flex items-center gap-2 rounded-full border border-line bg-card/70 px-3 py-1 text-xs font-medium text-ink-2">
              <span className="size-1.5 rounded-full" style={{ background: "var(--v-not-tested)" }} />
              Open-source evidence search for drug repurposing
            </p>
            <div className="rise relative z-20" style={{ animationDelay: "60ms" }}>
              <SearchSentence />
            </div>
            <div className="rise mx-auto mt-12 max-w-3xl" style={{ animationDelay: "120ms" }}>
              <p className="mb-3 text-xs font-medium uppercase tracking-[0.14em] text-muted">Try</p>
              <div className="flex flex-wrap justify-center gap-2">
                {EXAMPLES.map((e) => (
                  <Link
                    key={href(e)}
                    href={href(e)}
                    className="group inline-flex items-center gap-2 rounded-full border border-line bg-card px-3.5 py-1.5 text-sm transition hover:-translate-y-0.5 hover:border-line-2 hover:shadow-md"
                  >
                    <span className="font-medium">{[e.drug ?? (e.target && `${e.target} (target)`), e.condition].filter(Boolean).join(" × ")}</span>
                    <span className="hidden text-muted sm:inline">{e.hint}</span>
                    <ArrowUpRight size={14} className="text-muted transition group-hover:text-ink" />
                  </Link>
                ))}
              </div>
            </div>
          </div>
        </section>

        {/* The problem */}
        <section className="mx-auto grid max-w-6xl gap-10 px-4 py-20 sm:px-6 lg:grid-cols-[1fr_1.2fr]">
          <div>
            <h2 className="font-serif text-4xl leading-tight tracking-tight sm:text-5xl">
              Failure is evidence.
              <br />
              <span className="italic text-muted">It&rsquo;s just scattered.</span>
            </h2>
            <p className="mt-5 max-w-md text-lg leading-relaxed text-ink-2">
              Before spending a grant on a repurposing hypothesis, you need to know if someone already tried it, how far they got, and{" "}
              <em>why it stopped</em>. That answer is buried in free-text registry fields, unposted results and papers that never mention the trial ID.
            </p>
            <p className="mt-4 max-w-md text-lg leading-relaxed text-ink-2">
              TrialTrace reads every registered attempt and separates <strong className="font-semibold text-ink">evidence the drug failed</strong> from trials that{" "}
              <strong className="font-semibold" style={{ color: "var(--v-not-tested)" }}>
                never answered the question
              </strong>
              . Those abandoned hypotheses may still be worth testing.
            </p>
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            {(Object.keys(FAMILY_META) as VerdictFamily[]).map((f) => (
              <div key={f} className="rounded-2xl border border-line bg-card p-5">
                <div className="flex items-center gap-2">
                  <span className="size-2.5 rounded-full" style={{ background: FAMILY_COLOR[f] }} />
                  <span className="font-medium">{FAMILY_META[f].label}</span>
                </div>
                <p className="mt-2 text-sm leading-relaxed text-muted">{FAMILY_META[f].description}</p>
              </div>
            ))}
          </div>
        </section>

        {/* Show, don't tell */}
        <section className="border-y border-line bg-card/60">
          <div className="mx-auto max-w-6xl px-4 py-20 sm:px-6">
            <div className="mb-10 max-w-2xl">
              <p className="mb-2 text-xs font-medium uppercase tracking-[0.14em] text-muted">Transparent by construction</p>
              <h2 className="font-serif text-4xl tracking-tight">See exactly why each trial was labelled.</h2>
              <p className="mt-3 text-ink-2">
                Labels come from deterministic, published rules, not a language model. The words that triggered each label are highlighted in the registry&rsquo;s own text.
              </p>
            </div>
            <div className="grid gap-4 lg:grid-cols-3">
              {DEMO_REASONS.map((d, i) => {
                const r = classifyStopReason(d.text)!;
                return (
                  <figure key={i} className="flex flex-col justify-between gap-5 rounded-2xl border border-line bg-paper p-6">
                    <div>
                      <Quote size={18} className="mb-3 text-muted" />
                      <StopReasonText stop={r} />
                    </div>
                    <figcaption className="space-y-2">
                      <ReasonChips stop={r} />
                      {r.matches.some((m) => m.reason === "safety") || !d.text.toLowerCase().includes("safety") ? null : (
                        <p className="text-xs text-muted">“safety” appears but is negated, so it&rsquo;s not counted.</p>
                      )}
                    </figcaption>
                  </figure>
                );
              })}
            </div>
          </div>
        </section>

        {/* What you get */}
        <section className="mx-auto max-w-6xl px-4 py-20 sm:px-6">
          <div className="grid gap-4 md:grid-cols-3">
            {[
              {
                icon: FileSearch,
                title: "Every attempt, not just the famous ones",
                body: "Searches the full ClinicalTrials.gov registry with synonym expansion, then checks each trial really tests the drug, not just lists it as background therapy.",
              },
              {
                icon: Sparkles,
                title: "Repurposing-aware",
                body: "Each trial is compared with the drug's approved indications (Open Targets and ChEMBL), so on-label work is separated from genuine repurposing attempts.",
              },
              {
                icon: Receipt,
                title: "A coverage receipt",
                body: "Every dossier states what was searched, the registry snapshot date, and the known blind spots. A missing result doesn't mean the idea was never tried.",
              },
            ].map(({ icon: Icon, title, body }) => (
              <div key={title} className="rounded-2xl border border-line bg-card p-6">
                <Icon size={20} className="text-accent" />
                <h3 className="mt-4 text-lg font-medium tracking-tight">{title}</h3>
                <p className="mt-2 text-sm leading-relaxed text-muted">{body}</p>
              </div>
            ))}
          </div>
          <div className="mt-10 flex flex-wrap items-center gap-2 text-sm text-muted">
            Outcome labels:
            {(["efficacy_stop", "safety_stop", "null_result", "not_tested", "significant", "published", "silent"] as const).map((v) => (
              <VerdictChip key={v} verdict={v} />
            ))}
            <Link href="/methodology" className="ml-1 underline decoration-line-2 underline-offset-4 hover:text-ink">
              How each is assigned →
            </Link>
          </div>
          <p className="mt-8 max-w-3xl text-xs leading-relaxed text-muted">
            TrialTrace is a research tool. It summarises public registry records and can be wrong or incomplete; it is not medical advice and must not be used for clinical
            decisions. {VERDICT_META.significant.label} means p &lt; 0.05 on a posted analysis. It does not mean the drug works.
          </p>
        </section>
      </main>
      <SiteFooter />
    </>
  );
}

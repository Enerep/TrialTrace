"use client";

import { useSearchParams } from "next/navigation";
import { useEffect, useState } from "react";
import Link from "next/link";
import { AlertTriangle, ArrowRight, Check, Loader2, RotateCcw } from "lucide-react";
import { SiteHeader, LogoMark } from "../Brand";
import { SearchSentence } from "../SearchSentence";
import { useDossier, type Step } from "./useDossier";
import { DossierView } from "./DossierView";

const STEP_LABEL: Record<string, string> = {
  identity: "Resolving drug or target",
  registry: "Searching ClinicalTrials.gov",
  classify: "Classifying how each trial ended",
  approvals: "Checking approval status",
  assemble: "Assembling the dossier",
};

/** What the URL asks for. A target takes the drug's place. */
export interface Query {
  drug: string | null;
  target: string | null;
  condition: string | null;
}

const describe = (q: Query) => [q.target ? `${q.target} (target)` : q.drug, q.condition].filter(Boolean).join(" × ");

export function ResultsPage() {
  const sp = useSearchParams();
  const target = sp.get("target")?.trim() || null;
  const query: Query = { drug: target ? null : sp.get("drug")?.trim() || null, target, condition: sp.get("condition")?.trim() || null };
  const key = `${query.drug ?? ""}|${query.target ?? ""}|${query.condition ?? ""}`;
  const subject = describe(query);

  useEffect(() => {
    document.title = subject ? `${subject} · TrialTrace` : "Search · TrialTrace";
  }, [subject]);

  return (
    <>
      <SiteHeader>
        <SearchSentence key={key} size="compact" initialDrug={query.drug ?? ""} initialTarget={query.target ?? ""} initialCondition={query.condition ?? ""} />
      </SiteHeader>
      <main className="flex-1">
        {subject ? (
          <Loader key={key} query={query} />
        ) : (
          <div className="mx-auto max-w-xl px-6 py-24 text-center text-muted">Enter a drug or target, a disease, or both above.</div>
        )}
      </main>
    </>
  );
}

function Loader({ query }: { query: Query }) {
  const [attempt, setAttempt] = useState(0);
  return <Run key={attempt} query={query} retry={() => setAttempt((a) => a + 1)} />;
}

function Run({ query, retry }: { query: Query; retry: () => void }) {
  const state = useDossier(query);

  if (state.status === "done") return <DossierView dossier={state.dossier} />;

  if (state.status === "error") {
    const searchFor = (symbol: string) => `/search?${new URLSearchParams({ target: symbol, ...(query.condition ? { condition: query.condition } : {}) })}`;
    return (
      <div className="mx-auto max-w-xl px-6 py-24">
        <div className="rounded-2xl border border-line bg-card p-8">
          <AlertTriangle className="mb-3" style={{ color: state.retryable ? "var(--v-safety)" : "var(--v-null)" }} />
          <h1 className="font-serif text-3xl">{state.retryable ? "The trail went cold." : "Nothing to trace yet."}</h1>
          <p className="mt-2 text-ink-2">{state.message}</p>
          {state.candidates.length > 0 && (
            <ul className="mt-5 space-y-1.5">
              {state.candidates.map((c) => (
                <li key={c.symbol}>
                  <Link href={searchFor(c.symbol)} className="group flex items-baseline gap-2 rounded-lg border border-line px-3 py-2 hover:border-line-2 hover:bg-paper-2">
                    <span className="font-medium">{c.symbol}</span>
                    <span className="min-w-0 truncate text-sm text-muted">{c.name}</span>
                    <ArrowRight size={14} className="ml-auto shrink-0 self-center text-muted group-hover:text-ink" />
                  </Link>
                </li>
              ))}
            </ul>
          )}
          {state.retryable ? (
            <>
              <p className="mt-2 text-sm text-muted">Upstream public APIs are sometimes slow or rate-limited. Retrying usually works.</p>
              <button
                onClick={retry}
                className="mt-6 inline-flex items-center gap-2 rounded-full bg-ink px-4 py-2 text-sm font-medium text-paper hover:opacity-90"
              >
                <RotateCcw size={15} /> Try again
              </button>
            </>
          ) : (
            state.candidates.length === 0 && <p className="mt-2 text-sm text-muted">Change the search above.</p>
          )}
        </div>
      </div>
    );
  }

  return <Loading subject={describe(query)} steps={state.steps} />;
}

function Loading({ subject, steps }: { subject: string; steps: Step[] }) {
  return (
    <div className="mx-auto max-w-7xl px-4 py-12 sm:px-6" aria-live="polite" aria-busy="true">
      <div className="grid gap-10 lg:grid-cols-[1fr_340px]">
        <div>
          <div className="flex items-center gap-3 text-muted">
            <LogoMark size={28} animated />
            <span className="text-sm">Tracing {subject}…</span>
          </div>
          <ol className="mt-8 space-y-3">
            {steps.map((s, i) => {
              const done = i < steps.length - 1;
              return (
                // A step can come round again (a drug search that turns into a target search), so key by position.
                <li key={i} className="rise flex items-start gap-3">
                  <span className="mt-0.5 grid size-5 place-items-center rounded-full border border-line bg-card">
                    {done ? <Check size={12} className="text-ink" /> : <Loader2 size={12} className="animate-spin text-accent" />}
                  </span>
                  <div>
                    <div className={done ? "text-ink-2" : "font-medium text-ink"}>{STEP_LABEL[s.step] ?? s.step}</div>
                    {s.detail && <div className="tabular text-sm text-muted">{s.detail}</div>}
                  </div>
                </li>
              );
            })}
          </ol>
          <div className="mt-12 space-y-4">
            <div className="skeleton h-10 w-4/5" />
            <div className="skeleton h-4 w-3/5" />
            <div className="skeleton h-4 w-2/3" />
            <div className="skeleton mt-6 h-3 w-full" />
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
              {[0, 1, 2, 3].map((i) => (
                <div key={i} className="skeleton h-20" />
              ))}
            </div>
          </div>
        </div>
        <div className="hidden space-y-4 lg:block">
          <div className="skeleton h-48" />
          <div className="skeleton h-64" />
        </div>
      </div>
    </div>
  );
}

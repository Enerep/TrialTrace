"use client";

import { useSearchParams } from "next/navigation";
import { useEffect, useState } from "react";
import { AlertTriangle, Check, Loader2, RotateCcw } from "lucide-react";
import { SiteHeader, LogoMark } from "../Brand";
import { SearchSentence } from "../SearchSentence";
import { useDossier, type Step } from "./useDossier";
import { DossierView } from "./DossierView";

const STEP_LABEL: Record<string, string> = {
  identity: "Resolving drug identity",
  registry: "Searching ClinicalTrials.gov",
  classify: "Classifying how each trial ended",
  approvals: "Checking approval status",
  assemble: "Assembling the dossier",
};

export function ResultsPage() {
  const sp = useSearchParams();
  const drug = sp.get("drug")?.trim() || null;
  const condition = sp.get("condition")?.trim() || null;
  const key = `${drug ?? ""}|${condition ?? ""}`;

  useEffect(() => {
    const subject = [drug, condition].filter(Boolean).join(" × ");
    document.title = subject ? `${subject} · TrialTrace` : "Search · TrialTrace";
  }, [drug, condition]);

  return (
    <>
      <SiteHeader>
        <SearchSentence key={key} size="compact" initialDrug={drug ?? ""} initialCondition={condition ?? ""} />
      </SiteHeader>
      <main className="flex-1">
        {drug || condition ? (
          <Loader key={key} drug={drug} condition={condition} />
        ) : (
          <div className="mx-auto max-w-xl px-6 py-24 text-center text-muted">Enter a drug, a disease, or both above.</div>
        )}
      </main>
    </>
  );
}

function Loader({ drug, condition }: { drug: string | null; condition: string | null }) {
  const [attempt, setAttempt] = useState(0);
  return <Run key={attempt} drug={drug} condition={condition} retry={() => setAttempt((a) => a + 1)} />;
}

function Run({ drug, condition, retry }: { drug: string | null; condition: string | null; retry: () => void }) {
  const state = useDossier(drug, condition);

  if (state.status === "done") return <DossierView dossier={state.dossier} />;

  if (state.status === "error") {
    return (
      <div className="mx-auto max-w-xl px-6 py-24">
        <div className="rounded-2xl border border-line bg-card p-8">
          <AlertTriangle className="mb-3" style={{ color: "var(--v-safety)" }} />
          <h1 className="font-serif text-3xl">The trail went cold.</h1>
          <p className="mt-2 text-ink-2">{state.message}</p>
          <p className="mt-2 text-sm text-muted">Upstream public APIs are sometimes slow or rate-limited. Retrying usually works.</p>
          <button
            onClick={retry}
            className="mt-6 inline-flex items-center gap-2 rounded-full bg-ink px-4 py-2 text-sm font-medium text-paper hover:opacity-90"
          >
            <RotateCcw size={15} /> Try again
          </button>
        </div>
      </div>
    );
  }

  return <Loading drug={drug} condition={condition} steps={state.steps} />;
}

function Loading({ drug, condition, steps }: { drug: string | null; condition: string | null; steps: Step[] }) {
  const subject = [drug, condition].filter(Boolean).join(" × ");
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
                <li key={s.step} className="rise flex items-start gap-3">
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

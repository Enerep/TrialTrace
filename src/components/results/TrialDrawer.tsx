"use client";

import { useEffect, useRef, useState } from "react";
import { ArrowUpRight, Check, Copy, X } from "lucide-react";
import type { AssessedTrial, Dossier } from "@/lib/types";
import { groupsByDrug, phaseLabel } from "@/lib/analyze";
import { ctgovStudyUrl, pubmedUrl } from "@/lib/links";
import { REASON_LABEL } from "@/lib/classify/stopReasons";
import { StopReasonText, ReasonChips } from "../StopReasonText";
import { VerdictChip } from "../VerdictBar";
import { APPROVAL_META, ROLE_LABEL, STATUS_LABEL, VERDICT_COLOR, fmt } from "../tokens";

const PUB_TYPE = {
  RESULT: { badge: "RESULT", title: "Provided by the sponsor as a results publication" },
  DERIVED: { badge: "AUTO-LINKED", title: "Auto-linked by NLM via the NCT number" },
  FOUND: { badge: "FOUND IN PUBMED", title: "Not linked by the registry. Found by TrialTrace because the paper cites this trial's NCT number." },
} as const;

export function TrialDrawer({ trial: t, dossier: d, onClose }: { trial: AssessedTrial | null; dossier: Dossier; onClose: () => void }) {
  const panel = useRef<HTMLDivElement>(null);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (!t) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    panel.current?.focus();
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      window.removeEventListener("keydown", onKey);
      document.body.style.overflow = prev;
    };
  }, [t, onClose]);

  if (!t) return null;

  const cite = `${t.sponsor ?? "Sponsor"}. ${t.title}. ClinicalTrials.gov identifier: ${t.nctId}. ${ctgovStudyUrl(t.nctId)} (accessed ${d.generatedAt.slice(0, 10)}).`;

  return (
    <div className="fixed inset-0 z-50 no-print" role="dialog" aria-modal="true" aria-label={`Trial ${t.nctId}`}>
      <div className="absolute inset-0 bg-black/30 backdrop-blur-[2px]" onClick={onClose} />
      <div ref={panel} tabIndex={-1} className="absolute inset-y-0 right-0 flex w-full max-w-2xl flex-col overflow-hidden border-l border-line bg-paper shadow-2xl outline-none">
        <div className="h-1 shrink-0" style={{ background: VERDICT_COLOR[t.verdict] }} />
        <header className="flex items-start gap-3 border-b border-line px-6 py-4">
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2 text-xs text-muted">
              <VerdictChip verdict={t.verdict} />
              <span className="font-mono">{t.nctId}</span>
              {t.acronym && <span>· {t.acronym}</span>}
            </div>
            <h2 className="mt-2 font-serif text-2xl leading-tight">{t.title}</h2>
          </div>
          <button onClick={onClose} className="rounded-lg p-1.5 text-muted hover:bg-paper-2 hover:text-ink" aria-label="Close">
            <X size={18} />
          </button>
        </header>

        <div className="flex-1 space-y-6 overflow-y-auto px-6 py-5">
          <Section title="Why this label">
            <ul className="space-y-1.5 text-sm text-ink-2">
              {t.verdictNotes.map((n, i) => (
                <li key={i} className="flex gap-2">
                  <span className="mt-2 size-1 shrink-0 rounded-full bg-muted" />
                  {n}
                </li>
              ))}
              {t.verdictNotes.length === 0 && <li>Registry status: {STATUS_LABEL[t.status] ?? t.status}.</li>}
            </ul>
          </Section>

          {t.stop && (
            <Section title="Reason given for stopping (registry text)">
              <p className="rounded-xl border border-line bg-card p-4">
                <StopReasonText stop={t.stop} />
              </p>
              <div className="mt-2">
                <ReasonChips stop={t.stop} />
              </div>
              {t.stop.matches.length > 0 && (
                <p className="mt-2 text-xs text-muted">
                  Matched: {t.stop.matches.map((m) => `“${m.text}” → ${REASON_LABEL[m.reason]}`).join("; ")}
                </p>
              )}
            </Section>
          )}

          <Section title="Design">
            <dl className="grid grid-cols-2 gap-x-6 gap-y-2 text-sm sm:grid-cols-3">
              <Field k="Status" v={STATUS_LABEL[t.status] ?? t.status} />
              <Field k="Phase" v={phaseLabel(t.phases)} />
              <Field k="Enrollment" v={t.enrollment != null ? `${fmt(t.enrollment)} ${t.enrollmentType === "ESTIMATED" ? "(planned)" : "(actual)"}` : "–"} />
              <Field k="Start" v={t.startDate ?? "–"} />
              <Field k="Completion" v={t.completionDate ?? t.primaryCompletionDate ?? "–"} />
              <Field k="Last update" v={t.lastUpdate ?? "–"} />
              <Field k="Allocation" v={pretty(t.allocation)} />
              <Field k="Masking" v={pretty(t.masking)} />
              <Field k="Sponsor" v={`${t.sponsor ?? "–"}${t.sponsorClass ? ` (${pretty(t.sponsorClass)})` : ""}`} />
            </dl>
          </Section>

          {!groupsByDrug(d) && (
            <Section title={`Role of ${d.target ? `drugs acting on ${d.target.symbol}` : (d.drug?.name ?? d.query.drug)}`}>
              <p className="text-sm text-ink-2">
                <span className="font-medium text-ink">{ROLE_LABEL[t.role]}.</span> {t.roleNote}
                {t.approval && <> · {APPROVAL_META[t.approval].label}.</>}
              </p>
              {t.coInterventions.length > 0 && <p className="mt-1 text-sm text-muted">Also given: {t.coInterventions.join(", ")}</p>}
            </Section>
          )}

          <Section title="Conditions & interventions">
            <p className="text-sm text-ink-2">{t.conditions.join(" · ")}</p>
            {t.conditionMesh.length > 0 && <p className="mt-1 text-xs text-muted">MeSH: {t.conditionMesh.map((m) => m.term).join(", ")}</p>}
            <ul className="mt-3 space-y-1 text-sm">
              {t.interventions.map((iv, i) => (
                <li key={i} className="flex gap-2">
                  <span className="w-24 shrink-0 text-xs uppercase tracking-wide text-muted">{iv.type.toLowerCase().replace("_", " ")}</span>
                  <span>
                    {iv.name}
                    {iv.otherNames.length > 0 && <span className="text-muted"> ({iv.otherNames.slice(0, 3).join(", ")})</span>}
                  </span>
                </li>
              ))}
            </ul>
            {t.drugs.length > 0 && (
              <div className="mt-3 flex flex-wrap gap-1.5">
                {t.drugs.map((x) => (
                  <span key={x.key} className="rounded-md bg-paper-2 px-2 py-0.5 text-xs text-ink-2">
                    {x.label} · {ROLE_LABEL[x.role]}
                    {x.approval ? ` · ${APPROVAL_META[x.approval].short}` : ""}
                  </span>
                ))}
              </div>
            )}
          </Section>

          {t.primaryOutcomes.length > 0 && (
            <Section title="Primary outcome">
              <ul className="list-disc space-y-1 pl-5 text-sm text-ink-2">
                {t.primaryOutcomes.slice(0, 4).map((o, i) => (
                  <li key={i}>{o}</li>
                ))}
              </ul>
            </Section>
          )}

          {t.analyses.length > 0 && (
            <Section title="Posted primary analyses">
              <div className="overflow-x-auto rounded-xl border border-line">
                <table className="w-full text-left text-xs">
                  <thead className="bg-paper-2 text-muted">
                    <tr>
                      <th className="px-3 py-2 font-medium">Outcome</th>
                      <th className="px-3 py-2 font-medium">p</th>
                      <th className="px-3 py-2 font-medium">Method</th>
                      <th className="px-3 py-2 font-medium">Estimate</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-line">
                    {t.analyses.slice(0, 12).map((a, i) => (
                      <tr key={i}>
                        <td className="max-w-56 px-3 py-2">{a.outcome}</td>
                        <td className="tabular px-3 py-2 font-mono" style={{ color: a.pValue !== null && a.pValue < 0.05 ? "var(--v-significant)" : undefined }}>
                          {a.pValueText}
                        </td>
                        <td className="px-3 py-2 text-muted">
                          {a.method}
                          {a.nonInferiorityType && a.nonInferiorityType !== "SUPERIORITY" ? ` · ${pretty(a.nonInferiorityType)}` : ""}
                        </td>
                        <td className="tabular px-3 py-2 font-mono">
                          {a.paramType ? `${a.paramType} ` : ""}
                          {a.paramValue ?? ""}
                          {a.ciLower && a.ciUpper ? ` [${a.ciLower}, ${a.ciUpper}]` : ""}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <p className="mt-2 text-xs text-muted">p &lt; 0.05 is highlighted, but the direction and the comparison (drug vs placebo, or dose vs dose) must be checked on the registry.</p>
            </Section>
          )}

          {t.publications.length > 0 && (
            <Section title={`Publications (${t.publications.length})`}>
              <ul className="space-y-2.5 text-sm">
                {t.publications.map((p, i) => (
                  <li key={i} className="leading-relaxed text-ink-2">
                    <span className={`mr-1.5 rounded px-1.5 py-0.5 font-mono text-[10px] ${p.type === "FOUND" ? "bg-accent/10 text-accent" : "bg-paper-2 text-muted"}`} title={PUB_TYPE[p.type].title}>
                      {PUB_TYPE[p.type].badge}
                    </span>
                    {p.citation}{" "}
                    {p.pmid && (
                      <a href={pubmedUrl(p.pmid)} target="_blank" rel="noreferrer" className="inline-flex items-center gap-0.5 font-mono text-xs text-accent hover:underline">
                        PMID {p.pmid} <ArrowUpRight size={11} />
                      </a>
                    )}
                  </li>
                ))}
              </ul>
            </Section>
          )}
        </div>

        <footer className="flex flex-wrap items-center gap-2 border-t border-line bg-card px-6 py-3">
          <a href={ctgovStudyUrl(t.nctId)} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1.5 rounded-full bg-ink px-4 py-2 text-sm font-medium text-paper hover:opacity-90">
            Open on ClinicalTrials.gov <ArrowUpRight size={14} />
          </a>
          <button
            onClick={() => {
              navigator.clipboard.writeText(cite).then(() => {
                setCopied(true);
                setTimeout(() => setCopied(false), 1400);
              });
            }}
            className="inline-flex items-center gap-1.5 rounded-full border border-line px-4 py-2 text-sm hover:bg-paper-2"
          >
            {copied ? <Check size={14} /> : <Copy size={14} />} {copied ? "Copied" : "Copy citation"}
          </button>
        </footer>
      </div>
    </div>
  );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section>
      <h3 className="mb-2 text-[11px] font-semibold uppercase tracking-wider text-muted">{title}</h3>
      {children}
    </section>
  );
}

function Field({ k, v }: { k: string; v: string }) {
  return (
    <div>
      <dt className="text-xs text-muted">{k}</dt>
      <dd className="text-ink">{v}</dd>
    </div>
  );
}

function pretty(s: string | null) {
  if (!s) return "–";
  return s.charAt(0) + s.slice(1).toLowerCase().replace(/_/g, " ");
}

"use client";

import { useMemo, useState } from "react";
import { FileText, Search, X } from "lucide-react";
import type { AssessedTrial, Dossier, Verdict } from "@/lib/types";
import { countVerdicts, groupsByDrug, phaseLabel, phaseRank, type Group } from "@/lib/analyze";
import { VERDICT_META, VERDICT_ORDER } from "@/lib/classify/verdict";
import { StopReasonText } from "../StopReasonText";
import { VerdictChip, VerdictDot } from "../VerdictBar";
import { APPROVAL_META, ROLE_LABEL, STATUS_LABEL, VERDICT_COLOR, fmt } from "../tokens";

export interface TrialFilters {
  verdicts: Verdict[];
  q: string;
  minPhase: number;
  offLabelOnly: boolean;
  resultsOnly: boolean;
  sort: "recent" | "oldest" | "enrollment" | "phase";
}

export const DEFAULT_FILTERS: TrialFilters = { verdicts: [], q: "", minPhase: 0, offLabelOnly: false, resultsOnly: false, sort: "recent" };

const dateKey = (t: AssessedTrial) => t.startDate ?? "0000";

export function TrialList({
  dossier: d,
  trials,
  group,
  clearGroup,
  filters: f,
  setFilters,
  onOpenTrial,
}: {
  dossier: Dossier;
  trials: AssessedTrial[];
  group: Group | null;
  clearGroup: () => void;
  filters: TrialFilters;
  setFilters: (fn: (f: TrialFilters) => TrialFilters) => void;
  onOpenTrial: (id: string) => void;
}) {
  const [limit, setLimit] = useState(40);
  const set = (patch: Partial<TrialFilters>) => setFilters((x) => ({ ...x, ...patch }));

  const base = useMemo(() => {
    const needle = f.q.trim().toLowerCase();
    return trials.filter(
      (t) =>
        phaseRank(t) >= f.minPhase &&
        (!f.offLabelOnly || t.offLabel === true || t.drugs.some((x) => x.approval === "none" && x.approvedAnywhere)) &&
        (!f.resultsOnly || t.hasResults || t.publications.length > 0) &&
        (!needle ||
          t.nctId.toLowerCase().includes(needle) ||
          t.title.toLowerCase().includes(needle) ||
          (t.sponsor ?? "").toLowerCase().includes(needle) ||
          t.conditions.some((c) => c.toLowerCase().includes(needle)) ||
          (t.whyStopped ?? "").toLowerCase().includes(needle)),
    );
  }, [trials, f.q, f.minPhase, f.offLabelOnly, f.resultsOnly]);

  const counts = useMemo(() => countVerdicts(base), [base]);
  const visible = useMemo(() => {
    const xs = f.verdicts.length ? base.filter((t) => f.verdicts.includes(t.verdict)) : base;
    const sorters = {
      recent: (a: AssessedTrial, b: AssessedTrial) => dateKey(b).localeCompare(dateKey(a)),
      oldest: (a: AssessedTrial, b: AssessedTrial) => dateKey(a).localeCompare(dateKey(b)),
      enrollment: (a: AssessedTrial, b: AssessedTrial) => (b.enrollment ?? 0) - (a.enrollment ?? 0),
      phase: (a: AssessedTrial, b: AssessedTrial) => phaseRank(b) - phaseRank(a) || dateKey(b).localeCompare(dateKey(a)),
    };
    return [...xs].sort(sorters[f.sort]);
  }, [base, f.verdicts, f.sort]);

  const toggleVerdict = (v: Verdict) => set({ verdicts: f.verdicts.includes(v) ? f.verdicts.filter((x) => x !== v) : [...f.verdicts, v] });
  const anyFilter = f.verdicts.length || f.q || f.minPhase || f.offLabelOnly || f.resultsOnly || group;

  return (
    <div>
      {group && (
        <div className="mb-3 inline-flex items-center gap-2 rounded-full border border-line bg-card py-1 pl-3 pr-1 text-sm">
          <span className="text-muted">{groupsByDrug(d) ? "Drug" : "Condition"}:</span>
          <span className="font-medium">{group.label}</span>
          <button onClick={clearGroup} className="rounded-full p-1 hover:bg-paper-2" aria-label="Clear group filter">
            <X size={14} />
          </button>
        </div>
      )}

      <div className="mb-3 flex flex-wrap items-center gap-2">
        <label className="flex min-w-56 flex-1 items-center gap-2 rounded-lg border border-line bg-card px-2.5 py-1.5 text-sm focus-within:border-accent">
          <Search size={14} className="text-muted" />
          <input value={f.q} onChange={(e) => set({ q: e.target.value })} placeholder="Search title, NCT ID, sponsor, condition, stop reason…" className="w-full bg-transparent focus:outline-none" />
        </label>
        <select value={f.minPhase} onChange={(e) => set({ minPhase: Number(e.target.value) })} className="rounded-lg border border-line bg-card px-2.5 py-1.5 text-sm">
          <option value={0}>Any phase</option>
          <option value={1}>Phase 1+</option>
          <option value={2}>Phase 2+</option>
          <option value={3}>Phase 3+</option>
        </select>
        <select value={f.sort} onChange={(e) => set({ sort: e.target.value as TrialFilters["sort"] })} className="rounded-lg border border-line bg-card px-2.5 py-1.5 text-sm">
          <option value="recent">Newest first</option>
          <option value="oldest">Oldest first</option>
          <option value="enrollment">Largest first</option>
          <option value="phase">Furthest phase first</option>
        </select>
        {d.mode !== "pair" && (
          <Toggle on={f.offLabelOnly} onClick={() => set({ offLabelOnly: !f.offLabelOnly })}>
            Repurposing only
          </Toggle>
        )}
        <Toggle on={f.resultsOnly} onClick={() => set({ resultsOnly: !f.resultsOnly })}>
          Has results or paper
        </Toggle>
        {anyFilter ? (
          <button
            onClick={() => {
              setFilters(() => DEFAULT_FILTERS);
              clearGroup();
            }}
            className="text-sm text-muted underline decoration-line-2 underline-offset-2 hover:text-ink"
          >
            Reset
          </button>
        ) : null}
      </div>

      <div className="mb-5 flex flex-wrap gap-1.5">
        {VERDICT_ORDER.filter((v) => counts[v] > 0).map((v) => {
          const on = f.verdicts.includes(v);
          return (
            <button
              key={v}
              onClick={() => toggleVerdict(v)}
              className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs transition ${on ? "border-ink bg-ink text-paper" : "border-line bg-card text-ink-2 hover:border-line-2"}`}
              title={VERDICT_META[v].description}
            >
              <VerdictDot verdict={v} size={7} />
              {VERDICT_META[v].label}
              <span className="tabular opacity-60">{fmt(counts[v])}</span>
            </button>
          );
        })}
      </div>

      <p className="mb-3 text-sm text-muted">
        Showing <span className="tabular text-ink">{fmt(Math.min(limit, visible.length))}</span> of <span className="tabular">{fmt(visible.length)}</span> trials
      </p>

      <ul className="space-y-2.5">
        {visible.slice(0, limit).map((t) => (
          <li key={t.nctId}>
            <TrialCard trial={t} dossier={d} onOpen={() => onOpenTrial(t.nctId)} />
          </li>
        ))}
      </ul>
      {visible.length > limit && (
        <button onClick={() => setLimit((l) => l + 60)} className="mt-4 w-full rounded-xl border border-line bg-card py-3 text-sm font-medium text-ink-2 hover:text-ink">
          Show more ({fmt(visible.length - limit)} remaining)
        </button>
      )}
      {visible.length === 0 && <p className="rounded-2xl border border-dashed border-line p-10 text-center text-sm text-muted">No trials match these filters.</p>}
    </div>
  );
}

function Toggle({ on, onClick, children }: { on: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button onClick={onClick} aria-pressed={on} className={`rounded-lg border px-2.5 py-1.5 text-sm transition ${on ? "border-ink bg-ink text-paper" : "border-line bg-card text-ink-2 hover:border-line-2"}`}>
      {children}
    </button>
  );
}

export function TrialCard({ trial: t, dossier: d, onOpen }: { trial: AssessedTrial; dossier: Dossier; onOpen: () => void }) {
  const years = [t.startDate?.slice(0, 4), (t.completionDate ?? t.primaryCompletionDate)?.slice(0, 4)].filter(Boolean);
  const primarySig = t.analyses.filter((a) => a.pValue !== null).slice(0, 2);
  return (
    <article
      onClick={onOpen}
      onKeyDown={(e) => (e.key === "Enter" || e.key === " ") && (e.preventDefault(), onOpen())}
      tabIndex={0}
      role="button"
      className="group relative cursor-pointer overflow-hidden rounded-xl border border-line bg-card py-3.5 pl-5 pr-4 transition hover:border-line-2 hover:shadow-md"
    >
      <span className="absolute inset-y-0 left-0 w-1" style={{ background: VERDICT_COLOR[t.verdict] }} />
      <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs text-muted">
        <VerdictChip verdict={t.verdict} />
        <span className="font-mono">{t.nctId}</span>
        <span>·</span>
        <span>{phaseLabel(t.phases)}</span>
        <span>·</span>
        <span>{STATUS_LABEL[t.status] ?? t.status}</span>
        {years.length > 0 && (
          <>
            <span>·</span>
            <span className="tabular">{years[0] === years[1] || years.length === 1 ? years[0] : `${years[0]}–${years[1]}`}</span>
          </>
        )}
        {t.enrollment != null && (
          <>
            <span>·</span>
            <span className="tabular">
              n={fmt(t.enrollment)}
              {t.enrollmentType === "ESTIMATED" ? " (planned)" : ""}
            </span>
          </>
        )}
        {t.publications.length > 0 && (
          <span className="inline-flex items-center gap-0.5" title="Publications">
            <FileText size={12} /> {t.publications.length}
          </span>
        )}
      </div>
      <h3 className="mt-1.5 font-medium leading-snug group-hover:text-accent">{t.title}</h3>
      {t.stop && t.stop.text && (
        <p className="mt-1.5 text-sm">
          <StopReasonText stop={t.stop} />
        </p>
      )}
      {!t.stop && primarySig.length > 0 && (
        <p className="mt-1.5 font-mono text-xs text-ink-2">
          Primary: {primarySig.map((a) => `p ${/^[<>=≤≥]/.test(a.pValueText.trim()) ? "" : "= "}${a.pValueText.trim()}${a.method ? ` (${a.method})` : ""}`).join(" · ")}
        </p>
      )}
      <div className="mt-2 flex flex-wrap items-center gap-1.5 text-xs text-muted">
        <span className="truncate">{t.conditions.slice(0, 3).join(", ")}</span>
        {t.sponsor && <span className="truncate">· {t.sponsor}</span>}
        {!groupsByDrug(d) && t.role !== "investigational" && <Tag>{ROLE_LABEL[t.role]}</Tag>}
        {!groupsByDrug(d) && t.approval && t.approval !== "none" && <Tag>{APPROVAL_META[t.approval].short}</Tag>}
        {/* Condition and target searches: which drugs were tested. */}
        {t.drugs.length > 0 &&
          t.drugs
            .filter((x) => x.role === "investigational")
            .slice(0, 4)
            .map((x) => <Tag key={x.key}>{x.label}</Tag>)}
      </div>
    </article>
  );
}

function Tag({ children }: { children: React.ReactNode }) {
  return <span className="rounded-md bg-paper-2 px-1.5 py-0.5 text-[11px] text-ink-2">{children}</span>;
}

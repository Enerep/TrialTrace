"use client";

import { useMemo, useState } from "react";
import { ArrowRight, ChevronDown, Search } from "lucide-react";
import type { Dossier } from "@/lib/types";
import { familyCounts, phaseName, type Group } from "@/lib/analyze";
import { VERDICT_META } from "@/lib/classify/verdict";
import { VerdictBar, VerdictDot } from "../VerdictBar";
import { fmt } from "../tokens";

type Sort = "trials" | "open" | "against" | "recent" | "phase";
type ApprovalFilter = "all" | "repurposing" | "approved" | "unknown";

function badgeFor(d: Dossier, g: Group): { text: string; color: string } | null {
  if (d.mode === "condition") {
    if (g.approval === "exact") return { text: "Approved for this", color: "var(--v-silent)" };
    if (g.approval === "narrower") return { text: "Approved for a related condition", color: "var(--v-null)" };
    if (g.approvedAnywhere && g.approval === "none") return { text: "Repurposing", color: "var(--v-not-tested)" };
    if (g.approvedAnywhere === false) return { text: "Unapproved drug", color: "var(--v-lapsed)" };
    return null;
  }
  if (g.approval === "exact") return { text: "Approved indication", color: "var(--v-silent)" };
  if (g.approval === "narrower") return { text: "Subtype of approved", color: "var(--v-null)" };
  if (g.approval === "none") return { text: "Off-label", color: "var(--v-not-tested)" };
  return null;
}

function bucket(d: Dossier, g: Group): Exclude<ApprovalFilter, "all"> {
  if (d.mode === "condition") {
    if (g.approvedAnywhere && g.approval === "none") return "repurposing";
    if (g.approval === "exact" || g.approval === "narrower") return "approved";
    return "unknown";
  }
  if (g.approval === "none") return "repurposing";
  if (g.approval === "exact" || g.approval === "narrower") return "approved";
  return "unknown";
}

export function Landscape({
  dossier: d,
  groups,
  onOpenGroup,
  onOpenTrial,
}: {
  dossier: Dossier;
  groups: Group[];
  onOpenGroup: (g: Group) => void;
  onOpenTrial: (id: string) => void;
}) {
  const [q, setQ] = useState("");
  const [sort, setSort] = useState<Sort>("trials");
  const [approval, setApproval] = useState<ApprovalFilter>("all");
  const [area, setArea] = useState<string>("all");
  const [expanded, setExpanded] = useState<string | null>(null);
  const [limit, setLimit] = useState(60);

  const areas = useMemo(() => {
    const m = new Map<string, number>();
    for (const g of groups) m.set(g.area, (m.get(g.area) ?? 0) + 1);
    return [...m.entries()].sort((a, b) => b[1] - a[1]);
  }, [groups]);

  const bucketCounts = useMemo(() => {
    const c = { all: groups.length, repurposing: 0, approved: 0, unknown: 0 };
    for (const g of groups) c[bucket(d, g)]++;
    return c;
  }, [d, groups]);

  const rows = useMemo(() => {
    const needle = q.trim().toLowerCase();
    const filtered = groups.filter(
      (g) => (approval === "all" || bucket(d, g) === approval) && (area === "all" || g.area === area) && (!needle || g.label.toLowerCase().includes(needle)),
    );
    const f = (g: Group) => familyCounts(g.counts);
    const sorters: Record<Sort, (a: Group, b: Group) => number> = {
      trials: (a, b) => b.trials.length - a.trials.length,
      open: (a, b) => f(b).untested - f(a).untested || b.trials.length - a.trials.length,
      against: (a, b) => f(b).negative - f(a).negative || b.trials.length - a.trials.length,
      recent: (a, b) => (b.lastYear ?? 0) - (a.lastYear ?? 0),
      phase: (a, b) => b.maxPhase - a.maxPhase || b.trials.length - a.trials.length,
    };
    return [...filtered].sort(sorters[sort]);
  }, [groups, q, approval, area, sort, d]);

  const noun = d.mode === "condition" ? "drug" : "condition";

  return (
    <div>
      <div className="mb-4 flex flex-wrap items-center gap-2">
        <div className="flex rounded-lg border border-line bg-card p-0.5 text-sm">
          {(
            [
              ["all", "All"],
              ["repurposing", d.mode === "condition" ? "Repurposing" : "Off-label"],
              ["approved", "Approved"],
              ["unknown", "Unmapped"],
            ] as [ApprovalFilter, string][]
          ).map(([k, label]) => (
            <button
              key={k}
              onClick={() => setApproval(k)}
              className={`rounded-md px-2.5 py-1 transition ${approval === k ? "bg-ink text-paper" : "text-ink-2 hover:text-ink"}`}
              disabled={bucketCounts[k] === 0 && k !== "all"}
            >
              {label} <span className="tabular opacity-60">{fmt(bucketCounts[k])}</span>
            </button>
          ))}
        </div>
        <label className="flex min-w-48 flex-1 items-center gap-2 rounded-lg border border-line bg-card px-2.5 py-1.5 text-sm focus-within:border-accent">
          <Search size={14} className="text-muted" />
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder={`Filter ${noun}s…`} className="w-full bg-transparent focus:outline-none" />
        </label>
        <select
          value={area}
          onChange={(e) => setArea(e.target.value)}
          className={`rounded-lg border border-line bg-card px-2.5 py-1.5 text-sm ${d.mode === "condition" ? "hidden" : ""}`}
          aria-label="Therapeutic area"
        >
          <option value="all">All areas</option>
          {areas.map(([a, n]) => (
            <option key={a} value={a}>
              {a} ({n})
            </option>
          ))}
        </select>
        <select value={sort} onChange={(e) => setSort(e.target.value as Sort)} className="rounded-lg border border-line bg-card px-2.5 py-1.5 text-sm" aria-label="Sort">
          <option value="trials">Sort: most trials</option>
          <option value="open">Sort: most never answered</option>
          <option value="against">Sort: most evidence against</option>
          <option value="phase">Sort: furthest phase</option>
          <option value="recent">Sort: most recent</option>
        </select>
      </div>

      <div className="overflow-hidden rounded-2xl border border-line bg-card">
        <div className="hidden grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)_56px_56px_84px_92px] gap-4 border-b border-line px-5 py-2.5 text-[11px] font-medium uppercase tracking-wider text-muted md:grid">
          <span>{noun}</span>
          <span>How trials ended</span>
          <span className="text-right">Trials</span>
          <span className="text-right">Phase</span>
          <span className="text-right" title="Stopped for non-scientific reasons">
            Unanswered
          </span>
          <span className="text-right">Years</span>
        </div>
        {rows.length === 0 && <p className="px-5 py-10 text-center text-sm text-muted">No {noun}s match these filters.</p>}
        <ul>
          {rows.slice(0, limit).map((g) => {
            const fam = familyCounts(g.counts);
            const badge = badgeFor(d, g);
            const isOpen = expanded === g.key;
            return (
              <li key={g.key} className="border-b border-line last:border-0">
                <button
                  onClick={() => setExpanded(isOpen ? null : g.key)}
                  className="grid w-full grid-cols-1 items-center gap-2 px-5 py-3.5 text-left transition hover:bg-paper/60 md:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)_56px_56px_84px_92px] md:gap-4"
                  aria-expanded={isOpen}
                >
                  <span className="flex min-w-0 items-start gap-2">
                    <ChevronDown size={14} className={`mt-1 shrink-0 text-muted transition ${isOpen ? "" : "-rotate-90"}`} />
                    <span className="min-w-0">
                      <span className="block truncate font-medium" title={g.label}>
                        {g.label}
                      </span>
                      <span className="mt-0.5 flex items-center gap-2 text-xs text-muted">
                        {badge && (
                          <span
                            className="rounded-full px-1.5 py-px text-[10.5px] font-semibold"
                            style={{ background: `color-mix(in oklab, ${badge.color} 15%, transparent)`, color: `color-mix(in oklab, ${badge.color} 70%, var(--ink))` }}
                          >
                            {badge.text}
                          </span>
                        )}
                        {d.mode !== "condition" && <span className="truncate">{g.area}</span>}
                      </span>
                    </span>
                  </span>
                  <VerdictBar counts={g.counts} height={10} />
                  <span className="tabular text-sm md:text-right">
                    <span className="text-muted md:hidden">Trials </span>
                    {fmt(g.trials.length)}
                  </span>
                  <span className="text-sm text-ink-2 md:text-right">{phaseName(g.maxPhase).replace("Phase ", "Ph ")}</span>
                  <span className="tabular text-sm md:text-right" style={{ color: fam.untested ? "var(--v-not-tested)" : "var(--muted)" }}>
                    {fam.untested || "–"}
                  </span>
                  <span className="tabular text-sm text-muted md:text-right">{g.firstYear ? (g.firstYear === g.lastYear ? g.firstYear : `${g.firstYear}–${g.lastYear}`) : "–"}</span>
                </button>
                {isOpen && (
                  <div className="rise border-t border-dashed border-line bg-paper/50 px-5 py-3">
                    <ul className="divide-y divide-line">
                      {g.trials.slice(0, 8).map((t) => (
                        <li key={t.nctId}>
                          <button onClick={() => onOpenTrial(t.nctId)} className="flex w-full items-center gap-3 py-2 text-left text-sm hover:text-accent">
                            <VerdictDot verdict={t.verdict} />
                            <span className="w-28 shrink-0 font-mono text-xs text-muted">{t.nctId}</span>
                            <span className="min-w-0 flex-1 truncate">{t.title}</span>
                            <span className="hidden shrink-0 text-xs text-muted sm:inline">{VERDICT_META[t.verdict].short}</span>
                          </button>
                        </li>
                      ))}
                    </ul>
                    <button onClick={() => onOpenGroup(g)} className="mt-2 inline-flex items-center gap-1 text-sm font-medium text-accent hover:underline">
                      Open all {fmt(g.trials.length)} trials with filters <ArrowRight size={14} />
                    </button>
                  </div>
                )}
              </li>
            );
          })}
        </ul>
        {rows.length > limit && (
          <button onClick={() => setLimit((l) => l + 100)} className="w-full border-t border-line py-3 text-sm font-medium text-ink-2 hover:bg-paper/60 hover:text-ink">
            Show more ({fmt(rows.length - limit)} remaining)
          </button>
        )}
      </div>
    </div>
  );
}

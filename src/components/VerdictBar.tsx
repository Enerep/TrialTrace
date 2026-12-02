"use client";

import type { Verdict } from "@/lib/types";
import { VERDICT_META, VERDICT_ORDER } from "@/lib/classify/verdict";
import { VERDICT_COLOR, fmt } from "./tokens";

export function VerdictDot({ verdict, size = 8 }: { verdict: Verdict; size?: number }) {
  return <span className="inline-block shrink-0 rounded-full" style={{ width: size, height: size, background: VERDICT_COLOR[verdict] }} />;
}

export function VerdictChip({ verdict }: { verdict: Verdict }) {
  const c = VERDICT_COLOR[verdict];
  return (
    <span
      className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-full px-2 py-0.5 text-[11px] font-semibold"
      style={{ background: `color-mix(in oklab, ${c} 16%, transparent)`, color: `color-mix(in oklab, ${c} 70%, var(--ink))` }}
      title={VERDICT_META[verdict].description}
    >
      <VerdictDot verdict={verdict} size={6} />
      {VERDICT_META[verdict].label}
    </span>
  );
}

/**
 * Proportional bar of trial outcomes. Segments are buttons when `onSelect` is given,
 * so the bar doubles as a filter.
 */
export function VerdictBar({
  counts,
  height = 12,
  onSelect,
  selected,
  rounded = true,
  label,
}: {
  counts: Record<Verdict, number>;
  height?: number;
  onSelect?: (v: Verdict) => void;
  selected?: Verdict[];
  rounded?: boolean;
  label?: string;
}) {
  const total = VERDICT_ORDER.reduce((s, v) => s + counts[v], 0);
  if (total === 0) return <div className="rounded-full bg-paper-2" style={{ height }} aria-label="No trials" />;
  const dim = selected && selected.length > 0;
  return (
    <div className={`flex w-full gap-[2px] overflow-hidden ${rounded ? "rounded-full" : "rounded-sm"}`} style={{ height }} role="img" aria-label={label ?? `Outcome breakdown of ${total} trials`}>
      {VERDICT_ORDER.filter((v) => counts[v] > 0).map((v) => {
        const pct = (counts[v] / total) * 100;
        const style = { width: `${pct}%`, minWidth: 3, background: VERDICT_COLOR[v], opacity: dim && !selected!.includes(v) ? 0.25 : 1 };
        const title = `${VERDICT_META[v].label}: ${fmt(counts[v])} (${pct.toFixed(0)}%)`;
        return onSelect ? (
          <button key={v} type="button" title={title} aria-label={title} onClick={() => onSelect(v)} className="h-full transition-opacity hover:opacity-80" style={style} />
        ) : (
          <span key={v} title={title} className="h-full" style={style} />
        );
      })}
    </div>
  );
}

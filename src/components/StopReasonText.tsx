import type { StopReasonResult } from "@/lib/types";
import { REASON_LABEL } from "@/lib/classify/stopReasons";
import { REASON_COLOR } from "./tokens";

/**
 * Renders the registry's own "why stopped" text with the phrases that drove each
 * classification highlighted. Hover a highlight to see the category it triggered.
 */
export function StopReasonText({ stop, className = "" }: { stop: StopReasonResult; className?: string }) {
  const parts: React.ReactNode[] = [];
  let cursor = 0;
  const matches = [...stop.matches].sort((a, b) => a.start - b.start);
  matches.forEach((m, i) => {
    if (m.start < cursor) return;
    if (m.start > cursor) parts.push(stop.text.slice(cursor, m.start));
    const color = REASON_COLOR[m.reason];
    parts.push(
      <mark
        key={i}
        title={`Classified as: ${REASON_LABEL[m.reason]}`}
        className="rounded-[3px] px-0.5 text-ink"
        style={{ background: `color-mix(in oklab, ${color} 20%, transparent)`, boxShadow: `inset 0 -1.5px 0 ${color}` }}
      >
        {stop.text.slice(m.start, m.end)}
      </mark>,
    );
    cursor = m.end;
  });
  if (cursor < stop.text.length) parts.push(stop.text.slice(cursor));
  return <q className={`font-serif text-[1.05em] italic leading-relaxed text-ink-2 ${className}`}>{parts}</q>;
}

export function ReasonChips({ stop }: { stop: StopReasonResult }) {
  if (!stop.reasons.length) return <span className="text-xs text-muted">No reason category</span>;
  return (
    <span className="flex flex-wrap gap-1">
      {stop.reasons.map((r) => (
        <span
          key={r}
          className="inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-medium"
          style={{ borderColor: `color-mix(in oklab, ${REASON_COLOR[r]} 45%, transparent)`, color: "var(--ink-2)" }}
        >
          <span className="size-1.5 rounded-full" style={{ background: REASON_COLOR[r] }} />
          {REASON_LABEL[r]}
        </span>
      ))}
    </span>
  );
}

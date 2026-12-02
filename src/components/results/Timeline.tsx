"use client";

import { useMemo, useState } from "react";
import type { AssessedTrial, VerdictFamily } from "@/lib/types";
import { trialYearSpan } from "@/lib/analyze";
import { FAMILY_META, VERDICT_META } from "@/lib/classify/verdict";
import { FAMILY_COLOR, VERDICT_COLOR, fmt } from "../tokens";

const LANES: VerdictFamily[] = ["negative", "untested", "signal", "elsewhere", "unknown", "ongoing"];
const W = 1000;
const LEFT = 150;
const RIGHT = 16;

interface Bar {
  t: AssessedTrial;
  x0: number;
  x1: number;
  row: number;
}

/**
 * Every trial as a line from start to completion, packed into lanes by outcome family.
 * Shows when a hypothesis was hot, when it died, and whether anyone is still on it.
 */
export function Timeline({ trials, onOpenTrial }: { trials: AssessedTrial[]; onOpenTrial: (id: string) => void }) {
  const [hover, setHover] = useState<{ t: AssessedTrial; x: number; y: number } | null>(null);

  const layout = useMemo(() => {
    const dated = trials.map((t) => ({ t, span: trialYearSpan(t) })).filter((x): x is { t: AssessedTrial; span: [number, number] } => x.span !== null);
    if (dated.length === 0) return null;
    const nowY = new Date().getFullYear();
    const minY = Math.min(...dated.map((x) => x.span[0]));
    const maxY = Math.max(nowY, ...dated.map((x) => x.span[1])) + 1;
    const xOf = (y: number) => LEFT + ((y - minY) / (maxY - minY)) * (W - LEFT - RIGHT);

    const lanes = LANES.map((fam) => {
      const items = dated
        .filter((x) => VERDICT_META[x.t.verdict].family === fam)
        .sort((a, b) => a.span[0] - b.span[0] || a.span[1] - b.span[1]);
      const rowEnds: number[] = [];
      const bars: Bar[] = items.map(({ t, span }) => {
        const x0 = xOf(span[0]);
        const x1 = Math.max(x0 + 5, xOf(span[1] + 1) - 1);
        let row = rowEnds.findIndex((end) => end + 2 < x0);
        if (row === -1) {
          row = rowEnds.length;
          rowEnds.push(x1);
        } else rowEnds[row] = x1;
        return { t, x0, x1, row };
      });
      return { fam, bars, rows: rowEnds.length };
    }).filter((l) => l.bars.length > 0);

    const totalRows = lanes.reduce((s, l) => s + l.rows, 0);
    const rowH = Math.max(2.5, Math.min(9, 520 / Math.max(1, totalRows)));
    const gap = rowH > 4 ? 2 : 1;
    let y = 28;
    const placed = lanes.map((l) => {
      const top = y;
      const h = Math.max(22, l.rows * (rowH + gap));
      y += h + 14;
      return { ...l, top, h };
    });
    const ticks: number[] = [];
    const step = maxY - minY > 24 ? 5 : maxY - minY > 10 ? 2 : 1;
    for (let yy = Math.ceil(minY / step) * step; yy <= maxY; yy += step) ticks.push(yy);
    return { placed, height: y, xOf, ticks, rowH, gap, undated: trials.length - dated.length, nowX: xOf(nowY + new Date().getMonth() / 12) };
  }, [trials]);

  if (!layout) return <p className="rounded-2xl border border-line bg-card p-10 text-center text-sm text-muted">No trials with start dates to plot.</p>;

  return (
    <div className="relative rounded-2xl border border-line bg-card p-4 sm:p-5">
      <svg viewBox={`0 0 ${W} ${layout.height}`} className="w-full" role="img" aria-label="Timeline of trials by outcome" onMouseLeave={() => setHover(null)}>
        {layout.ticks.map((y) => (
          <g key={y}>
            <line x1={layout.xOf(y)} x2={layout.xOf(y)} y1={18} y2={layout.height - 6} stroke="var(--line)" strokeWidth={1} />
            <text x={layout.xOf(y)} y={12} textAnchor="middle" fontSize={10} fill="var(--muted)" className="tabular">
              {y}
            </text>
          </g>
        ))}
        <line x1={layout.nowX} x2={layout.nowX} y1={18} y2={layout.height - 6} stroke="var(--ink)" strokeDasharray="2 3" strokeWidth={1} opacity={0.5} />
        {layout.placed.map((lane) => (
          <g key={lane.fam}>
            <circle cx={10} cy={lane.top + 8} r={4} fill={FAMILY_COLOR[lane.fam]} />
            <text x={20} y={lane.top + 11} fontSize={11.5} fontWeight={600} fill="var(--ink)">
              {FAMILY_META[lane.fam].label}
            </text>
            <text x={20} y={lane.top + 25} fontSize={10} fill="var(--muted)" className="tabular">
              {fmt(lane.bars.length)} trials
            </text>
            {lane.bars.map((b) => (
              <rect
                key={b.t.nctId}
                x={b.x0}
                y={lane.top + b.row * (layout.rowH + layout.gap)}
                width={b.x1 - b.x0}
                height={layout.rowH}
                rx={Math.min(3, layout.rowH / 2)}
                fill={VERDICT_COLOR[b.t.verdict]}
                opacity={hover && hover.t.nctId !== b.t.nctId ? 0.45 : 1}
                className="cursor-pointer"
                onMouseEnter={(e) => {
                  const svg = (e.target as SVGElement).ownerSVGElement!.getBoundingClientRect();
                  setHover({ t: b.t, x: ((b.x0 + b.x1) / 2 / W) * svg.width, y: ((lane.top + b.row * (layout.rowH + layout.gap)) / layout.height) * svg.height });
                }}
                onClick={() => onOpenTrial(b.t.nctId)}
              />
            ))}
          </g>
        ))}
      </svg>
      {hover && (
        <div
          className="pointer-events-none absolute z-10 w-72 -translate-x-1/2 -translate-y-full rounded-xl border border-line bg-card p-3 text-xs shadow-xl"
          style={{ left: Math.min(Math.max(hover.x + 20, 150), 9999), top: hover.y + 8 }}
        >
          <div className="mb-1 flex items-center gap-1.5 font-semibold" style={{ color: VERDICT_COLOR[hover.t.verdict] }}>
            {VERDICT_META[hover.t.verdict].label}
          </div>
          <div className="font-medium text-ink">{hover.t.title}</div>
          <div className="mt-1 font-mono text-muted">
            {hover.t.nctId} · {hover.t.startDate?.slice(0, 7)} → {(hover.t.completionDate ?? hover.t.primaryCompletionDate)?.slice(0, 7) ?? "?"}
          </div>
        </div>
      )}
      <p className="mt-3 text-xs text-muted">
        Each bar runs from a trial&rsquo;s start to its (planned or actual) completion. The dashed line marks today. Click a bar for details.
        {layout.undated > 0 && ` ${fmt(layout.undated)} trials without a start date are not shown.`}
      </p>
    </div>
  );
}

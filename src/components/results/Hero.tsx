"use client";

import Link from "next/link";
import { AlertTriangle, ArrowRight, Info } from "lucide-react";
import type { AssessedTrial, Dossier, DrugRole, Verdict } from "@/lib/types";
import { actualParticipants, countVerdicts, familyCounts, groupsByDrug, phaseName, phaseRank, type Headline } from "@/lib/analyze";
import { VERDICT_META, VERDICT_ORDER } from "@/lib/classify/verdict";
import { VerdictBar, VerdictDot } from "../VerdictBar";
import { ROLE_LABEL, fmt } from "../tokens";

const ROLES: DrugRole[] = ["investigational", "background", "comparator", "unmatched"];

const MODE_LABEL: Record<Dossier["mode"], string> = {
  pair: "Drug × disease",
  drug: "Drug landscape",
  condition: "Disease landscape",
  target: "Target landscape",
  target_pair: "Target × disease",
};

export function Hero({
  dossier: d,
  head,
  counted,
  roles,
  setRoles,
  onVerdict,
}: {
  dossier: Dossier;
  head: Headline;
  counted: AssessedTrial[];
  roles: DrugRole[];
  setRoles: (r: DrugRole[]) => void;
  onVerdict: (v: Verdict | Verdict[]) => void;
}) {
  const counts = countVerdicts(counted);
  const fam = familyCounts(counts);
  const roleCounts = Object.fromEntries(ROLES.map((r) => [r, d.trials.filter((t) => t.role === r).length])) as Record<DrugRole, number>;
  const maxPhase = counted.length ? Math.max(...counted.map(phaseRank)) : 0;
  const people = actualParticipants(counted);

  const answerBadge =
    head.answer === "yes"
      ? { text: d.mode === "pair" || d.mode === "target_pair" ? "Tried before" : "Evidence found", color: "var(--v-not-tested)" }
      : head.answer === "not_as_test"
        ? { text: "Not as the tested drug", color: "var(--v-null)" }
        : { text: "No registered trials found", color: "var(--v-silent)" };

  return (
    <section className="rise">
      <div className="mb-4 flex flex-wrap items-center gap-2 text-xs">
        <span className="inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 font-semibold" style={{ background: `color-mix(in oklab, ${answerBadge.color} 16%, transparent)`, color: `color-mix(in oklab, ${answerBadge.color} 75%, var(--ink))` }}>
          <span className="size-1.5 rounded-full" style={{ background: answerBadge.color }} />
          {answerBadge.text}
        </span>
        <span className="text-muted">
          {MODE_LABEL[d.mode]}
          {d.target && (
            <>
              {" "}
              · {d.target.symbol}, {d.target.name}
            </>
          )}
          {d.conditionResolved && d.query.condition && d.conditionResolved.term.toLowerCase() !== d.query.condition.toLowerCase() && <> · matched MeSH “{d.conditionResolved.term}”</>}
        </span>
      </div>

      {d.targetHint && (
        <Link
          href={`/search?${new URLSearchParams({ target: d.targetHint.symbol, ...(d.query.condition ? { condition: d.query.condition } : {}) })}`}
          className="group mb-5 flex items-center gap-3 rounded-xl border border-accent/30 bg-accent/5 px-4 py-3 text-sm text-ink-2 hover:border-accent/60"
        >
          <span>
            <span className="font-medium text-ink">“{d.query.drug}” is a target</span> ({d.targetHint.name}), not a drug, so these are trials that mention it by name.{" "}
            <span className="font-medium text-accent group-hover:underline">See every drug acting on {d.targetHint.symbol}</span>
          </span>
          <ArrowRight size={16} className="ml-auto shrink-0 text-accent" />
        </Link>
      )}

      <h1 className="font-serif text-[clamp(1.9rem,3.6vw,3rem)] leading-[1.1] tracking-tight">{head.title}</h1>

      <ul className="mt-5 max-w-3xl space-y-2 text-[15px] leading-relaxed text-ink-2">
        {head.sentences.map((s, i) => (
          <li key={i} className="flex gap-3">
            <span className="mt-2.5 h-px w-3 shrink-0 bg-line-2" />
            <span>{s}</span>
          </li>
        ))}
      </ul>

      {counted.length > 0 && (
        <div className="mt-8 rounded-2xl border border-line bg-card p-5 sm:p-6">
          <div className="mb-3 flex items-baseline justify-between gap-4">
            <h2 className="text-sm font-medium">How the {fmt(counted.length)} trials ended</h2>
            <span className="text-xs text-muted">Click a segment to filter</span>
          </div>
          <VerdictBar counts={counts} height={18} onSelect={(v) => onVerdict(v)} />
          <div className="mt-4 flex flex-wrap gap-x-4 gap-y-2">
            {VERDICT_ORDER.filter((v) => counts[v] > 0).map((v) => (
              <button key={v} onClick={() => onVerdict(v)} className="group inline-flex items-center gap-1.5 text-xs text-ink-2 hover:text-ink" title={VERDICT_META[v].description}>
                <VerdictDot verdict={v} />
                <span className="group-hover:underline">{VERDICT_META[v].label}</span>
                <span className="tabular text-muted">{fmt(counts[v])}</span>
              </button>
            ))}
          </div>

          <div className="mt-6 grid grid-cols-2 gap-3 sm:grid-cols-4">
            <Stat
              label="Evidence against"
              value={fam.negative}
              hint="Safety stop, futility, null result or superseded"
              color="var(--v-safety)"
              onClick={() => onVerdict(["safety_stop", "efficacy_stop", "null_result", "superseded"])}
            />
            <Stat
              label="Never answered"
              value={fam.untested}
              hint="Stopped for non-scientific reasons. The hypothesis may still be open."
              color="var(--v-not-tested)"
              onClick={() => onVerdict("not_tested")}
            />
            <Stat label="Furthest stage" value={phaseName(maxPhase)} hint="Highest phase of any counted trial" />
            <Stat label="Participants" value={people ? fmt(people) : "–"} hint="Sum of ACTUAL enrollment (estimates excluded)" />
          </div>
        </div>
      )}

      {!groupsByDrug(d) && d.trials.length > 0 && (
        <div className="mt-4 flex flex-wrap items-center gap-2 text-xs text-muted">
          <Info size={13} />
          Counting trials where {d.target ? `a drug acting on ${d.target.symbol}` : (d.drug?.name ?? d.query.drug)} is:
          {ROLES.map((r) =>
            roleCounts[r] ? (
              <label key={r} className={`inline-flex cursor-pointer items-center gap-1.5 rounded-full border px-2.5 py-1 transition ${roles.includes(r) ? "border-ink bg-ink text-paper" : "border-line bg-card text-ink-2 hover:border-line-2"}`}>
                <input
                  type="checkbox"
                  aria-label={`Count trials where it is: ${ROLE_LABEL[r]}`}
                  className="sr-only"
                  checked={roles.includes(r)}
                  onChange={() => setRoles(roles.includes(r) ? roles.filter((x) => x !== r) : [...roles, r])}
                />
                {ROLE_LABEL[r]} <span className="tabular opacity-70">{fmt(roleCounts[r])}</span>
              </label>
            ) : null,
          )}
        </div>
      )}

      {d.warnings.length > 0 && (
        <div className="mt-5 space-y-2">
          {d.warnings.map((w, i) => (
            <p key={i} className="flex gap-2 rounded-xl border px-3 py-2 text-sm text-ink-2" style={{ borderColor: "color-mix(in oklab, var(--v-null) 40%, transparent)", background: "color-mix(in oklab, var(--v-null) 8%, transparent)" }}>
              <AlertTriangle size={15} className="mt-0.5 shrink-0" style={{ color: "var(--v-null)" }} />
              {w}
            </p>
          ))}
        </div>
      )}
    </section>
  );
}

function Stat({ label, value, hint, color, onClick }: { label: string; value: number | string; hint: string; color?: string; onClick?: () => void }) {
  const Comp = onClick ? "button" : "div";
  return (
    <Comp onClick={onClick} title={hint} className={`rounded-xl border border-line bg-paper p-3 text-left ${onClick ? "transition hover:border-line-2 hover:shadow-sm" : ""}`}>
      <div className="flex items-center gap-1.5 text-xs text-muted">
        {color && <span className="size-1.5 rounded-full" style={{ background: color }} />}
        {label}
      </div>
      <div className="tabular mt-1 font-serif text-3xl leading-none">{typeof value === "number" ? fmt(value) : value}</div>
    </Comp>
  );
}

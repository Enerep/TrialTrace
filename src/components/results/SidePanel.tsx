"use client";

import { useState } from "react";
import { ArrowUpRight, Crosshair, EyeOff, FlaskConical, Receipt } from "lucide-react";
import type { Dossier } from "@/lib/types";
import { chemblUrl, openTargetsDrugUrl, openTargetsTargetUrl } from "@/lib/links";
import { fmt } from "../tokens";

export function SidePanel({ dossier: d }: { dossier: Dossier }) {
  return (
    <aside className="space-y-4">
      {d.drug && <DrugCard dossier={d} />}
      {d.target && <TargetCard dossier={d} />}
      <CoverageReceipt dossier={d} />
      <BlindSpots dossier={d} />
    </aside>
  );
}

function Card({ icon, title, children }: { icon: React.ReactNode; title: string; children: React.ReactNode }) {
  return (
    <section className="rounded-2xl border border-line bg-card p-5">
      <h2 className="mb-3 flex items-center gap-2 text-sm font-medium">
        {icon}
        {title}
      </h2>
      {children}
    </section>
  );
}

function DrugCard({ dossier: d }: { dossier: Dossier }) {
  const drug = d.drug!;
  const [showSyn, setShowSyn] = useState(false);
  return (
    <Card icon={<FlaskConical size={15} className="text-muted" />} title={drug.name}>
      <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1.5 text-sm">
        <dt className="text-muted">ChEMBL</dt>
        <dd className="flex flex-wrap items-baseline gap-x-3">
          <a href={chemblUrl(drug.chemblId!)} target="_blank" rel="noreferrer" className="inline-flex items-center gap-0.5 font-mono text-xs underline decoration-line-2 underline-offset-2 hover:text-accent">
            {drug.chemblId} <ArrowUpRight size={11} />
          </a>
          {drug.source === "Open Targets" && (
            <a href={openTargetsDrugUrl(drug.chemblId!)} target="_blank" rel="noreferrer" className="inline-flex items-center gap-0.5 text-xs text-muted underline decoration-line-2 underline-offset-2 hover:text-ink">
              Open Targets <ArrowUpRight size={11} />
            </a>
          )}
        </dd>
        <dt className="text-muted">Status</dt>
        <dd>
          {drug.maxPhase === 4 ? "Approved" : drug.maxPhase != null ? `Max phase ${drug.maxPhase}` : "Unknown"}
          {drug.firstApproval ? <span className="text-muted"> · since {drug.firstApproval}</span> : null}
        </dd>
        {drug.mechanisms.length > 0 && (
          <>
            <dt className="text-muted">Mechanism</dt>
            <dd className="text-ink-2">{drug.mechanisms.map((m) => m.action).join("; ")}</dd>
          </>
        )}
      </dl>
      {drug.relatedForms.length > 0 && (
        <p className="mt-3 text-xs leading-relaxed text-muted">
          Includes approved forms recorded separately:{" "}
          {drug.relatedForms.map((f, i) => (
            <span key={f.chemblId}>
              {i > 0 && ", "}
              <a href={chemblUrl(f.chemblId)} target="_blank" rel="noreferrer" className="underline decoration-line-2 underline-offset-2 hover:text-ink">
                {f.name}
              </a>
            </span>
          ))}
          .
        </p>
      )}
      <div className="mt-4">
        <div className="mb-1.5 text-xs text-muted">Approved indications ({drug.source}, incl. phase 4)</div>
        {drug.approvedIndications.length ? (
          <div className="flex flex-wrap gap-1">
            {drug.approvedIndications.map((m) => (
              <span key={m.id} className="rounded-md bg-paper-2 px-2 py-0.5 text-xs text-ink-2" title={m.id}>
                {m.term}
              </span>
            ))}
          </div>
        ) : (
          <p className="text-xs text-muted">None recorded.</p>
        )}
      </div>
      <button onClick={() => setShowSyn((s) => !s)} className="mt-4 text-xs text-muted underline decoration-line-2 underline-offset-2 hover:text-ink">
        {showSyn ? "Hide" : "Show"} {fmt(drug.synonyms.length)} names matched in trial records
      </button>
      {showSyn && <p className="mt-2 max-h-40 overflow-auto text-xs leading-relaxed text-ink-2">{drug.synonyms.join(" · ")}</p>}
    </Card>
  );
}

/** The target and every drug searched for it, with how many counted trials tested each. */
function TargetCard({ dossier: d }: { dossier: Dossier }) {
  const target = d.target!;
  const [all, setAll] = useState(false);
  const tested = new Map<string, number>();
  for (const t of d.trials) for (const x of t.drugs) if (x.role === "investigational") tested.set(x.key, (tested.get(x.key) ?? 0) + 1);
  const shown = all ? target.drugs : target.drugs.slice(0, 8);
  return (
    <Card icon={<Crosshair size={15} className="text-muted" />} title={`Target: ${target.symbol}`}>
      <p className="text-sm text-ink-2">{target.name}</p>
      <a
        href={openTargetsTargetUrl(target.id)}
        target="_blank"
        rel="noreferrer"
        className="mt-1 inline-flex items-center gap-0.5 font-mono text-xs text-muted underline decoration-line-2 underline-offset-2 hover:text-accent"
      >
        {target.id} <ArrowUpRight size={11} />
      </a>
      <div className="mb-1.5 mt-4 text-xs text-muted">
        {fmt(target.drugs.length)} drugs acting on it ({target.source}), with trials where each is the tested drug
      </div>
      <ul className="space-y-1 text-sm">
        {shown.map((x) => (
          <li key={x.chemblId} className="flex items-baseline gap-2">
            <a href={chemblUrl(x.chemblId)} target="_blank" rel="noreferrer" className="truncate hover:text-accent" title={x.mechanism ?? undefined}>
              {x.name}
            </a>
            <span className="shrink-0 text-xs text-muted">
              {x.maxPhase === 4 ? "approved" : x.maxPhase != null ? `phase ${x.maxPhase}` : "phase ?"}
              {x.action ? ` · ${x.action}` : ""}
            </span>
            <span className="tabular ml-auto shrink-0 text-xs text-ink-2">{fmt(tested.get(x.chemblId) ?? 0)}</span>
          </li>
        ))}
      </ul>
      {target.drugs.length > shown.length || all ? (
        <button onClick={() => setAll((a) => !a)} className="mt-3 text-xs text-muted underline decoration-line-2 underline-offset-2 hover:text-ink">
          {all ? "Show fewer" : `Show all ${fmt(target.drugs.length)}`}
        </button>
      ) : null}
    </Card>
  );
}

function CoverageReceipt({ dossier: d }: { dossier: Dossier }) {
  return (
    <Card icon={<Receipt size={15} className="text-muted" />} title="Coverage receipt">
      <ul className="space-y-3 text-sm">
        {d.coverage.map((c) => (
          <li key={c.source} className="border-b border-dashed border-line pb-3 last:border-0 last:pb-0">
            <div className="flex items-baseline justify-between gap-2">
              <span className="font-medium">{c.source}</span>
              <span className="tabular text-xs text-muted">
                {fmt(c.retrieved)}
                {c.totalAvailable != null && c.totalAvailable !== c.retrieved ? ` / ${fmt(c.totalAvailable)}` : ""}
              </span>
            </div>
            <p className="mt-0.5 text-xs leading-relaxed text-muted">{c.searched}</p>
            {c.truncated && c.note && <p className="mt-1 text-xs leading-relaxed" style={{ color: "var(--v-efficacy)" }}>{c.note}</p>}
          </li>
        ))}
      </ul>
      <dl className="mt-4 grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 border-t border-line pt-3 font-mono text-[11px] text-muted">
        <dt>registry data</dt>
        <dd className="text-ink-2">{d.registryVersion ? d.registryVersion.slice(0, 10) : "n/a"}</dd>
        <dt>generated</dt>
        <dd className="text-ink-2">{d.generatedAt.slice(0, 16).replace("T", " ")} UTC</dd>
        <dt>classifier</dt>
        <dd className="text-ink-2">{d.classifierVersion}</dd>
      </dl>
    </Card>
  );
}

function BlindSpots({ dossier: d }: { dossier: Dossier }) {
  return (
    <Card icon={<EyeOff size={15} className="text-muted" />} title="Not searched here">
      <p className="mb-3 text-xs leading-relaxed text-muted">If something isn&rsquo;t found here, that doesn&rsquo;t mean it was never tried. Check these before concluding a hypothesis is new:</p>
      <ul className="space-y-2.5">
        {d.blindSpots.map((b) => (
          <li key={b.label} className="text-sm">
            {b.url ? (
              <a href={b.url} target="_blank" rel="noreferrer" className="group inline-flex items-start gap-1 font-medium hover:text-accent">
                {b.label}
                <ArrowUpRight size={13} className="mt-1 shrink-0 text-muted group-hover:text-accent" />
              </a>
            ) : (
              <span className="font-medium">{b.label}</span>
            )}
            <p className="text-xs leading-relaxed text-muted">{b.why}</p>
          </li>
        ))}
      </ul>
    </Card>
  );
}

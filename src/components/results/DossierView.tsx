"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import type { AssessedTrial, Dossier, DrugRole, Verdict } from "@/lib/types";
import { buildGroups, countedTrials, groupsByDrug, headline, type Group } from "@/lib/analyze";
import { Hero } from "./Hero";
import { SidePanel } from "./SidePanel";
import { Landscape } from "./Landscape";
import { Timeline } from "./Timeline";
import { TrialList, type TrialFilters, DEFAULT_FILTERS } from "./TrialList";
import { TrialDrawer } from "./TrialDrawer";
import { ExportMenu } from "./ExportMenu";
import { fmt } from "../tokens";

type Tab = "landscape" | "timeline" | "trials";

export function DossierView({ dossier: d }: { dossier: Dossier }) {
  const [roles, setRoles] = useState<DrugRole[]>(["investigational"]);
  const [tab, setTab] = useState<Tab>(() => initialTab(d));
  const [filters, setFilters] = useState<TrialFilters>(DEFAULT_FILTERS);
  const [group, setGroup] = useState<Group | null>(null);
  const [openId, setOpenId] = useState<string | null>(null);

  const counted = useMemo(() => countedTrials(d, { roles }), [d, roles]);
  const groups = useMemo(() => buildGroups(d, counted), [d, counted]);
  const head = useMemo(() => headline(d, { roles }), [d, roles]);
  const byId = useMemo(() => new Map(d.trials.map((t) => [t.nctId, t])), [d]);
  const open = openId ? (byId.get(openId) ?? null) : null;

  // Keep the tab in the URL hash so links are shareable, without refetching.
  useEffect(() => {
    history.replaceState(null, "", `${window.location.pathname}${window.location.search}#${tab}`);
  }, [tab]);

  const showVerdict = useCallback((v: Verdict | Verdict[]) => {
    setFilters((f) => ({ ...f, verdicts: Array.isArray(v) ? v : f.verdicts.length === 1 && f.verdicts[0] === v ? [] : [v] }));
    setTab("trials");
    requestAnimationFrame(() => document.getElementById("tabs")?.scrollIntoView({ behavior: "smooth", block: "start" }));
  }, []);

  const showGroup = useCallback((g: Group | null) => {
    setGroup(g);
    setTab("trials");
    requestAnimationFrame(() => document.getElementById("tabs")?.scrollIntoView({ behavior: "smooth", block: "start" }));
  }, []);

  const listTrials: AssessedTrial[] = group ? group.trials : counted;
  const hasLandscape = d.mode !== "pair";

  return (
    <div className="mx-auto max-w-7xl px-4 py-8 sm:px-6 sm:py-10">
      <div className="grid gap-8 lg:grid-cols-[minmax(0,1fr)_320px] xl:grid-cols-[minmax(0,1fr)_340px]">
        <div className="min-w-0">
          <Hero dossier={d} head={head} counted={counted} roles={roles} setRoles={setRoles} onVerdict={showVerdict} />

          <div id="tabs" className="no-print sticky top-14 z-20 mt-10 scroll-mt-14 border-b border-line bg-paper/90 backdrop-blur-md">
            <div className="flex items-center gap-1">
              {(hasLandscape ? (["landscape", "timeline", "trials"] as Tab[]) : (["trials", "timeline"] as Tab[])).map((t) => (
                <button
                  key={t}
                  onClick={() => setTab(t)}
                  className={`relative px-3 py-3 text-sm font-medium transition ${tab === t ? "text-ink" : "text-muted hover:text-ink"}`}
                  aria-current={tab === t}
                >
                  {t === "landscape" ? (groupsByDrug(d) ? `Drugs tried (${fmt(groups.length)})` : `Indications (${fmt(groups.length)})`) : t === "timeline" ? "Timeline" : `Trials (${fmt(listTrials.length)})`}
                  {tab === t && <span className="absolute inset-x-2 -bottom-px h-0.5 rounded-full bg-ink" />}
                </button>
              ))}
              <div className="ml-auto">
                <ExportMenu dossier={d} roles={roles} />
              </div>
            </div>
          </div>

          <div className="mt-6">
            {tab === "landscape" && hasLandscape && <Landscape dossier={d} groups={groups} onOpenGroup={showGroup} onOpenTrial={setOpenId} />}
            {tab === "timeline" && <Timeline trials={counted} onOpenTrial={setOpenId} />}
            {tab === "trials" && (
              <TrialList
                dossier={d}
                trials={listTrials}
                group={group}
                clearGroup={() => setGroup(null)}
                filters={filters}
                setFilters={setFilters}
                onOpenTrial={setOpenId}
              />
            )}
          </div>
        </div>

        <div className="lg:sticky lg:top-20 lg:max-h-[calc(100vh-6rem)] lg:self-start lg:overflow-y-auto lg:pb-4 [scrollbar-width:thin]">
          <SidePanel dossier={d} />
        </div>
      </div>

      <TrialDrawer trial={open} dossier={d} onClose={() => setOpenId(null)} />
    </div>
  );
}

function initialTab(d: Dossier): Tab {
  const h = typeof window === "undefined" ? "" : window.location.hash.replace("#", "");
  if (h === "timeline" || h === "trials" || (h === "landscape" && d.mode !== "pair")) return h;
  return d.mode === "pair" ? "trials" : "landscape";
}

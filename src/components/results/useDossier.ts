"use client";

import { useEffect, useState } from "react";
import type { Dossier, ProgressEvent } from "@/lib/types";

export interface Step {
  step: string;
  detail?: string;
}

export type DossierState =
  | { status: "loading"; steps: Step[] }
  | { status: "done"; steps: Step[]; dossier: Dossier }
  | { status: "error"; steps: Step[]; message: string };

/** Streams /api/dossier (NDJSON) and exposes live progress plus the final dossier. */
export function useDossier(drug: string | null, condition: string | null): DossierState {
  const [state, setState] = useState<DossierState>({ status: "loading", steps: [] });

  useEffect(() => {
    const ctrl = new AbortController();
    const steps: Step[] = [];
    // Reset happens via `key` on the consumer; this effect only streams.
    (async () => {
      try {
        const p = new URLSearchParams();
        if (drug) p.set("drug", drug);
        if (condition) p.set("condition", condition);
        const res = await fetch(`/api/dossier?${p}`, { signal: ctrl.signal });
        if (!res.ok || !res.body) throw new Error(`Server responded ${res.status}`);
        const reader = res.body.getReader();
        const decoder = new TextDecoder();
        let buf = "";
        for (;;) {
          const { value, done } = await reader.read();
          if (done) break;
          buf += decoder.decode(value, { stream: true });
          let nl: number;
          while ((nl = buf.indexOf("\n")) >= 0) {
            const line = buf.slice(0, nl).trim();
            buf = buf.slice(nl + 1);
            if (!line) continue;
            const ev = JSON.parse(line) as ProgressEvent;
            if (ev.type === "progress") {
              const last = steps[steps.length - 1];
              if (last && last.step === ev.step) last.detail = ev.detail;
              else steps.push({ step: ev.step, detail: ev.detail });
              setState({ status: "loading", steps: [...steps] });
            } else if (ev.type === "result") {
              setState({ status: "done", steps: [...steps], dossier: ev.dossier });
            } else {
              setState({ status: "error", steps: [...steps], message: ev.message });
            }
          }
        }
      } catch (e) {
        if ((e as Error).name === "AbortError") return;
        setState({ status: "error", steps: [...steps], message: (e as Error).message });
      }
    })();
    return () => ctrl.abort();
  }, [drug, condition]);

  return state;
}

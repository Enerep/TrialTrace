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
  | { status: "error"; steps: Step[]; message: string; retryable: boolean; candidates: { symbol: string; name: string }[] };

/** Streams /api/dossier (NDJSON) and exposes live progress, then the dossier (a preview, replaced by the final one). */
export function useDossier({ drug, target, condition }: { drug: string | null; target: string | null; condition: string | null }): DossierState {
  const [state, setState] = useState<DossierState>({ status: "loading", steps: [] });

  useEffect(() => {
    const ctrl = new AbortController();
    const steps: Step[] = [];
    let shown = false; // a result is on screen: later progress must not hide it
    // Reset happens via `key` on the consumer; this effect only streams.
    (async () => {
      try {
        const p = new URLSearchParams();
        if (drug) p.set("drug", drug);
        if (target) p.set("target", target);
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
              if (shown) continue;
              const last = steps[steps.length - 1];
              if (last && last.step === ev.step) last.detail = ev.detail;
              else steps.push({ step: ev.step, detail: ev.detail });
              setState({ status: "loading", steps: [...steps] });
            } else if (ev.type === "result") {
              // The first result may be a preview; a second one replaces it.
              shown = true;
              setState({ status: "done", steps: [...steps], dossier: ev.dossier });
            } else {
              setState({ status: "error", steps: [...steps], message: ev.message, retryable: ev.retryable, candidates: ev.candidates ?? [] });
            }
          }
        }
      } catch (e) {
        if ((e as Error).name === "AbortError") return;
        setState({ status: "error", steps: [...steps], message: (e as Error).message, retryable: true, candidates: [] });
      }
    })();
    return () => ctrl.abort();
  }, [drug, target, condition]);

  return state;
}

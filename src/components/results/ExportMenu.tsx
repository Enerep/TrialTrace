"use client";

import { useEffect, useRef, useState } from "react";
import { BookMarked, Braces, Check, Download, FileText, Link2, Printer, Sheet } from "lucide-react";
import type { Dossier, DrugRole } from "@/lib/types";
import { download, exportBaseName, toCsv, toMarkdown, toRis } from "@/lib/export";

export function ExportMenu({ dossier: d, roles }: { dossier: Dossier; roles: DrugRole[] }) {
  const [open, setOpen] = useState(false);
  const [copied, setCopied] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const base = exportBaseName(d);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => !ref.current?.contains(e.target as Node) && setOpen(false);
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    window.addEventListener("mousedown", onDown);
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("mousedown", onDown);
      window.removeEventListener("keydown", onKey);
    };
  }, [open]);

  const items = [
    { icon: FileText, label: "Report (Markdown)", hint: "Summary, tables, citations, method", run: () => download(`${base}.md`, toMarkdown(d, roles), "text/markdown") },
    { icon: Sheet, label: "All trials (CSV)", hint: "One row per trial, every field", run: () => download(`${base}.csv`, toCsv(d), "text/csv") },
    { icon: BookMarked, label: "Citations (RIS)", hint: "Zotero, EndNote, Mendeley", run: () => download(`${base}.ris`, toRis(d, roles), "application/x-research-info-systems") },
    { icon: Braces, label: "Full dossier (JSON)", hint: "Machine-readable, with provenance", run: () => download(`${base}.json`, JSON.stringify(d, null, 2), "application/json") },
    { icon: Printer, label: "Print / save as PDF", hint: "Uses a print-optimised layout", run: () => window.print() },
  ];

  return (
    <div ref={ref} className="relative">
      <div className="flex items-center gap-1">
        <button
          onClick={() => {
            navigator.clipboard.writeText(window.location.href).then(() => {
              setCopied(true);
              setTimeout(() => setCopied(false), 1400);
            });
          }}
          className="inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-sm text-ink-2 hover:bg-paper-2 hover:text-ink"
          title="Copy a shareable link"
        >
          {copied ? <Check size={15} /> : <Link2 size={15} />}
          <span className="hidden sm:inline">{copied ? "Copied" : "Share"}</span>
        </button>
        <button onClick={() => setOpen((o) => !o)} aria-expanded={open} className="inline-flex items-center gap-1.5 rounded-lg bg-ink px-3 py-1.5 text-sm font-medium text-paper hover:opacity-90">
          <Download size={15} /> Export
        </button>
      </div>
      {open && (
        <div className="rise absolute right-0 z-40 mt-2 w-72 overflow-hidden rounded-xl border border-line bg-card p-1 shadow-xl">
          {items.map(({ icon: Icon, label, hint, run }) => (
            <button
              key={label}
              onClick={() => {
                run();
                setOpen(false);
              }}
              className="flex w-full items-start gap-3 rounded-lg px-3 py-2.5 text-left hover:bg-paper-2"
            >
              <Icon size={16} className="mt-0.5 text-muted" />
              <span>
                <span className="block text-sm font-medium">{label}</span>
                <span className="block text-xs text-muted">{hint}</span>
              </span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

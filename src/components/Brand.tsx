import Link from "next/link";

/** A trace line that ends in a question: the logo. */
export function LogoMark({ size = 22, animated = false }: { size?: number; animated?: boolean }) {
  return (
    <svg width={size} height={size} viewBox="0 0 32 32" aria-hidden="true" className="shrink-0">
      <rect x="1" y="1" width="30" height="30" rx="8" fill="var(--ink)" />
      <path
        d="M5 20 H10 L13 9 L17 24 L20 14 H27"
        fill="none"
        stroke="var(--paper)"
        strokeWidth="2.4"
        strokeLinecap="round"
        strokeLinejoin="round"
        className={animated ? "trace-line" : undefined}
      />
      <circle cx="27" cy="14" r="2.4" fill="var(--v-not-tested)" />
    </svg>
  );
}

export function SiteHeader({ children }: { children?: React.ReactNode }) {
  return (
    <header className="no-print sticky top-0 z-30 border-b border-line/80 bg-paper/85 backdrop-blur-md">
      <div className="mx-auto flex h-14 max-w-7xl items-center gap-4 px-4 sm:px-6">
        <Link href="/" className="flex items-center gap-2 font-medium tracking-tight" aria-label="TrialTrace home">
          <LogoMark />
          <span className="hidden sm:inline">TrialTrace</span>
        </Link>
        <div className="min-w-0 flex-1">{children}</div>
        <nav className={`items-center gap-1 text-sm text-ink-2 ${children ? "hidden md:flex" : "flex"}`}>
          <Link href="/methodology" className="rounded-md px-2.5 py-1.5 hover:bg-paper-2 hover:text-ink">
            Methodology
          </Link>
          <a href="https://github.com/Enerep/TrialTrace" className="rounded-md px-2.5 py-1.5 hover:bg-paper-2 hover:text-ink" target="_blank" rel="noreferrer">
            GitHub
          </a>
        </nav>
      </div>
    </header>
  );
}

export function SiteFooter() {
  return (
    <footer className="no-print mt-auto border-t border-line">
      <div className="mx-auto grid max-w-7xl gap-6 px-4 py-10 text-sm text-muted sm:grid-cols-3 sm:px-6">
        <div className="space-y-2">
          <div className="flex items-center gap-2 text-ink">
            <LogoMark size={18} /> TrialTrace
          </div>
          <p>Open-source, MIT licensed. For research only, not for clinical decisions.</p>
        </div>
        <div className="space-y-1.5">
          <div className="font-medium text-ink">Data</div>
          <p>
            <a className="underline decoration-line-2 underline-offset-2 hover:text-ink" href="https://clinicaltrials.gov/data-api/about-api" target="_blank" rel="noreferrer">
              ClinicalTrials.gov
            </a>{" "}
            (U.S. NLM, public domain) ·{" "}
            <a className="underline decoration-line-2 underline-offset-2 hover:text-ink" href="https://platform.opentargets.org/" target="_blank" rel="noreferrer">
              Open Targets
            </a>{" "}
            and{" "}
            <a className="underline decoration-line-2 underline-offset-2 hover:text-ink" href="https://www.ebi.ac.uk/chembl/" target="_blank" rel="noreferrer">
              ChEMBL
            </a>{" "}
            (EMBL-EBI, CC BY-SA 3.0) ·{" "}
            <a className="underline decoration-line-2 underline-offset-2 hover:text-ink" href="https://pubmed.ncbi.nlm.nih.gov/" target="_blank" rel="noreferrer">
              PubMed
            </a>{" "}
            and MeSH (NLM)
          </p>
        </div>
        <div className="space-y-1.5">
          <div className="font-medium text-ink">Principles</div>
          <p>No AI-written claims. Every number links to a source record, and every gap in coverage is stated.</p>
        </div>
      </div>
    </footer>
  );
}

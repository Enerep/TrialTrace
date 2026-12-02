import type { Metadata } from "next";
import { Suspense } from "react";
import { SiteFooter } from "@/components/Brand";
import { ResultsPage } from "@/components/results/ResultsPage";

// Static metadata keeps the page shell prefetchable; the client sets a query-specific title.
export const metadata: Metadata = { title: "Search", robots: { index: false } };

export default function SearchPage() {
  return (
    <>
      <Suspense fallback={<div className="min-h-screen" />}>
        <ResultsPage />
      </Suspense>
      <SiteFooter />
    </>
  );
}

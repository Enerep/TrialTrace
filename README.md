# TrialTrace

**Has this drug repurposing idea already been tried?**

TrialTrace takes a drug, a disease, or both, and builds an evidence dossier from every registered interventional trial: what was tested, how far it got, how each trial ended, and why. The aim is to stop people re-running experiments that already failed, and to surface the ones that never got a fair answer.

> **Research use only.** TrialTrace summarises public registry records. It is not medical advice and must not be used for clinical decisions.

## Why it exists

The registries already hold most of this information, but getting at it is slow. A search for "metformin" on ClinicalTrials.gov returns thousands of records. In many of them metformin is background therapy, and the stop reasons are free text. To learn whether a hypothesis was actually tested, you have to open each record.

TrialTrace does that reading for you, with deterministic rules you can audit:

- **Failure is evidence.** It separates *evidence against* (safety stops, futility, null primary results, trials superseded by outside evidence) from *never answered* (stopped for recruitment, funding, business or logistics reasons). A trial abandoned for lack of funding says nothing about the drug.
- **Is the drug really being tested?** Each trial's arms decide the drug's role: tested drug, background therapy, active comparator, or only mentioned. By default only the tested-drug trials are counted.
- **Is it repurposing?** Each trial's condition is compared with the drug's approved indications (ChEMBL) through the MeSH hierarchy. The result is *approved*, *subtype of approved* or *off-label*.
- **No AI-written claims.** Every label comes from a published rule and links to the record that produced it. The stop-reason classifier highlights the exact words it matched. The same input always gives the same output.
- **Coverage is stated.** Every dossier includes a receipt: which sources were searched, how many records were retrieved and the registry's data timestamp. It also links to the places TrialTrace cannot see.

## Features

- A single search box: a drug and a disease, a drug alone (where it was tried), or a disease alone (which drugs were tried for it).
- Results stream in live, in about 1–8 seconds depending on the query size.
- A plain-language headline, an outcome bar and key numbers. Click any part to filter.
- **Landscape view**: trials grouped by disease (or by drug), with approval status, outcome mix, furthest phase, participant counts and years.
- **Timeline view**: every trial on a timeline, grouped by outcome.
- **Trial list** with filters (outcome, phase, off-label only, has results), plus a detail drawer for each trial that explains why it got its label.
- Exports to Markdown, CSV, RIS (for reference managers) and JSON, plus a print view. The Markdown and JSON reports record the generation time, the registry's data timestamp and the classifier version.
- Shareable URLs, keyboard shortcuts (`/` to search, `Esc` to close), light and dark themes, and mobile layouts.

## How it works

```
query ──► ChEMBL: identity, salts, approved indications, mechanism
      └─► ClinicalTrials.gov API v2: interventional trials (with synonym expansion)
                │
                ▼
     role detection (arms + interventions)
     approval relation (MeSH lineage)
     stop-reason classifier (regex rules, negation-aware, multi-label)
     posted primary results (p-values; NI/equivalence not interpreted)
                │
                ▼
     outcome per trial ──► dossier (streamed as NDJSON) ──► analysis in the browser
```

Each trial gets one of 12 outcomes. These are grouped into six families: evidence against, never answered, signal, read the paper, unknown, and ongoing. The full rules, and their limitations, are in the app at **`/methodology`**. That page is built from the same constants the code uses, so it cannot drift out of date.

The classifier is pure TypeScript in [`src/lib/classify`](src/lib/classify). It is unit-tested against a gold set of real "why stopped" texts from the registry.

## Data sources and licences

| Source | Used for | Licence |
| --- | --- | --- |
| [ClinicalTrials.gov API v2](https://clinicaltrials.gov/data-api/api) (U.S. NLM) | Trials, arms, stop reasons, posted results, linked PubMed IDs | Public domain |
| [ChEMBL](https://www.ebi.ac.uk/chembl/) (EMBL-EBI) | Drug identity, salts, approved indications, mechanisms | CC BY-SA 3.0 (queried live, with attribution; no derived database is redistributed) |
| [MeSH](https://www.nlm.nih.gov/mesh/) (U.S. NLM) | Condition codes, hierarchy, therapeutic areas | NLM terms |

All of these sources are public and need no API key.

**What it cannot see:** trials registered only outside ClinicalTrials.gov (EU CTR/CTIS, ChiCTR, CTRI, ISRCTN…), unregistered studies, results that appear only in papers that never cite the NCT number, and preclinical work. Each dossier links out to search these.

## Running locally

Requires Node.js 20.9 or newer.

```bash
git clone https://github.com/Enerep/TrialTrace.git
cd TrialTrace
npm install
npm run dev
```

Then open http://localhost:3000.

No environment variables are required. The optional ones are documented in [`.env.example`](.env.example). For local use, copy it to `.env.local`, which is gitignored.

| Script | What it does |
| --- | --- |
| `npm run dev` | Development server |
| `npm run build` / `npm start` | Production build and server |
| `npm test` | Unit tests (classifier, verdict rules, role detection, p-value parsing) |
| `npm run typecheck` | TypeScript check |
| `npm run lint` | ESLint |

## Project layout

```
src/
  app/                  Next.js App Router pages and API routes
    api/dossier/        Streams a dossier as NDJSON
    api/suggest/        Autocomplete (proxies the registry's suggest endpoint)
    methodology/        Rules and limitations, generated from code constants
    search/             Results page
  components/           UI (search sentence, outcome bar, results views)
  lib/
    classify/           Stop reasons, outcomes, drug role, therapeutic area (+ tests)
    sources/            ClinicalTrials.gov and ChEMBL clients
    dossier.ts          Orchestration: search → classify → assemble
    analyze.ts          Pure client-side grouping and headline
    export.ts           Markdown / CSV / RIS exports
```

## Deploying

TrialTrace is a standard Next.js app and deploys to any Node host, including Vercel. Set any optional environment variables in your host's settings. Never commit them; `.env*` files are gitignored except `.env.example`.

## Contributing

The most valuable contributions are corrections to classifications. If a trial is labelled wrongly:

1. Add its "why stopped" text and the label you expect to the gold set in [`src/lib/classify/stopReasons.test.ts`](src/lib/classify/stopReasons.test.ts).
2. Adjust the rules until `npm test` passes.
3. Bump `CLASSIFIER_VERSION` if the change alters any existing output.

## Roadmap

- Evaluate the stop-reason classifier against the Open Targets stop-reason dataset and publish accuracy.
- More registries: EU CTR/CTIS and WHO ICTRP.
- PubMed search for trials whose papers don't cite the NCT number.
- Search by target or mechanism ("everything tried that hits this target").
- Daily snapshots, so dossiers can be reproduced exactly and comparisons are faster.

## Licence

[MIT](LICENSE). Data remains under its sources' licences (see above).

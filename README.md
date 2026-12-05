# TrialTrace

**Has this drug repurposing idea already been tried?**

TrialTrace takes a drug (or a drug target), a disease, or both, and builds an evidence dossier from every registered interventional trial: what was tested, how far it got, how each trial ended, and why. The aim is to stop people re-running experiments that already failed, and to surface the ones that never got a fair answer.

> **Research use only.** TrialTrace summarises public registry records. It is not medical advice and must not be used for clinical decisions.

## Why it exists

The registries already hold most of this information, but getting at it is slow. A search for "metformin" on ClinicalTrials.gov returns thousands of records. In many of them metformin is background therapy, and the stop reasons are free text. To learn whether a hypothesis was actually tested, you have to open each record.

TrialTrace does that reading for you, with deterministic rules you can audit:

- **Failure is evidence.** It separates *evidence against* (safety stops, futility, null primary results, trials superseded by outside evidence) from *never answered* (stopped for recruitment, funding, business or logistics reasons). A trial abandoned for lack of funding says nothing about the drug.
- **Is the drug really being tested?** Each trial's arms decide the drug's role: tested drug, background therapy, active comparator, or only mentioned. By default only the tested-drug trials are counted.
- **Is it repurposing?** Each trial's condition is compared with the drug's approved indications (Open Targets, serving ChEMBL's drug records) through the MeSH hierarchy. The result is *approved*, *subtype of approved* or *off-label*.
- **No AI-written claims.** Every label comes from a published rule and links to the record that produced it. The stop-reason classifier highlights the exact words it matched. The same input always gives the same output.
- **Coverage is stated.** Every dossier includes a receipt: which sources were searched, how many records were retrieved and the registry's data timestamp. It also links to the places TrialTrace cannot see.

## Features

- A single search box: a drug and a disease, a drug alone (where it was tried), or a disease alone (which drugs were tried for it).
- **Search by target.** Type a gene or protein such as `PCSK9` or `GLP1R` instead of a drug, and the dossier covers every drug Open Targets lists as acting on it: where they were tried, or (with a disease) which of them were tried for it. Ambiguous names like "AMPK" offer the targets they could mean.
- Results stream in live, in about 1–8 seconds depending on the query size.
- A plain-language headline, an outcome bar and key numbers. Click any part to filter.
- **Landscape view**: trials grouped by disease (or by drug), with approval status, outcome mix, furthest phase, participant counts and years.
- **Timeline view**: every trial on a timeline, grouped by outcome.
- **Papers the registry doesn't link.** For completed or lapsed trials with no results and no linked paper, TrialTrace searches PubMed for papers that cite the trial's NCT number. They arrive about a second after the rest and are marked "Found in PubMed".
- **Trial list** with filters (outcome, phase, off-label only, has results), plus a detail drawer for each trial that explains why it got its label.
- Exports to Markdown, CSV, RIS (for reference managers) and JSON, plus a print view. The Markdown and JSON reports record the generation time, the registry's data timestamp and the classifier version.
- Shareable URLs, keyboard shortcuts (`/` to search, `Esc` to close), light and dark themes, and mobile layouts.

## How it works

```
query ──► Open Targets (ChEMBL as backup): identity, salts, approved indications, mechanism
      │     (a target: every drug acting on it, each with its synonyms and approvals)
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
                │
                ▼
     silent or lapsed trials ──► PubMed: papers citing the NCT number ──► updated dossier
```

Each trial gets one of 12 outcomes. These are grouped into six families: evidence against, never answered, signal, read the paper, unknown, and ongoing. The full rules, and their limitations, are in the app at **`/methodology`**. That page is built from the same constants the code uses, so it cannot drift out of date.

The classifier is pure TypeScript in [`src/lib/classify`](src/lib/classify). It is unit-tested against a gold set of real "why stopped" texts from the registry.

### How accurate is it?

The stop-reason rules are measured against the [Open Targets clinical trial stop reasons dataset](https://huggingface.co/datasets/opentargets/clinical_trial_reason_to_stop): 3,747 registry texts labelled by experts (Apache-2.0). The texts are split in half by a fixed hash. Rules are tuned on one half only; results are reported on the other half. On those held-out texts, classifier `stop-reasons/2.1.0`:

- puts **83%** of stops in the right outcome family (evidence against, signal or never answered);
- calls **9%** of failed trials "never answered" (the costly error);
- calls **1.7%** of non-scientific stops "evidence against".

The full tables, what the errors look like, and every version scored on the held-out half are on the Methodology page. Reproduce with `npm run eval`.

Drug identities and approvals come from Open Targets, which answers in a second or two, with ChEMBL's own API as the backup. They are cached for a day. Searches stop waiting for drug data after a few seconds and say so, so an outage costs approval labels, never the answer.

## Data sources and licences

| Source | Used for | Licence |
| --- | --- | --- |
| [ClinicalTrials.gov API v2](https://clinicaltrials.gov/data-api/api) (U.S. NLM) | Trials, arms, stop reasons, posted results, linked PubMed IDs | Public domain |
| [Open Targets Platform](https://platform.opentargets.org/) | Drug identity, salts, approved indications, mechanisms (ChEMBL's drug records); the drugs acting on a target | CC0 for Open Targets' own data; source records keep their licences |
| [ChEMBL](https://www.ebi.ac.uk/chembl/) (EMBL-EBI) | Origin of the drug records; queried directly when Open Targets is unavailable | CC BY-SA 3.0 (queried live, with attribution; no derived database is redistributed) |
| [PubMed](https://pubmed.ncbi.nlm.nih.gov/) via [NCBI E-utilities](https://www.ncbi.nlm.nih.gov/books/NBK25497/) (U.S. NLM) | Papers citing the NCT number of trials with no results or linked paper | NLM terms; only citations and PMIDs are shown, linking back to PubMed |
| [MeSH](https://www.nlm.nih.gov/mesh/) (U.S. NLM) | Condition codes, hierarchy, therapeutic areas | NLM terms |
| [Open Targets stop reasons](https://huggingface.co/datasets/opentargets/clinical_trial_reason_to_stop) | Measuring the classifier only (downloaded by `npm run eval`, not redistributed) | Apache-2.0 |

All of these sources are public and need no API key. An optional `NCBI_API_KEY` raises PubMed's rate limit.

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
| `npm test` | Unit tests (classifier, verdict rules, role detection, p-value parsing, approval matching, headlines, Open Targets and PubMed clients) |
| `npm run eval` | Scores the classifier against the Open Targets dataset (downloads a pinned 1.9 MB file once). `EVAL_WRITE=1` updates the published results |
| `npm run typecheck` | TypeScript check |
| `npm run lint` | ESLint |

## Project layout

```
eval/                   Classifier evaluation against expert-labelled data
src/
  app/                  Next.js App Router pages and API routes
    api/dossier/        Streams a dossier as NDJSON
    api/suggest/        Autocomplete: the registry's drug and condition terms, Open Targets' targets
    methodology/        Rules and limitations, generated from code constants
    search/             Results page
  components/           UI (search sentence, outcome bar, results views)
  lib/
    classify/           Stop reasons, outcomes, drug role, therapeutic area (+ tests)
    sources/            ClinicalTrials.gov, Open Targets, ChEMBL and PubMed clients, shared cache
    dossier.ts          Orchestration: search → classify → assemble → find papers
    analyze.ts          Pure client-side grouping and headline
    export.ts           Markdown / CSV / RIS exports
```

## Deploying

TrialTrace is a standard Next.js app and deploys to any Node host, including Vercel. Set any optional environment variables in your host's settings. Never commit them; `.env*` files are gitignored except `.env.example`.

## Contributing

The most valuable contributions are corrections to classifications. If a trial is labelled wrongly:

1. Add its "why stopped" text and the label you expect to the gold set in [`src/lib/classify/stopReasons.test.ts`](src/lib/classify/stopReasons.test.ts).
2. Adjust the rules until `npm test` passes.
3. Bump `CLASSIFIER_VERSION` if the change alters any existing output, then run `EVAL_WRITE=1 npm run eval` and commit the updated results. A test fails if you forget. The previous version's held-out scores move to the results' `history`, which the Methodology page lists.
4. Never tune rules by reading examples from the evaluation's held-out half. Its numbers are only honest while nobody fits to it.

Every pull request runs the typecheck, lint and unit tests on GitHub Actions ([`.github/workflows/ci.yml`](.github/workflows/ci.yml)).

## Roadmap

- A fresh, hand-labelled set of recent stop reasons, to tune against without touching the held-out half, aimed at cutting false "never answered" labels.
- More registries: EU CTR/CTIS and WHO ICTRP.
- PubMed search for trials whose papers don't cite the NCT number.
- Search by mechanism ("every PCSK9 inhibitor", not every drug binding PCSK9).
- Daily snapshots, so dossiers can be reproduced exactly and comparisons are faster.

## Licence

[MIT](LICENSE). Data remains under its sources' licences (see above).

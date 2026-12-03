/**
 * npm run eval
 *
 * Scores the stop-reason classifier against the Open Targets curated dataset and prints the
 * results. With EVAL_WRITE=1 it also writes the held-out ("test") scores to
 * src/lib/classify/stopReasons.eval.json, which the methodology page displays.
 *
 * Every version whose held-out scores were published is kept in `history`, so readers can see
 * how often the held-out half has been looked at (each look leaks a little information).
 */
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { expect, it } from "vitest";
import { CLASSIFIER_VERSION } from "../src/lib/classify/stopReasons";
import { DATASET, FAMILIES, loadDataset, predict, scoreCategories, scoreFamilies, type Prediction } from "./stopReasons";

const OUT = join(process.cwd(), "src/lib/classify/stopReasons.eval.json");

interface HeldOutRun {
  classifierVersion: string;
  accuracy: number;
  falseReassurance: { count: number; of: number; rate: number };
  falseAlarm: { count: number; of: number; rate: number };
}

/** Earlier published held-out runs, plus the one about to be replaced if it was a different version. */
function historyBefore(version: string): HeldOutRun[] {
  if (!existsSync(OUT)) return [];
  const prev = JSON.parse(readFileSync(OUT, "utf8"));
  const history: HeldOutRun[] = prev.history ?? [];
  if (prev.classifierVersion === version) return history;
  const f = prev.test.families;
  return [...history, { classifierVersion: prev.classifierVersion, accuracy: f.accuracy, falseReassurance: f.falseReassurance, falseAlarm: f.falseAlarm }];
}

const pct = (x: number) => `${(x * 100).toFixed(1)}%`.padStart(6);

function report(name: string, preds: Prediction[]) {
  const fam = scoreFamilies(preds);
  const lines = [
    `\n=== ${name}: ${preds.length} texts ===`,
    `Outcome family accuracy: ${pct(fam.accuracy)} of ${fam.decidable} decidable texts`,
    `False reassurance (failed → "never answered"): ${fam.falseReassurance.count}/${fam.falseReassurance.of} = ${pct(fam.falseReassurance.rate)}`,
    `False alarm ("never answered" → evidence against): ${fam.falseAlarm.count}/${fam.falseAlarm.of} = ${pct(fam.falseAlarm.rate)}`,
    `Confusion (rows = curators, columns = TrialTrace): ${FAMILIES.join(" / ")}`,
    ...FAMILIES.map((g) => `  ${g.padEnd(11)} ${FAMILIES.map((p) => String(fam.confusion[g][p]).padStart(6)).join("")}`),
    `Category             support  precision  recall     F1`,
    ...scoreCategories(preds).map((c) => `  ${c.id.padEnd(18)} ${String(c.support).padStart(6)}   ${pct(c.precision)}   ${pct(c.recall)}  ${pct(c.f1)}`),
  ];
  console.log(lines.join("\n"));
}

it("evaluates the stop-reason classifier", { timeout: 120_000 }, async () => {
  const rows = await loadDataset();
  expect(rows.length).toBe(3747);
  const preds = predict(rows);
  const dev = preds.filter((p) => p.split === "dev");
  const test = preds.filter((p) => p.split === "test");

  console.log(`Classifier ${CLASSIFIER_VERSION} · dataset ${DATASET.name}@${DATASET.revision.slice(0, 7)}`);
  report("dev (used for tuning)", dev);
  report("test (held out)", test);

  if (process.env.EVAL_WRITE) {
    const out = {
      classifierVersion: CLASSIFIER_VERSION,
      dataset: DATASET,
      split: { dev: dev.length, test: test.length, method: "SHA-256 of the HTML-decoded text; first byte even = dev, odd = test" },
      /** Tuning half, published only to show how much the rules fit the examples they were written from. */
      dev: { accuracy: scoreFamilies(dev).accuracy },
      test: { families: scoreFamilies(test), categories: scoreCategories(test) },
      /** Earlier versions scored on the same held-out half, oldest first. */
      history: historyBefore(CLASSIFIER_VERSION),
    };
    writeFileSync(OUT, JSON.stringify(out, null, 2) + "\n");
  }
});

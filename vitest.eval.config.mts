import { defineConfig } from "vitest/config";

/** Evaluation suites: slower, download a pinned public dataset, not part of `npm test`. */
export default defineConfig({
  test: {
    include: ["eval/**/*.eval.ts"],
  },
});

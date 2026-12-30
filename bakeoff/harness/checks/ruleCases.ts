import type { Check } from "../check.ts";
import { errorMessage, Recorder } from "../check.ts";
import { RULE_CASES } from "../ruleCases/index.ts";
import { ExpectationError } from "../scene.ts";

export const ruleCases: Check = {
  id: "ruleCases",
  contractItems: "9",
  title: "ルール事例",
  total: { full: RULE_CASES.length, quick: RULE_CASES.length },
  shardSize: { full: 5, quick: 5 },
  minimumCoverage: {},
  run([core], { seed, count }) {
    const recorder = new Recorder();
    for (const { title, unverifiedRule, run } of RULE_CASES.slice(seed, seed + count)) {
      try {
        run(core!);
      } catch (error) {
        const name = unverifiedRule ? `${title} [† ${unverifiedRule}]` : title;
        recorder.fail(name, error instanceof ExpectationError ? error.message : errorMessage(error), { title });
      }
      if (unverifiedRule) recorder.cover("†項目に頼る事例");
      recorder.report.checked++;
    }
    return recorder.report;
  },
};

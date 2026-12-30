import type { Check } from "../check.ts";
import { errorMessage, Recorder } from "../check.ts";
import { RULE_CASES } from "../ruleCases/index.ts";
import { ExpectationError } from "../scene.ts";

export const ruleCases: Check = {
  id: "ruleCases",
  contractItems: "9",
  title: "룰 사례",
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
      if (unverifiedRule) recorder.cover("† 항목에 기대는 사례");
      recorder.report.checked++;
    }
    return recorder.report;
  },
};

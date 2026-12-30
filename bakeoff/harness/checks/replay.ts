import type { Check } from "../check.ts";
import { errorKind, errorMessage, Recorder } from "../check.ts";
import { describeDifference, isSame } from "../compare.ts";
import { createRandom } from "../random.ts";
import type { Step } from "../round.ts";
import { describeSteps, playRandomRound, randomSetup, snapshotOf } from "../round.ts";

export const replay: Check = {
  id: "replay",
  contractItems: "3",
  title: "이벤트만으로 복원",
  total: { full: 1000, quick: 20 },
  shardSize: { full: 10, quick: 2 },
  minimumCoverage: { "복원 지점": { full: 50000, quick: 1000 } },
  run([core], { seed, count }) {
    const recorder = new Recorder();
    for (let index = seed; index < seed + count; index++) {
      const random = createRandom(index);
      const setup = randomSetup(random);
      const played: Step[] = [];
      const reproduction = () => ({ seed: index, setup, steps: describeSteps(played) });
      try {
        playRandomRound(core!, setup, random, index % 2 === 0 ? "uniform" : "winFirst", played, {
          onState(state, _steps, events) {
            const restored = core!.replay(JSON.parse(JSON.stringify(events)) as unknown[]);
            const original = snapshotOf(core!, state);
            const copy = snapshotOf(core!, restored);
            recorder.cover("복원 지점");
            if (!isSame(original, copy)) recorder.fail("복원 불일치", describeDifference(original, copy), reproduction());
          },
        });
      } catch (error) {
        recorder.fail(errorKind(error), errorMessage(error), reproduction());
      }
      recorder.report.checked++;
    }
    return recorder.report;
  },
};

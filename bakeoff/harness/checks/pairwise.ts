import type { Check } from "../check.ts";
import { errorKind, errorMessage, Recorder } from "../check.ts";
import { allDifferences, canonical, isSame } from "../compare.ts";
import { createRandom } from "../random.ts";
import type { Snapshot, Step } from "../round.ts";
import { chooseAction, describeSteps, firstPending, isFinished, MAX_STEPS, randomSetup, snapshotOf } from "../round.ts";

/** 점수, 역, 부가 모두 같으면 부 내역은 어느 해석이든 맞다. */
function withoutTiedFuItems(ours: Snapshot, theirs: Snapshot): [Snapshot, Snapshot, boolean] {
  if (ours.result?.outcome.type !== "win" || theirs.result?.outcome.type !== "win") return [ours, theirs, false];
  const strip = (snapshot: Snapshot): Snapshot => {
    const { result } = snapshot;
    if (result?.outcome.type !== "win") return snapshot;
    const wins = result.outcome.wins.map((win) => ({ ...win, value: { ...win.value, fuItems: [] } }));
    return { ...snapshot, result: { ...result, outcome: { type: "win", wins } } };
  };
  const [a, b] = [strip(ours), strip(theirs)];
  const isTied = isSame(a.result, b.result) && !isSame(ours.result, theirs.result);
  return isTied ? [a, b, true] : [ours, theirs, false];
}

export const pairwise: Check = {
  id: "pairwise",
  contractItems: "10",
  title: "두 구현의 비교",
  total: { full: 10000, quick: 200 },
  shardSize: { full: 50, quick: 10 },
  minimumCoverage: { "비교 지점": { full: 500000, quick: 10000 } },
  run([left, right], { seed, count }) {
    const recorder = new Recorder();
    for (let index = seed; index < seed + count; index++) {
      const random = createRandom(index);
      const setup = randomSetup(random);
      const steps: Step[] = [];
      const reported = new Set<string>();
      const reproduction = () => ({ seed: index, setup, steps: describeSteps(steps) });
      try {
        let leftState = left!.createRound(setup).state;
        let rightState = right!.createRound(setup).state;
        for (;;) {
          const [a, b, isTied] = withoutTiedFuItems(snapshotOf(left!, leftState), snapshotOf(right!, rightState));
          if (isTied) recorder.cover("부 내역만 다른 동점 해석");
          recorder.cover("비교 지점");
          const differences = isSame(a, b) ? [] : allDifferences(a, b);
          const kinds = new Map(differences.map((difference) => [difference.path.replace(/\d+/g, "#"), difference]));
          for (const [kind, { path, left: ours, right: theirs }] of kinds) {
            if (reported.has(kind)) continue;
            reported.add(kind);
            recorder.fail(`불일치: ${kind}`, `${path}: ${canonical(ours)} ≠ ${canonical(theirs)}`, reproduction());
          }
          // 할 수 있는 행동이 다르면 같은 행동으로 이어갈 수 없다. 그 밖의 차이는 뒤의 차이를 가리지 않게 계속 본다.
          if (!isSame(a.pending, b.pending) || isFinished(left!, leftState) || isFinished(right!, rightState)) break;
          if (steps.length >= MAX_STEPS) throw new Error(`${MAX_STEPS}번의 행동 뒤에도 끝나지 않음`);
          const decision = firstPending(left!, leftState);
          const action = chooseAction(left!, leftState, decision, random, index % 2 === 0 ? "uniform" : "winFirst");
          steps.push({ player: decision.player, action });
          leftState = left!.applyAction(leftState, decision.player, action).state;
          rightState = right!.applyAction(rightState, decision.player, action).state;
        }
      } catch (error) {
        recorder.fail(errorKind(error), errorMessage(error), reproduction());
      }
      recorder.report.checked++;
    }
    return recorder.report;
  },
};

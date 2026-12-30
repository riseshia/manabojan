import type { Check } from "../check.ts";
import { errorKind, errorMessage, Recorder } from "../check.ts";
import { allDifferences, canonical, isSame } from "../compare.ts";
import { createRandom } from "../random.ts";
import type { Snapshot, Step } from "../round.ts";
import { chooseAction, describeSteps, firstPending, isFinished, MAX_STEPS, randomSetup, snapshotOf } from "../round.ts";

/** 点数、役、符がすべて同じなら、符の内訳はどちらの解釈でも正しい。 */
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
  title: "二つの実装の比較",
  total: { full: 10000, quick: 200 },
  shardSize: { full: 50, quick: 10 },
  minimumCoverage: { "比較点": { full: 500000, quick: 10000 } },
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
          if (isTied) recorder.cover("符内訳だけ違う同点の解釈");
          recorder.cover("比較点");
          const differences = isSame(a, b) ? [] : allDifferences(a, b);
          const kinds = new Map(differences.map((difference) => [difference.path.replace(/\d+/g, "#"), difference]));
          for (const [kind, { path, left: ours, right: theirs }] of kinds) {
            if (reported.has(kind)) continue;
            reported.add(kind);
            recorder.fail(`不一致: ${kind}`, `${path}: ${canonical(ours)} ≠ ${canonical(theirs)}`, reproduction());
          }
          // できる行動が違えば同じ行動では続けられない。それ以外の差は後の差を隠さないよう見続ける。
          if (!isSame(a.pending, b.pending) || isFinished(left!, leftState) || isFinished(right!, rightState)) break;
          if (steps.length >= MAX_STEPS) throw new Error(`${MAX_STEPS}回の行動後も終わらない`);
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

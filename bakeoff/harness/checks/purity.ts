import type { Action, PlayerIndex } from "../../contract/types.ts";
import type { Check } from "../check.ts";
import { errorKind, errorMessage, Recorder } from "../check.ts";
import { canonical, deepFreeze, describeDifference, isSame } from "../compare.ts";
import { randomHand, randomWinCase } from "../hands.ts";
import { createRandom } from "../random.ts";
import type { AnyCore, Step } from "../round.ts";
import { chooseAction, describeSteps, firstPending, isFinished, PLAYERS, randomSetup, snapshotOf } from "../round.ts";
import { faceOf } from "../tiles.ts";

/** 난수나 시각을 쓰면 같은 입력에 다른 답이 나올 수 있다. 두 번 불러 비교하는 것만으로는 드문 분기를 놓친다. */
function withoutAmbientInputs<T>(run: () => T): T {
  const { random } = Math;
  const { now } = Date;
  Math.random = () => { throw new Error("Math.random 사용"); };
  Date.now = () => { throw new Error("Date.now 사용"); };
  try {
    return run();
  } finally {
    Math.random = random;
    Date.now = now;
  }
}

function illegalAttempts(core: AnyCore, state: unknown): { player: PlayerIndex; action: Action }[] {
  const pending = core.pendingDecisions(state);
  const candidates: Action[] = [
    { type: "tsumo" }, { type: "ron" }, { type: "pass" }, { type: "kyuushu" }, { type: "minkan" },
    { type: "ankan", kind: 0 }, { type: "kakan", tile: "1m" }, { type: "pon", use: ["5z", "5z"] }, { type: "chi", use: ["2m", "3m"] },
    ...[0, 13, 31].flatMap((kind): Action[] => [true, false].map((tsumogiri) => ({ type: "discard", tile: faceOf(kind), tsumogiri, riichi: kind === 13 }))),
  ];
  return PLAYERS.flatMap((player) => {
    const legal = (pending.find((decision) => decision.player === player)?.legal ?? []).map(canonical);
    return candidates.filter((action) => !legal.includes(canonical(action))).map((action) => ({ player, action }));
  });
}

function checkCalculations(core: AnyCore, seed: number, recorder: Recorder): void {
  const random = createRandom(seed);
  const win = deepFreeze(randomWinCase(random));
  const hand = deepFreeze(randomHand(random, 13));
  const visible = deepFreeze(Array<number>(34).fill(0));
  const calls: [string, () => unknown][] = [
    ["evaluateWin", () => core.evaluateWin(win.hand, win.tile, win.context)],
    ["waitValues", () => core.waitValues(win.hand, [], win.context)],
    ["shanten", () => core.shanten(hand)],
    ["waits", () => core.waits(hand)],
    ["ukeire", () => core.ukeire(hand, visible)],
  ];
  for (const [name, call] of calls) {
    if (!isSame(withoutAmbientInputs(call), withoutAmbientInputs(call))) recorder.fail(`${name} 비결정`, name, { win, hand });
  }
}

export const purity: Check = {
  id: "purity",
  contractItems: "4",
  title: "동기·순수 함수와 불법 행동 거부",
  total: { full: 1000, quick: 40 },
  shardSize: { full: 20, quick: 4 },
  minimumCoverage: { "불법 행동": { full: 500000, quick: 10000 } },
  run([core], { seed, count }) {
    const recorder = new Recorder();
    for (let index = seed; index < seed + count; index++) {
      const random = createRandom(index);
      const setup = deepFreeze(randomSetup(random));
      const steps: Step[] = [];
      const reproduction = () => ({ seed: index, setup, steps: describeSteps(steps) });
      try {
        checkCalculations(core!, index, recorder);
        let { state } = deepFreeze(withoutAmbientInputs(() => core!.createRound(setup)));
        while (!isFinished(core!, state)) {
          const before = snapshotOf(core!, state);
          for (const { player, action } of illegalAttempts(core!, state)) {
            recorder.cover("불법 행동");
            let isRejected = false;
            try { core!.applyAction(state, player, deepFreeze(action)); } catch { isRejected = true; }
            if (!isRejected) recorder.fail(`불법 행동 허용: ${action.type}`, `${player}: ${canonical(action)}`, reproduction());
          }
          const decision = firstPending(core!, state);
          const action = deepFreeze(chooseAction(core!, state, decision, random, index % 2 === 0 ? "uniform" : "winFirst"));
          const apply = () => core!.applyAction(state, decision.player, action);
          const first = deepFreeze(withoutAmbientInputs(apply));
          const second = withoutAmbientInputs(apply);
          if (first instanceof Promise) throw new Error("applyAction이 Promise를 반환");
          const [left, right] = [first, second].map((applied) => ({ events: applied.events, snapshot: snapshotOf(core!, applied.state) }));
          if (!isSame(left, right)) recorder.fail("같은 호출의 결과가 다름", describeDifference(left, right), reproduction());
          const after = snapshotOf(core!, state);
          if (!isSame(before, after)) recorder.fail("입력 상태가 바뀜", describeDifference(before, after), reproduction());
          steps.push({ player: decision.player, action });
          state = first.state;
        }
        for (const { player, action } of illegalAttempts(core!, state)) {
          let isRejected = false;
          try { core!.applyAction(state, player, action); } catch { isRejected = true; }
          if (!isRejected) recorder.fail("끝난 국의 행동 허용", `${player}: ${canonical(action)}`, reproduction());
        }
      } catch (error) {
        recorder.fail(errorKind(error), errorMessage(error), reproduction());
      }
      recorder.report.checked++;
    }
    return recorder.report;
  },
};

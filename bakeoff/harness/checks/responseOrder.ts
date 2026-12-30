import type { Action, PlayerIndex } from "../../contract/types.ts";
import type { Check } from "../check.ts";
import { errorKind, errorMessage, Recorder } from "../check.ts";
import { describeDifference, isSame, sortActions } from "../compare.ts";
import { createRandom } from "../random.ts";
import type { AnyCore, Step } from "../round.ts";
import { describeSteps, playRandomRound, randomSetup, snapshotOf } from "../round.ts";

function permutations<T>(items: readonly T[]): T[][] {
  if (items.length <= 1) return [[...items]];
  return items.flatMap((item, index) => permutations(items.filter((_, other) => other !== index)).map((rest) => [item, ...rest]));
}

function combinations(options: readonly (readonly Action[])[]): Action[][] {
  return options.reduce<Action[][]>((made, actions) => made.flatMap((chosen) => actions.map((action) => [...chosen, action])), [[]]);
}

type Response = { player: PlayerIndex; action: Action };

function resolve(core: AnyCore, state: unknown, responses: readonly Response[]): unknown {
  return responses.reduce((current, { player, action }) => core.applyAction(current, player, action).state, state);
}

export const responseOrder: Check = {
  id: "responseOrder",
  contractItems: "5",
  title: "응답 순서 무관",
  total: { full: 20000, quick: 100 },
  shardSize: { full: 200, quick: 10 },
  minimumCoverage: {
    "여러 명이 응답하는 지점": { full: 2000, quick: 50 },
    "론이 겹치는 조합": { full: 20, quick: 0 },
  },
  run([core], { seed, count }) {
    const recorder = new Recorder();
    for (let index = seed; index < seed + count; index++) {
      const random = createRandom(index);
      const setup = randomSetup(random);
      const played: Step[] = [];
      try {
        playRandomRound(core!, setup, random, index % 2 === 0 ? "uniform" : "winFirst", played, {
          onState(state) {
            const pending = core!.pendingDecisions(state);
            if (pending.length < 2) return;
            // 일부가 이미 응답한 상태는 앞 지점에서 모든 순서를 검사했다.
            const last = played.at(-1)?.action.type;
            if (last !== "discard" && last !== "kakan") return;
            recorder.cover("여러 명이 응답하는 지점");
            for (const actions of random.shuffle(combinations(pending.map(({ legal }) => sortActions(legal)))).slice(0, 12)) {
              const responses = pending.map(({ player }, position) => ({ player, action: actions[position]! }));
              if (actions.filter(({ type }) => type === "ron").length >= 2) recorder.cover("론이 겹치는 조합");
              const [first, ...others] = permutations(responses).map((order) => snapshotOf(core!, resolve(core!, state, order)));
              for (const other of others) {
                if (isSame(first, other)) continue;
                recorder.fail("순서에 따라 결과가 다름", describeDifference(first, other), { seed: index, setup, steps: describeSteps(played), responses });
              }
            }
          },
        });
      } catch (error) {
        recorder.fail(errorKind(error), errorMessage(error), { seed: index, setup, steps: describeSteps(played) });
      }
      recorder.report.checked++;
    }
    return recorder.report;
  },
};

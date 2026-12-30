import { test } from "vitest";
import { deepStrictEqual, strictEqual, ok } from "node:assert/strict";
import { core } from "./index";
import { SEATS, type State } from "./round";
import { random, shuffled, setup } from "./fixtures";
import type { PendingDecision } from "../contract/types";
function permutations<T>(xs: T[]): T[][] {
  return xs.length
    ? xs.flatMap((x, i) => permutations(xs.filter((_, j) => j !== i)).map((rest) => [x, ...rest]))
    : [[]];
}
export function simulate(start: number, cpu: number, randomRounds: number, replays: number) {
  test(
    "rounds " + start,
    () => {
      let wins = 0,
        orders = 0,
        checks = 0;
      for (let id = 0; id < cpu + randomRounds; id++) {
        const next = random(start + id),
          wall = shuffled(next),
          expected = [...wall].sort().join();
        const init = setup();
        init.wall = wall;
        init.roundNumber = ([1, 2, 3, 4] as const)[id % 4]!;
        let { state, events } = core.createRound(init);
        function check(s: State) {
          strictEqual(core.auditTiles(s).sort().join(), expected);
          if (id >= cpu && id < cpu + replays) {
            const copy = core.replay(JSON.parse(JSON.stringify(events)));
            deepStrictEqual(copy, s);
            for (const p of SEATS) deepStrictEqual(core.viewFor(copy, p), core.viewFor(s, p));
            checks++;
          }
        }
        function choose({ player, legal }: PendingDecision) {
          if (id < cpu) return core.simpleCpu(core.viewFor(state, player));
          const sorted = [...legal].sort((a, b) =>
            JSON.stringify(a) < JSON.stringify(b) ? -1 : 1,
          );
          const win = sorted.find((a) => a.type === "tsumo" || a.type === "ron");
          return (id + start / 10000) % 2 && win ? win : sorted[next(sorted.length)]!;
        }
        try {
          check(state);
          while (!core.resultOf(state)) {
            const choices = core
              .pendingDecisions(state)
              .map((d) => ({ player: d.player, action: choose(d) }));
            ok(choices.length && events.length < 500);
            const before = state;
            for (const { player, action } of choices) {
              const step = core.applyAction(state, player, action);
              events.push(...step.events);
              state = step.state;
              check(state);
            }
            if (choices.length > 1) {
              for (const order of permutations(choices).slice(1))
                deepStrictEqual(
                  order.reduce((s, a) => core.applyAction(s, a.player, a.action).state, before),
                  state,
                );
              orders++;
            }
          }
          const result = core.resultOf(state)!;
          strictEqual(
            result.scores.reduce((a, b) => a + b, 1000 * result.deposits),
            100000,
          );
          if (result.outcome.type === "win") wins++;
        } catch (e) {
          console.error(start + id, JSON.stringify(events));
          throw e;
        }
      }
      console.log({ start, cpu, randomRounds, wins, orders, checks });
    },
    55000,
  );
}

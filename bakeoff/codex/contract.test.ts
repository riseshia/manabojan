import { test, expect } from "vitest";
import { deepStrictEqual } from "node:assert/strict";
import { core } from "./index";
import { SEATS } from "./round";
import { random, shuffled, setup, ctx, hand } from "./fixtures";
import { counts } from "./hand";
function freeze<T>(input: T): T {
  if (input && typeof input === "object") {
    Object.freeze(input);
    for (const v of Object.values(input)) freeze(v);
  }
  return input;
}
test("frozen inputs, deterministic outputs, illegal actions", () => {
  const init = freeze(setup({ 0: "19m19p19s1234567z" }));
  const { state, events } = freeze(core.createRound(init));
  expect(core.createRound(init)).toEqual({ state, events });
  expect(core.replay(events)).toEqual(state);
  const view = freeze(core.viewFor(state, 0));
  expect(core.viewFor(state, 0)).toEqual(view);
  const cpu = core.simpleCpu(view);
  expect(core.simpleCpu(view)).toEqual(cpu);
  expect(core.applyAction(state, 0, cpu)).toEqual(core.applyAction(state, 0, cpu));
  expect(() => core.applyAction(state, 1, cpu)).toThrow();
  expect(() => core.applyAction(state, 0, { type: "ron" })).toThrow();
  const end = core.applyAction(state, 0, { type: "kyuushu" }).state;
  expect(() => core.applyAction(end, 0, cpu)).toThrow();
  expect(() => core.createRound({ ...init, deposits: 2 })).toThrow();
  expect(() => core.createRound({ ...init, wall: init.wall.slice(1) })).toThrow();
  const h = freeze(hand("123m789m123p55z23s")),
    x = freeze(ctx),
    visible = freeze(counts([]));
  const run = () => [
    core.pendingDecisions(state),
    core.auditTiles(state),
    core.resultOf(end),
    core.shanten(h),
    core.waits(h),
    core.ukeire(h, visible),
    core.waitValues(h, freeze([]), x),
    core.evaluateWin(h, "1s", x),
  ];
  expect(run()).toEqual(run());
});
test("1000 future wall changes and 1000 opponent substitutions", () => {
  const next = random(92761);
  for (let i = 0; i < 1000; i++) {
    const init = setup(),
      wall = shuffled(next),
      steps = 1 + next(8),
      me = SEATS[next(4)]!;
    function through(wall: string[]) {
      let { state } = core.createRound({ ...init, wall });
      for (let j = 0; j < steps; j++) {
        const p = SEATS[j % 4]!;
        state = core.applyAction(state, p, {
          type: "discard",
          tile: wall[52 + j]!,
          tsumogiri: true,
          riichi: false,
        }).state;
        while (state.response)
          state = core.applyAction(state, state.pending[0]!.player, { type: "pass" }).state;
      }
      return state;
    }
    const a = through(wall);
    if (a.result) {
      i--;
      continue;
    }
    const hidden = wall.map((_, i) => i).filter((k) => k >= 53 + steps && k !== 126);
    function swap(i: number, j: number) {
      [wall[i], wall[j]] = [wall[j]!, wall[i]!];
    }
    for (let j = hidden.length - 1; j > 0; j--) swap(hidden[j]!, hidden[next(j + 1)]!);
    const b = through(wall);
    for (const p of SEATS) deepStrictEqual(core.viewFor(a, p), core.viewFor(b, p));
    const other = (me + 1) % 4;
    for (let j = 0; j < 13; j++) swap(other * 13 + j, hidden[j]!);
    deepStrictEqual(core.viewFor(a, me), core.viewFor(through(wall), me));
  }
}, 25000);

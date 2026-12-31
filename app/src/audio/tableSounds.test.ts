import { expect, it } from "vitest";
import { core } from "@core";
import { newGame } from "../app/game";
import { simpleAnswers } from "../app/testing/step";
import { RIICHI_HOLD_MS } from "../table3d/callouts";
import { measureVoice } from "./clip";
import { cuesBetween } from "./tableSounds";

const LANDING = 170;

it("sounds every tile thrown by anyone, every tile I draw, and riichi before its tile", () => {
  let riichiCount = 0;
  for (let round = 0; round < 30; round++) {
    let game = newGame(undefined, 1);
    const heard = { discard: 0, draw: 0 };
    const expected = { discard: 0, draw: 0 };
    const riversOf = ({ view }: typeof game) => view.players.reduce((sum, { river }) => sum + river.length, 0);
    while (!game.result) {
      const next = game.view.decisionId === null ? game.advance(simpleAnswers(game)) : game.play(core.simpleCpu(game.view));
      expected.discard += riversOf(next) - riversOf(game);
      if (next.view.drawn && next.view.wallCount < game.view.wallCount) expected.draw++;
      const { effects, voices } = cuesBetween(next.previous!, next.scene, [], LANDING);
      for (const { name } of effects) heard[name]++;
      if (voices.some(({ name }) => name === "riichi")) {
        riichiCount++;
        expect(voices[0]).toEqual({ name: "riichi", at: 0 });
        expect(effects[0]).toEqual({ name: "discard", at: RIICHI_HOLD_MS + LANDING });
      }
      game = next;
    }
    expect(heard).toEqual(expected);
  }
  expect(riichiCount).toBeGreaterThan(0);
});

it("says ron once when two players win on the same tile", () => {
  const { scene } = newGame(undefined, 1);
  const { voices } = cuesBetween(scene, scene, [{ side: "right", kind: "ron" }, { side: "left", kind: "ron" }], LANDING);
  expect(voices).toEqual([{ name: "ron", at: 0 }]);
});

it("stays silent when the table is set up for another round", () => {
  const start = { roundWind: 0, roundNumber: 2, honba: 0, deposits: 0, scores: [25000, 25000, 25000, 25000] } as const;
  expect(cuesBetween(newGame(undefined, 1).scene, newGame({ ...start, scores: [...start.scores] }, 1).scene, [], LANDING)).toEqual({ effects: [], voices: [] });
});

it("skips silence and evens out loudness between voice files", () => {
  const voiceOf = (level: number) => Float32Array.from({ length: 1000 }, (_, i) => (i >= 300 && i < 700 ? level * Math.sin(i) : 0));
  const [quiet, loud] = [0.05, 0.7].map((level) => ({ level, ...measureVoice(voiceOf(level), 1000) }));
  expect(quiet!.offset).toBeCloseTo(0.29, 2);
  expect(quiet!.duration).toBeCloseTo(0.42, 2);
  expect(quiet!.gain * quiet!.level).toBeCloseTo(loud!.gain * loud!.level, 3);
});

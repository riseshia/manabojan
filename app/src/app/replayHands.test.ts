import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { newGame } from "./game";
import { areHandsSavedOpen, saveHandsOpen } from "./replayHands";
import { replaySceneOf, SIDES } from "./scene";

const saved = new Map<string, string>();
beforeEach(() => vi.stubGlobal("localStorage", { getItem: (key: string) => saved.get(key) ?? null, setItem: (key: string, value: string) => saved.set(key, value) }));
afterEach(() => {
  vi.unstubAllGlobals();
  saved.clear();
});

it("初めは見ない。変えた値は、読み直しても残る", async () => {
  expect(areHandsSavedOpen()).toBe(false);
  saveHandsOpen(true);
  vi.resetModules();
  expect((await import("./replayHands")).areHandsSavedOpen()).toBe(true);
  saveHandsOpen(false);
  expect(areHandsSavedOpen()).toBe(false);
});

it("壊れた値には初めの値を使い、ほかの設定には触らない", () => {
  saved.set("majang.replayHands", "{broken").set("majang.ruby", "off").set("majang.lang", "ko");
  expect(areHandsSavedOpen()).toBe(false);
  saveHandsOpen(true);
  expect([...saved]).toEqual([["majang.replayHands", "on"], ["majang.ruby", "off"], ["majang.lang", "ko"]]);
});

it("相手の手は振り返りの卓だけに出る。対局の卓は、見る設定でも伏せたまま", () => {
  saveHandsOpen(true);
  const game = newGame();
  const facesOf = (scene: typeof game.scene) => SIDES.filter((side) => side !== "me").flatMap((side) => scene.seats[side].hand.map(({ face }) => face));
  const past = { view: game.view, hands: game.handsNow() };
  expect(facesOf(game.scene).every((face) => face === null)).toBe(true);
  expect(facesOf(replaySceneOf(past, false)).every((face) => face === null)).toBe(true);
  // 次の番や次の局へ移っても、同じ値で開いたままになる
  for (const each of [past, { view: newGame().view, hands: game.handsNow() }]) expect(facesOf(replaySceneOf(each, areHandsSavedOpen())).every((face) => face !== null)).toBe(true);
  expect(replaySceneOf(past, true).seats.me).toEqual(replaySceneOf(past, false).seats.me);
});

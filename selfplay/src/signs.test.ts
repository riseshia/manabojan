import assert from "node:assert/strict";
import { test } from "node:test";
import type { PlayerView, RiverTile } from "../../core/contract.ts";
import { SIGNS, sceneOf } from "./styles/signs.ts";

type River = [seq: number, tile: string, how?: "手出し" | "ツモ切り" | "リーチ", calledBy?: 0 | 1 | 2 | 3][];
const riverOf = (river: River): RiverTile[] => river.map(([seq, tile, how = "手出し", calledBy]) => ({
  tile, seq, tsumogiri: how === "ツモ切り", riichi: how === "リーチ", calledBy: calledBy ?? null,
}));
/** 見る人は0番、数える相手は1番、リーチするのは2番 */
function heldBy(target: River, rival: River = []): string[] {
  const player = (river: River) => ({
    river: riverOf(river), melds: [], riichi: { status: river.some(([, , how]) => how === "リーチ") ? "accepted" : "none", double: false, ippatsu: false },
  });
  const view = { dealer: 0, roundWind: 0, doraIndicators: ["1p"], players: [player([]), player(target), player(rival), player([])] } as unknown as PlayerView;
  const scene = sceneOf(view, 1);
  return Object.keys(SIGNS).filter((name) => SIGNS[name]!.holds(scene));
}

test("ツモ切りが続いたことと、そのあとの手出しを見分ける", () => {
  assert.deepEqual(heldBy([[0, "1z", "ツモ切り"], [4, "9m", "ツモ切り"], [8, "9s", "ツモ切り"]]), ["draws3"]);
  assert.deepEqual(heldBy([[0, "1z", "ツモ切り"], [4, "9m", "ツモ切り"], [8, "9s", "ツモ切り"], [12, "1s"]]), ["handAfterDraws"]);
});

test("鳴いた直後の打牌は手出しに数えない", () => {
  const target: River = [[0, "1z"], [4, "9m"], [8, "1s"]];
  assert.deepEqual(heldBy(target), ["hands3"]);
  assert.deepEqual(heldBy(target, [[7, "5s", "ツモ切り", 1]]), []);
});

test("ドラと、続けて切った対子とターツを見分ける", () => {
  assert.deepEqual(heldBy([[0, "2p"]]), ["doraFromHand"]);
  assert.deepEqual(heldBy([[0, "0s", "ツモ切り"]]), ["doraFromDraw"]);
  assert.deepEqual(heldBy([[0, "9m"], [4, "9m"]]), ["pairBroken"]);
  assert.deepEqual(heldBy([[0, "9m"], [4, "7m"]]), ["shapeBroken"]);
  assert.deepEqual(heldBy([[0, "9m"], [4, "1p"]]), []);
});

test("リーチへの現物とスジを、押しと見分ける", () => {
  const rival: River = [[1, "5s"], [5, "1z", "リーチ"]];
  assert.deepEqual(heldBy([[8, "5s"]], rival), []);
  assert.deepEqual(heldBy([[8, "8s"]], rival), ["pushing"]);
  assert.deepEqual(heldBy([[8, "8m"]], rival), ["pushing", "pushingHard"]);
  assert.deepEqual(heldBy([[8, "2z"]], rival), ["pushing"]);
});

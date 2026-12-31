import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { Action, PlayerView } from "@contract";
import { positionView } from "../advisor/testing/position";
import { AUTO_DISCARD_MS, waitToDiscard } from "./autoDiscard";
import { viewOf } from "../dev/scenes";

beforeEach(() => void vi.useFakeTimers());
afterEach(() => void vi.useRealTimers());

const DRAWN: Action = { type: "discard", tile: "7m", tsumogiri: true, riichi: false };
const forced = viewOf("noKan")!;
const withLegal = (...legalActions: Action[]): PlayerView => ({ ...forced, legalActions });

function countAfterWait(view: PlayerView): number {
  const onDiscard = vi.fn();
  waitToDiscard(view, onDiscard);
  vi.advanceTimersByTime(AUTO_DISCARD_MS * 5);
  return onDiscard.mock.calls.length;
}

it("リーチ中に引いた牌を切るしかない番では、約1秒後に一度だけ切る", () => {
  const onDiscard = vi.fn();
  waitToDiscard(forced, onDiscard);
  vi.advanceTimersByTime(AUTO_DISCARD_MS - 1);
  expect(onDiscard).not.toHaveBeenCalled();
  vi.advanceTimersByTime(AUTO_DISCARD_MS * 5);
  expect(onDiscard).toHaveBeenCalledTimes(1);
});

it("ツモ、暗槓、ロンを選べる番、CPUの番、リーチしていない番では切らない", () => {
  expect(countAfterWait(withLegal(DRAWN))).toBe(1);
  expect(countAfterWait(withLegal(DRAWN, { type: "tsumo" }))).toBe(0);
  expect(countAfterWait(withLegal(DRAWN, { type: "ankan", kind: 6 }))).toBe(0);
  expect(countAfterWait(withLegal({ type: "ron" }, { type: "pass" }))).toBe(0);
  expect(countAfterWait(withLegal())).toBe(0);
  const calm = positionView({ rivers: ["1z9m", "9s", "4z", "3z"], hand: "55666777m33p333s7m", me: "東", dora: "4p" });
  expect(countAfterWait({ ...calm, legalActions: [DRAWN] })).toBe(0);
});

it("自分で切ったり、メニューを開いたり、対局をやめたりすると取り消し、閉じれば数え直す", () => {
  const onDiscard = vi.fn();
  const cancel = waitToDiscard(forced, onDiscard)!;
  vi.advanceTimersByTime(AUTO_DISCARD_MS - 1);
  cancel();
  vi.advanceTimersByTime(AUTO_DISCARD_MS * 5);
  expect(onDiscard).not.toHaveBeenCalled();
  waitToDiscard(forced, onDiscard);
  vi.advanceTimersByTime(AUTO_DISCARD_MS - 1);
  expect(onDiscard).not.toHaveBeenCalled();
  vi.advanceTimersByTime(1);
  expect(onDiscard).toHaveBeenCalledTimes(1);
});

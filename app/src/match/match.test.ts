import type { RoundResult } from "@contract";
import { describe, expect, it } from "vitest";
import { afterRound, FIRST_ROUND, isUnfinished, standingsOf, stepAfter, type RoundStart } from "./match";

type Scores = RoundResult["scores"];
const EVEN: Scores = [25000, 25000, 25000, 25000];
const at = (roundWind: 0 | 1, roundNumber: 1 | 2 | 3 | 4, honba = 0): RoundStart => ({ ...FIRST_ROUND, roundWind, roundNumber, honba });

const DRAW: RoundResult["outcome"] = { type: "exhaustive", tenpai: [false, false, false, false], nagashi: [] };
const WIN: RoundResult["outcome"] = { type: "win", wins: [] };
const ABORT: RoundResult["outcome"] = { type: "abort", reason: "suufonrenda" };

const resultWith = (scores: Scores, rest: Partial<RoundResult> = {}): RoundResult => ({
  outcome: WIN, deltas: [0, 0, 0, 0], scores, deposits: 0, dealerContinues: false, nextHonba: 0, ...rest,
});
const continued = (scores: Scores, outcome: RoundResult["outcome"] = WIN) => resultWith(scores, { outcome, dealerContinues: true, nextHonba: 1 });
const isEnd = (start: RoundStart, result: RoundResult) => afterRound(start, result).kind === "end";

describe("next round", () => {
  it("passes the deal when the dealer does not continue", () => {
    expect(afterRound(at(0, 1, 2), resultWith([20000, 30000, 25000, 25000]))).toEqual({
      kind: "next", start: { roundWind: 0, roundNumber: 2, honba: 0, deposits: 0, scores: [20000, 30000, 25000, 25000] },
    });
  });
  it("keeps the round and adds a honba when the dealer continues", () => {
    expect(afterRound(at(0, 2), continued(EVEN))).toMatchObject({ start: { roundWind: 0, roundNumber: 2, honba: 1 } });
  });
  it("carries honba and deposits over a draw that passes the deal", () => {
    const draw = resultWith([24000, 24000, 25000, 25000], { outcome: DRAW, deposits: 2, nextHonba: 3 });
    expect(afterRound(at(0, 3, 2), draw)).toMatchObject({ start: { roundNumber: 4, honba: 3, deposits: 2, scores: [24000, 24000, 25000, 25000] } });
  });
});

describe("before the last round", () => {
  it("does not end on 30000 points", () => {
    expect(isEnd(at(0, 3), resultWith([50000, 20000, 20000, 10000]))).toBe(false);
  });
  it("ends when a score is negative, even if the dealer continues", () => {
    expect(isEnd(at(0, 1), continued([60100, 20000, 20000, -100]))).toBe(true);
  });
  it("does not end on exactly 0 points", () => {
    expect(isEnd(at(0, 1), resultWith([60000, 20000, 20000, 0]))).toBe(false);
  });
});

describe.each([["East 4", at(0, 4)], ["South 1", at(1, 1)], ["South 4", at(1, 4)]] as const)("%s", (_, start) => {
  const dealer = start.roundNumber - 1;
  /** 親の点数を先に、残りを席順で並べる */
  const scoresOf = (dealerScore: number, others: [number, number, number]) => others.toSpliced(dealer, 0, dealerScore) as Scores;

  it("ends when the deal passes and someone has 30000 points", () => {
    expect(isEnd(start, resultWith(scoresOf(20000, [30000, 25000, 25000])))).toBe(true);
  });
  it.each<[string, RoundResult["outcome"]]>([["win", WIN], ["tenpai", DRAW]])("ends when the dealer continues by %s as first with 30000 points", (_, outcome) => {
    expect(isEnd(start, continued(scoresOf(30000, [29000, 21000, 20000]), outcome))).toBe(true);
  });
  it("goes on when the dealer continues with 30000 points but is not first", () => {
    expect(isEnd(start, continued(scoresOf(31000, [32000, 20000, 17000])))).toBe(false);
  });
  it("goes on when the dealer continues as first below 30000 points", () => {
    expect(isEnd(start, continued(scoresOf(29900, [25000, 25000, 20100])))).toBe(false);
  });
  it("goes on after an abortive draw even if the dealer is first with 30000 points", () => {
    expect(isEnd(start, continued(scoresOf(40000, [20000, 20000, 20000]), ABORT))).toBe(false);
  });
});

describe("extra rounds", () => {
  const short: Scores = [29900, 24100, 23000, 23000];
  it("enters South 1 when nobody has 30000 points after East 4", () => {
    expect(afterRound(at(0, 4), resultWith(short))).toMatchObject({ start: { roundWind: 1, roundNumber: 1 } });
  });
  it("does not count deposits toward the 30000 points", () => {
    expect(afterRound(at(0, 4), resultWith([29000, 24000, 23000, 23000], { outcome: DRAW, deposits: 1 }))).toMatchObject({
      start: { roundWind: 1, roundNumber: 1, deposits: 1 },
    });
  });
  it("ends after South 4 even if nobody has 30000 points", () => {
    expect(isEnd(at(1, 4), resultWith(short))).toBe(true);
  });
  it("replays South 4 while the dealer continues", () => {
    expect(afterRound(at(1, 4), continued(short))).toMatchObject({ start: { roundWind: 1, roundNumber: 4, honba: 1 } });
  });
});

describe("一局戦", () => {
  const start = FIRST_ROUND;
  it.each<[string, RoundResult]>([
    ["子のアガリ", resultWith([17000, 33000, 25000, 25000])],
    ["親のアガリ", continued([37000, 21000, 21000, 21000])],
    ["親がテンパイの流局", continued([26500, 26500, 23500, 23500], { ...DRAW, tenpai: [true, true, false, false] })],
    ["途中流局", continued(EVEN, ABORT)],
    ["点数がマイナスの局", resultWith([-7000, 57000, 25000, 25000])],
  ])("%sでも、連荘も次の局もなく終わる", (_, result) => {
    expect(stepAfter("single", start, result)).toEqual({ kind: "singleEnd" });
  });
  it("流し満貫で供託が残っても、順位を付けず、だれの点数にも加えない", () => {
    const nagashi = resultWith([20000, 33000, 23000, 23000], { outcome: { ...DRAW, nagashi: [1] }, deposits: 1, nextHonba: 1 });
    expect(stepAfter("single", start, nagashi)).toEqual({ kind: "singleEnd" });
    expect(nagashi.scores).toEqual([20000, 33000, 23000, 23000]);
  });
  it("同じ結果でも、東風戦なら続く", () => {
    expect(stepAfter("east", start, continued([37000, 21000, 21000, 21000]))).toMatchObject({ kind: "next", start: { honba: 1 } });
  });
});

describe("final standings", () => {
  it("breaks ties by the seat order of East 1", () => {
    expect(standingsOf([20000, 30000, 20000, 30000]).map(({ player }) => player)).toEqual([1, 3, 0, 2]);
  });
  it("treats a tied dealer as first only when seated above the other", () => {
    expect(isEnd(at(0, 4), continued([35000, 15000, 15000, 35000]))).toBe(false);
    expect(isEnd(at(1, 1), continued([35000, 15000, 15000, 35000]))).toBe(true);
  });
  it("gives the remaining deposits to first place", () => {
    const draw = resultWith([31000, 25000, 22000, 20000], { outcome: DRAW, deposits: 2 });
    expect(afterRound(at(0, 4), draw)).toEqual({
      kind: "end",
      deposits: 2000,
      standings: [{ player: 0, score: 33000 }, { player: 1, score: 25000 }, { player: 2, score: 22000 }, { player: 3, score: 20000 }],
    });
  });
});

describe("続きのある対局か", () => {
  it("打っている途中は、どの長さでも続きがある", () => {
    expect(isUnfinished("single", at(0, 1), null)).toBe(true);
    expect(isUnfinished("east", at(0, 4), null)).toBe(true);
  });
  it("一局戦は、局が終われば続きがない", () => {
    expect(isUnfinished("single", at(0, 1), resultWith(EVEN))).toBe(false);
  });
  it("東風戦は、次の局が残っている間だけ続きがある", () => {
    expect(isUnfinished("east", at(0, 2), resultWith(EVEN))).toBe(true);
    expect(isUnfinished("east", at(0, 4), resultWith([40000, 20000, 20000, 20000]))).toBe(false);
  });
});

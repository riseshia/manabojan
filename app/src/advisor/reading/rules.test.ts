import { core } from "@core";
import type { Meld, PlayerIndex, PlayerView, TileFace } from "@contract";
import { expect, test, vi } from "vitest";
import { kindOf } from "../tiles";
import type { Model } from "./model";
import { type Settings, optionsOf, play, solvedGain } from "./options";
import { playOut } from "./playout";

// 山を何万回も引くので、既定の5秒では混んだマシンで足りない。
vi.setConfig({ testTimeout: 120_000 });

/** 見積もりを使わず、手の先を全部開く。規則の効き目だけを見る */
const SETTINGS: Settings = { reach: 1, maxStates: 100000, depth: Infinity, tenpaiDepth: Infinity };
/** 聴牌したら待ちを変えない。待ちごとの効き目だけを見る */
const FROZEN: Settings = { ...SETTINGS, reach: 0, tenpaiDepth: 0 };
const WALLS = 20000;
type Given = {
  hand: string; drawn?: TileFace; melds?: Meld[]; wall: number; from?: PlayerIndex; tile?: TileFace; riichi?: PlayerView["players"][number]["riichi"]["status"]; isFuriten?: boolean; seen?: string; legal?: PlayerView["legalActions"];
};
/** "123m5p"を牌の並びにする */
const tilesOf = (text: string): TileFace[] => [...text.matchAll(/(\d+)([mpsz])/g)].flatMap(([, ranks, suit]) => [...ranks!].map((rank) => `${rank}${suit}` as TileFace));
const chi = (text: string): Meld => ({ type: "chi", tiles: tilesOf(text), calledTile: null, from: null, seq: null });

/** 東家で東場。riichiは、今の捨て牌を切った人のリーチの状態 */
function viewOf({ hand, drawn, melds = [], wall, from, tile, riichi = "none", isFuriten = false, seen = "", legal = [] }: Given): PlayerView {
  const concealed = tilesOf(hand);
  const players = [0, 1, 2, 3].map((player) => ({
    river: [...(player === 2 ? tilesOf(seen) : []), ...(player === from ? [tile!] : [])].map((each, seq) => ({ tile: each, seq, tsumogiri: false, riichi: false, calledBy: null })),
    melds: player === 0 ? melds : [], riichi: { status: player === from ? riichi : "none", double: false, ippatsu: false },
  }));
  return {
    me: 0, dealer: 0, roundWind: 0, roundNumber: 1, honba: 0, deposits: 0, scores: [25000, 25000, 25000, 25000], wallCount: wall, doraIndicators: ["9m"],
    hand: { concealed, melds }, drawn: drawn ? { tile: drawn, from: "wall" } : null, players, furiten: { discard: false, temporary: isFuriten, riichi: false },
    respondingTo: from === undefined ? null : { from, tile: tile!, kind: "discard", seq: 0 },
    legalActions: from === undefined ? [...new Set([...concealed, drawn!])].map((each) => ({ type: "discard", tile: each })) : [...legal, { type: "pass" }],
  } as unknown as PlayerView;
}
const optionOf = (given: Given, id: string, settings = SETTINGS) => optionsOf(viewOf(given), settings).find((option) => option.id === id)!;
const resultOf = (given: Given, id: string) => play(optionOf(given, id), WALLS, 11);
/** ゲームの規則での、ロンの点 */
function ronOf(hand: string, melds: Meld[], tile: TileFace, lastTile = false): number {
  const win = core.evaluateWin({ concealed: tilesOf(hand), melds }, tile, { method: "ron", seatWind: 0, roundWind: 0, riichi: "none", doraIndicators: ["9m"], uraIndicators: [], ippatsu: false, rinshan: false, chankan: false, lastTile, firstTurn: false });
  return win.ok && "ron" in win.points ? win.points.ron : 0;
}

test("鳴かずに見送った瞬間にはリーチできない", () => {
  // リーチしたい手。リーチできるのは次に自分が切るときなので、その前に局が終わる分だけ、必ずはリーチできない。
  const given: Given = { hand: "234m345p678s66s34p", wall: 40, from: 2, tile: "6s", legal: [{ type: "pon", use: ["6s", "6s"] }] };
  const { riichi } = resultOf(given, "pass");
  expect(riichi).toBeGreaterThan(0.5);
  expect(riichi).toBeLessThan(0.99);
});

test("副露の中の赤五が点に入る", () => {
  const melds = [chi("406m")];
  const given: Given = { hand: "234678p88s24s", drawn: "1z", melds, wall: 20 };
  const wanted = ronOf("234678p88s24s", melds, "3s");
  expect(wanted).toBe(2900);
  const points = resultOf(given, "discard:1z").points.filter(([, share]) => share > 0.02).map(([each]) => each);
  expect(Math.min(...points)).toBeGreaterThanOrEqual(wanted);
});
test("赤五を鳴くと、ふつうの五を鳴くより高い", () => {
  const given: Given = { hand: "46p678p88s24s234m", wall: 20, from: 3, legal: [{ type: "chi", use: ["4p", "6p"] }] };
  const pointsWith = (tile: TileFace) => resultOf({ ...given, hand: "46p678p88s24s234m7z", tile }, "chi:4p6p>discard:7z").meanPoints;
  expect(pointsWith("0p")).toBeGreaterThan(pointsWith("5p") * 1.3);
});
test("手の赤五を鳴きに使っても残る", () => {
  const pointsWith = (five: TileFace) => resultOf({ hand: `${five}6p678p88s24s234m7z`, wall: 20, from: 3, tile: "4p", legal: [{ type: "chi", use: [five, "6p"] }] }, "chi:5p6p>discard:7z").meanPoints;
  expect(pointsWith("0p")).toBeGreaterThan(pointsWith("5p") * 1.3);
});

test("今の捨て牌が役のない待ちなら、見送った後の同じ巡はロンできない", () => {
  // 西と東の双碰。西は役がなく、見送ると、次の上家の東でもロンできない。
  const given: Given = { hand: "456p678s3311z", melds: [chi("234m")], wall: 1, from: 2, tile: "3z", legal: [{ type: "pon", use: ["3z", "3z"] }] };
  expect(ronOf("456p678s3311z", [chi("234m")], "1z")).toBeGreaterThan(0);
  expect(ronOf("456p678s3311z", [chi("234m")], "3z")).toBe(0);
  expect(resultOf(given, "pass").win).toBe(0);
});
test("もう掛かっている同巡フリテンを読む", () => {
  const given: Given = { hand: "345p678s5523s5p", wall: 1, from: 2, tile: "5p", isFuriten: true, legal: [{ type: "pon", use: ["5p", "5p"] }] };
  expect(resultOf({ ...given, hand: "345p678s55p23s", melds: [chi("234m")] }, "pass").win).toBe(0);
});
/** 1索は役がなく、4索はタンヤオ。1索が残っているときの和了率の、もう全部見えているときに対する比。見えている枚数はそろえる */
function shareWith(change: (model: Model) => void): number {
  const winWith = (seen: string) => {
    const { group: { graph, policy, model }, root, discard } = optionOf({ hand: "345p678s55p23s", drawn: "7z", melds: [chi("234m")], wall: 42, seen }, "discard:7z", FROZEN);
    change(model);
    return playOut(graph, policy, model, { state: graph.rootIds[root]!, discard: discard!, riichi: "free" }, 100000, 11).win;
  };
  return winWith("9999p") / winWith("1111s");
}
const rateOf1s = (rate: number) => (model: Model) => {
  for (const own of model.waitRates) for (const rates of own) rates[kindOf("1s")] = rate;
};
test("役のない待ちが先に出ると、同じ巡のほかの待ちでロンできない", () => {
  expect(ronOf("345p678s55p23s", [chi("234m")], "1s")).toBe(0);
  // 残り6枚で、1索を持つ人も4索を持つ人も必ず切る。1索が先に出た巡では、4索が出てもロンできない。
  const winWith = (seen: string) => {
    const { group: { graph, policy, model }, root, discard } = optionOf({ hand: "345p678s55p23s", drawn: "7z", melds: [chi("234m")], wall: 6, seen }, "discard:7z", FROZEN);
    for (const own of model.waitRates) for (const rates of own) rates[kindOf("1s")] = rates[kindOf("4s")] = 3;
    // 河底の役は別に確かめるので、ここでは1索では最後の一枚でもアガれないことにする。
    const stride = graph.waitPoints.length / (graph.waits.length / 2);
    for (let wait = 0; wait < graph.waits.length / 2; wait++) if (graph.waits[wait * 2] === kindOf("1s")) graph.waitPoints.fill(0, wait * stride, (wait + 1) * stride);
    return playOut(graph, policy, model, { state: graph.rootIds[root]!, discard: discard!, riichi: "free" }, 200000, 11).win;
  };
  const [live, dead] = [winWith("9999p"), winWith("1111s")];
  expect(live).toBeLessThan(dead * 0.95);
});

test("最後の捨て牌は鳴けない", () => {
  const given: Given = { hand: "234p67s88s55p2m", drawn: "9m", melds: [chi("234m")], wall: 1 };
  const result = resultOf(given, "discard:9m");
  expect(result.tenpai).toBe(0);
});

test("海底と河底の役でアガれる", () => {
  const melds = [chi("123m")];
  const given = { hand: "456p678s99p23s", drawn: "7z", melds };
  expect(ronOf(given.hand, melds, "1s")).toBe(0);
  expect(ronOf(given.hand, melds, "1s", true)).toBeGreaterThan(0);
  expect(resultOf({ ...given, wall: 1 }, "discard:7z").win).toBeGreaterThan(0);
  // 残り4枚なら、最後に引くのは自分。その前の三人からはロンできない。
  expect(resultOf({ ...given, wall: 4 }, "discard:7z").win).toBeGreaterThan(0.01);
  expect(resultOf({ ...given, wall: 2 }, "discard:7z").points.every(([points]) => points === ronOf(given.hand, melds, "1s", true) || points === ronOf(given.hand, melds, "4s", true))).toBe(true);
});

test("自分のツモがなくなっても、残りの打牌のロンを値に入れる", () => {
  const given: Given = { hand: "234m345p678s66s34p", drawn: "1z", wall: 3 };
  const option = optionOf(given, "discard:1z");
  const played = play(option, 100000, 11).gain;
  expect(Math.abs(solvedGain(option) - played)).toBeLessThan(60);
});

test("宣言牌に答えるとき、リーチ棒が供託に入る", () => {
  const given: Given = { hand: "123m789p24s55p333z", wall: 20, from: 2, tile: "5p", legal: [{ type: "pon", use: ["5p", "5p"] }] };
  const bonusWith = (riichi: Given["riichi"]) => optionOf({ ...given, riichi }, "pass").group.model.bonus;
  expect(bonusWith("declared")).toBe(1000);
  expect(bonusWith("accepted")).toBe(0);
});

test("これから掛かるリーチの棒も、アガれば受け取る", () => {
  const { group: { model } } = optionOf({ hand: "234m345p678s66s34p", drawn: "1z", wall: 30 }, "discard:1z");
  expect(model.bonusIn).toEqual([0, 1000]);
});
test("役のないツモを切ると、フリテンになる", () => {
  // ほかの人は1索を切らないことにして、同巡フリテンの分を除く。
  const share = shareWith(rateOf1s(0));
  // 海底と河底で1索でもアガれる分が、少し戻す。
  expect(share).toBeLessThan(0.98);
});
test("上家の牌を見送ると、自分が引くまでだれからもロンできない", () => {
  const given: Given = { hand: "234m345p678s66s34p", wall: 30, from: 3, tile: "6s", legal: [{ type: "pon", use: ["6s", "6s"] }] };
  const option = optionOf(given, "pass");
  const { policy, graph, model } = option.group;
  expect(solvedGain(option)).toBe(policy.passValues[policy.at(graph.rootIds[0]!, model.draws, 0)]);
});

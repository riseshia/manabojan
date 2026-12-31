import type { PlayerView } from "@contract";
import { expect, it } from "vitest";
import { positionView } from "../advisor/testing/position";
import { TASTES, type TasteId } from "./characters";
import { SKILLS, type Skill, decide } from "./rules";

const slipsOf = (rate: number): Skill["slips"] => ({ halfSuji: rate, missedSuji: 0, missedPassed: rate, oneOfTwo: rate, missedCount: rate });
const careful: Skill = { boldness: 0, wobble: 0, slips: slipsOf(0) };
const careless: Skill = { ...careful, slips: slipsOf(1) };
const play = (view: PlayerView, taste: TasteId = "plain", skill = careful) => decide(view, { taste: TASTES[taste], skill, seed: 1 });

const quiet = { me: "南", dora: "9s", rivers: ["1z9m", "9p", "2z", "3z"] } as const;
const riichi = (hand: string) => positionView({ me: "南", dora: "9s", rivers: ["1z9m4p8m1s6m*", "9p2z3z9p2z", "2z3z1z8s2z", "3z1z4z1z9m"], hand });

it("アガれるときは、強さや癖に関係なくアガる", () => {
  const view = positionView({ ...quiet, rivers: [...quiet.rivers], hand: "234567m234p56788s" });
  for (const taste of Object.keys(TASTES) as TasteId[]) {
    for (const skill of Object.values(SKILLS)) expect(play({ ...view, legalActions: [...view.legalActions, { type: "tsumo" }] }, taste, skill)).toEqual({ type: "tsumo" });
  }
});

it("リーチを受けた遠い手は、ほかを見落としても、リーチした人の現物は見落とさない", () => {
  const view = riichi("258m3579p357s55z7z4p");
  for (const skill of [careful, careless]) expect(["4p", "8m"]).toContain((play(view, "plain", skill) as { tile: string }).tile);
});

it("片スジをスジだと思い込むのは、見落とすときだけ", () => {
  // 1pだけが通っている。4pは片スジ、東は1枚も見えていない。
  const view = positionView({ me: "南", dora: "9s", rivers: ["1p9m*", "", "", ""], hand: "4p5678m5678s67p556z" });
  const isHalfSuji = (skill: Skill) => (play(view, "plain", skill) as { tile: string }).tile === "4p";
  expect([careful, careless].map(isHalfSuji)).toEqual([false, true]);
});

it("役が見えない鳴きはせず、役牌の対子は鳴く", () => {
  const answer = (hand: string, called: string) => play(positionView({ me: "南", dora: "9s", rivers: [called, "", "", ""], hand, respondTo: "東" }), "manyCalls").type;
  expect(answer("19m23m99p78p19s234s", "1m")).toBe("pass");
  expect(answer("23m678p45s99p55z19s", "5z")).toBe("pon");
});

it("リーチがなければ、テンパイを崩さない", () => {
  const action = play(positionView({ ...quiet, rivers: [...quiet.rivers], hand: "234567m234p5688s1z" }), "manyDama");
  expect(action).toMatchObject({ type: "discard", tile: "1z" });
});

/** 癖のない人、リーチの多い人、ダマの多い人の順に、リーチするか */
const declaredOf = (position: Partial<Parameters<typeof positionView>[0]> & { hand: string }) =>
  (["plain", "manyRiichi", "manyDama"] as const).map((taste) => (play(positionView({ ...quiet, rivers: [...quiet.rivers], ...position }), taste) as { riichi: boolean }).riichi);
/** リーチのない場の、turn巡目になるまでの河。どれも、下の手の待ちや手変わりに関わらない */
const riversUntil = (turn: number): [string, string, string, string] => ["1z9m", "9p2z3z4z1z9p2z3z4z1z9p2z3z4z1z9p2z".slice(0, (turn - 1) * 2), "2z", "3z"];

it("ダマにする理由がなければ、役があってもなくても、だれでもリーチする", () => {
  expect(declaredOf({ hand: "234567m234p5688s1z" })).toEqual([true, true, true]);
  // カンチャン待ちで役がなく、待ちが良くなる牌も少ない
  expect(declaredOf({ hand: "123m789m13p777s99s1z" })).toEqual([true, true, true]);
});

it("満貫に届く手はダマにし、ダマの多い人は3翻から、リーチの多い人は満貫でもリーチする", () => {
  expect(declaredOf({ hand: "234567m234p5688s1z", dora: "7s" })).toEqual([false, true, false]);
  expect(declaredOf({ hand: "234067m234p5688s1z" })).toEqual([true, true, false]);
});

it("待ちが良くなる牌の多い手は変わるのを待ち、いつまでも変わらなければリーチする", () => {
  const tanki = "789m456p345678s2m1z";
  expect([2, 10, 13].map((turn) => declaredOf({ hand: tanki, rivers: riversUntil(turn) }))).toEqual([[false, true, false], [true, true, false], [true, true, true]]);
  expect(declaredOf({ hand: "88m678p13456789s1z", dora: "1z" })).toEqual([false, true, false]);
});

it("リーチを受けていて待ちが悪ければ、役のある手はダマにする", () => {
  const rivers = (across: string): [string, string, string, string] => ["1z9m4p8m1s6m*", "9p2z3z9p2z", across, "3z1z4z1z9m"];
  // 広い待ちになる牌が4pしかないので、手変わりは理由にならない
  const hand = "234789m13p55s777z1z";
  expect(declaredOf({ hand })).toEqual([true, true, true]);
  expect(declaredOf({ hand, rivers: rivers("2z3z1z8s2z") })).toEqual([false, true, false]);
  expect(declaredOf({ hand, rivers: rivers("2z3z1z8s2z*") })).toEqual([false, false, false]);
  expect(declaredOf({ hand: "234567m234p5688s1z", rivers: rivers("2z3z1z8s2z") })).toEqual([true, true, true]);
});

it("オーラスで、安くてもアガれば足りるときはダマにする", () => {
  const answer = (...scores: [number, number, number, number]) => declaredOf({ hand: "234567m234p5688s1z", roundNumber: 4, scores });
  expect(answer(24000, 29500, 30500, 16000)).toEqual([false, false, false]);
  expect(answer(24000, 35500, 24500, 16000)).toEqual([false, false, false]);
  // 2着にしかならなければ、待てるのはダマの多い人だけ
  expect(answer(31000, 29500, 38000, 1500)).toEqual([true, true, false]);
  // だれも30000点に届かなければ、アガっても対局が続く
  expect(answer(26000, 25500, 24500, 24000)).toEqual([true, true, true]);
});

it("ほとんどツモれない終わり際はリーチしない", () => {
  expect([15, 16, 17].map((turn) => declaredOf({ hand: "234567m234p5688s1z", rivers: riversUntil(turn) }))).toEqual([[true, true, true], [false, true, false], [false, false, false]]);
});

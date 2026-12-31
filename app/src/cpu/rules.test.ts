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
  expect(action).toMatchObject({ type: "discard", tile: "1z", riichi: false });
});

it("役のあるテンパイで、癖のない人はリーチし、ダマの多い人はダマにする", () => {
  const view = positionView({ ...quiet, rivers: [...quiet.rivers], hand: "234567m234p5688s1z" });
  const declared = (["plain", "manyRiichi", "manyDama"] as const).map((taste) => (play(view, taste) as { riichi: boolean }).riichi);
  expect(declared).toEqual([true, true, false]);
});

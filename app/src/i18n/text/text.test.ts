import { expect, it } from "vitest";
import { ja } from "./ja";
import { ko } from "./ko";

/** 値を入れる文も、その場の値で組んで調べる */
const SAMPLES: Record<string, unknown[][]> = {
  round: [[0, 1], [1, 4]],
  points: [[1000]], amount: [[25000], [-12000]], ruby: [[true], [false]], effects: [[true], [false]], voice: [[true], [false]], replayHands: [[true], [false]],
  discard: [["9s", false], ["0m", true], ["1z", false]],
  useName: [["chi", ["4p", "0p"]], ["kan", ["1z"]]],
  discardName: [["6s", "riichi"], ["6s", "dama"], ["6s", null]], rank: [[1]], shortRank: [[1]], honbaCount: [[2]], depositPoints: [[1000]],
  yakumanTimes: [[2]], allPay: [[4000]], split: [[2000, 4000]], fuHan: [[30, 2]], fu: [[30]], han: [[2]],
  discarder: [["나"], ["렌"]], pao: [["하루"]], nagashi: [[["나", "하루"]]], tenpaiCount: [[0], [2], [4]],
  notenPayment: [[{ notenCount: 1, payment: 3000, tenpaiCount: 3, income: 1000 }], [{ notenCount: 2, payment: 1500, tenpaiCount: 2, income: 1500 }]],
  pointRange: [[1000, 3900], [8000, 8000]], needs: [["2·5"]],
  yakuHan: [[1, null], [2, 1], [2, 2]], hanAnswer: [[2]], fuAnswer: [[30]], calledHan: [[2]],
  setReason: [[{ isQuad: true, isYaochu: true, isClosed: true, isRonFinish: false }], [{ isQuad: false, isYaochu: true, isClosed: false, isRonFinish: true }]],
  pairReason: [[[]], [["dragon"]], [["round", "seat"]]],
  waitReason: [["ryanmen", false], ["shanpon", false], ["kanchan", true], ["penchan", true], ["tanki", true]],
  fuRoundUp: [[40]], yakumanBase: [[2]], hanLimit: [[5, "만관"]], capped: [[2000]], times: [[1000, 1], [1000, 2]],
  hanRange: [[5, 5], [6, 7], [13, null]], shareReason: [[true, true], [true, false], [false, true], [false, false]],
  honbaDetail: [[1, true], [1, false]], depositsDetail: [[1, true], [2, false]],
  payers: [[[{ name: "하루", hand: 1000, honba: 100 }, { name: "나", hand: 0, honba: 300 }]]],
  paoReason: [["나", "다이산겐", true], ["하루", "다이산겐", false]],
  place: [[1]], deposits: [[1000]],
  title: [["하루"], ["렌"]], legend: [["하루", true], ["렌", false]],
  threat: [["하루"]], from: [["하루"]], footTiles: [[42]], ron: [["하루", "나"]], tsumo: [["나"]],
};

function textsOf(value: unknown, key = ""): string[] {
  if (typeof value === "string") return [value];
  if (typeof value === "function") return SAMPLES[key]!.map((args) => value(...args) as string);
  return Object.entries(value as object).flatMap(([name, each]) => textsOf(each, name));
}

it("writes the Korean screen without kana, kanji, Japanese punctuation or unresolved particles", () => {
  const texts = textsOf(ko);
  expect(texts.length).toBeGreaterThan(200);
  for (const text of texts) expect(text.replace(/\[([^\]]+) ([^\s\]]+)\]/g, "$1$2")).not.toMatch(/[\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Han}ー、。〜「」（）：＋＝　[\]]|undefined|NaN/u);
});

it.each([ja, ko])("ふりがなを付けられない所の文には、読みの印がない (%#)", ({ table: { dora: _, ...table }, furiten, controls, marks, winds, answer }) => {
  for (const text of textsOf({ table, furiten, controls, marks, winds, answer })) expect(text).not.toMatch(/[[\]]/);
});

it("keeps the Japanese screen free of Hangul", () => {
  for (const text of textsOf(ja)) expect(text.replace(/치|퐁|하루|렌|나|만관|다이산겐/g, "")).not.toMatch(/\p{Script=Hangul}|undefined|NaN|期待点(?!数)/u);
});

it("点数は、韓国語では三桁ごとに区切り、日本語では区切らない", () => {
  for (const text of textsOf(ko)) expect(text).not.toMatch(/\d{4}/);
  for (const text of textsOf(ja)) expect(text).not.toMatch(/\d,\d/);
  expect([ko.amount(-12000), ko.amount(900), ja.amount(25000)]).toEqual(["-12,000", "900", "25000"]);
});

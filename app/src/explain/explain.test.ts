import { describe, expect, test } from "vitest";
import { advise } from "../advisor";
import { EXAMPLES } from "../advisor/testing/examples";
import { roundViews } from "../advisor/testing/rounds";
import type { Advice } from "../advisor/types";
import { GLOSSARY, explain, numberReading, plainText, rubyOf } from "./index";
import type { Explanation, Inline } from "./types";

const examples = Object.fromEntries(Object.entries(EXAMPLES).map(([name, view]) => [name, advise(view)!])) as
  Record<keyof typeof EXAMPLES, Advice>;
const random = [1, 2, 3, 4, 5, 6, 7, 8].flatMap((seed) =>
  roundViews(seed).filter((_, index) => index % 7 === seed % 7).map((view) => advise(view)!));

function allInlines(explanation: Explanation): Inline[][] {
  const sentences = [
    explanation.goal, ...explanation.summary, ...explanation.notices, ...explanation.ranking.map(({ headline }) => headline),
    ...Object.values(explanation.cards).flatMap(({ merits, demerits, safety, conditions }) => [...merits, ...demerits, ...safety, ...conditions]),
  ];
  return [
    ...sentences.map(({ inlines }) => inlines), ...explanation.recommended, explanation.discardVerdict,
    ...(explanation.planVerdict ? [explanation.planVerdict] : []),
    ...explanation.ranking.map(({ title }) => title), ...Object.values(explanation.cards).map(({ title }) => title),
  ];
}

const card = (name: keyof typeof EXAMPLES, title: string) =>
  Object.values(explain(examples[name]).cards).find((each) => plainText(each.title) === title)!;
const texts = (sentences: { inlines: Inline[] }[]) => sentences.map(({ inlines }) => plainText(inlines));
const summary = (name: keyof typeof EXAMPLES) => texts(explain(examples[name]).summary);

describe("ふりがな", () => {
  const inlines = [...Object.values(examples), ...random].flatMap((advice) => allInlines(explain(advice)));
  const rawTexts = [...new Set(inlines.flat().flatMap((inline) => (inline.t === "text" ? [inline.s] : [])))];

  test("読みのある用語は、文字のまま書かない", () => {
    const terms = Object.values(GLOSSARY).filter(({ reading }) => reading !== null).map(({ text }) => text);
    const leaked = rawTexts.filter((raw) => terms.some((term) => raw.includes(term)));
    expect(leaked).toEqual([]);
  });

  test("1枚の牌の名前は、文字のまま書かない", () => {
    expect(rawTexts.filter((raw) => /(?<![0-9・])[0-9][萬筒索]|[白發中](?!央)/.test(raw))).toEqual([]);
  });

  test("翻訳調の文と、使わないと決めた表記がない", () => {
    const banned = /リャンリャン|和了|聴|筋|維持|明確|おすすめ|undefined|NaN|null/;
    expect(inlines.map((each) => plainText(each)).filter((text) => banned.test(text))).toEqual([]);
  });

  test("複数枚の形には読みを付けない", () => {
    for (const inline of inlines.flat()) if (inline.t === "tiles") expect(rubyOf(inline).reading).toBeNull();
  });

  test("1枚、赤5、字牌、翻の読み", () => {
    const readings = ["1m", "2p", "9s", "7p", "0p", "3z", "6z"].map((face) => rubyOf({ t: "tile", face }).reading);
    expect(readings).toEqual(["イーワン", "リャンピン", "キューソー", "チーピン", "アカウーピン", "シャー", "ハツ"]);
    expect([1, 2, 3].map((han) => numberReading(han, "翻"))).toEqual(["イーハン", "リャンハン", null]);
  });
});

test("すべての候補に一行の理由とカードがある", () => {
  for (const advice of [...Object.values(examples), ...random]) {
    const { ranking, cards } = explain(advice);
    expect(ranking).toHaveLength(advice.candidates.length);
    for (const { candidateId, headline } of ranking) {
      expect(plainText(headline.inlines)).not.toBe("");
      expect(cards[candidateId]).toBeDefined();
    }
  }
});

test("③ スジでは、消えた両面と残る待ちを一緒に伝える", () => {
  expect(texts(card("three", "7筒切り").safety)).toEqual([
    "7筒は4筒のスジなので、北家の56筒の両面待ちには当たりません。" +
    "ただし、89筒のペンチャン、68筒のカンチャン、シャンポン、単騎には当たることがあります。当たるパターンは26通りです（放銃率ではありません）。",
  ]);
  expect(summary("three")).toContain("4筒は北家の現物です。");
  expect(summary("three")).toContain("4筒は2枚あるので、2巡しのげます。");
});

test("④ 壁と端のスジは、シャンポンと単騎だけが残る", () => {
  expect(texts(card("four", "9索切り").safety)[0]).toContain("8索が4枚とも見えているので、78索の両面待ちには当たりません。当たるのはシャンポン、単騎だけです。");
  expect(texts(card("four", "1萬切り").safety)[0]).toContain("1萬は4萬のスジなので");
});

test("⑤ 現物で回す文と、無スジの根拠", () => {
  const { ranking, planVerdict } = explain(examples.five);
  expect(plainText(ranking[0]!.headline.inlines)).toBe("西家の現物で、イーシャンテンのまま回せる");
  expect(plainText(planVerdict!)).toBe("押し引き：回し打ち");
  expect(texts(card("five", "2索切り").safety)[0]).toBe(
    "5索が通っていないので、34索の両面待ちに当たる可能性があります。当たるパターンは24通りです（放銃率ではありません）。");
});

test("⑥ 目標と逆転の条件", () => {
  const { goal } = explain(examples.six);
  expect(plainText(goal.inlines)).toBe("目標：トップ終了 — どのアガリでも条件を満たします");
  expect(summary("six")).toContain("1000点のアガリでもトップ終了です。");
});

test("⑨ 役のないチーは、アガれないと先に伝える", () => {
  const call = card("nine", "23筒でチー → 北切り");
  expect(texts(call.demerits)[0]).toBe("今の形では役がなく、アガれない");
  expect(texts(explain(examples.nine).ranking.map(({ headline }) => headline))).toContain("今の形では役がなく、アガれない");
});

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

describe("후리가나", () => {
  const inlines = [...Object.values(examples), ...random].flatMap((advice) => allInlines(explain(advice)));
  const rawTexts = [...new Set(inlines.flat().flatMap((inline) => (inline.t === "text" ? [inline.s] : [])))];

  test("읽기가 있는 용어는 글자 그대로 쓰지 않는다", () => {
    const terms = Object.values(GLOSSARY).filter(({ reading }) => reading !== null).map(({ text }) => text);
    const leaked = rawTexts.filter((raw) => terms.some((term) => raw.includes(term)));
    expect(leaked).toEqual([]);
  });

  test("한 장짜리 패 이름은 글자 그대로 쓰지 않는다", () => {
    expect(rawTexts.filter((raw) => /(?<![0-9・])[0-9][萬筒索]|[白發中](?!央)/.test(raw))).toEqual([]);
  });

  test("번역투와 쓰지 않기로 한 표기가 없다", () => {
    const banned = /リャンリャン|和了|聴|筋|維持|明確|おすすめ|undefined|NaN|null/;
    expect(inlines.map((each) => plainText(each)).filter((text) => banned.test(text))).toEqual([]);
  });

  test("여러 장짜리 모양에는 읽기를 붙이지 않는다", () => {
    for (const inline of inlines.flat()) if (inline.t === "tiles") expect(rubyOf(inline).reading).toBeNull();
  });

  test("한 장, 적5, 자패, 판의 읽기", () => {
    const readings = ["1m", "2p", "9s", "7p", "0p", "3z", "6z"].map((face) => rubyOf({ t: "tile", face }).reading);
    expect(readings).toEqual(["イーワン", "リャンピン", "キューソー", "チーピン", "アカウーピン", "シャー", "ハツ"]);
    expect([1, 2, 3].map((han) => numberReading(han, "翻"))).toEqual(["イーハン", "リャンハン", null]);
  });
});

test("모든 후보에 한 줄 이유와 카드가 있다", () => {
  for (const advice of [...Object.values(examples), ...random]) {
    const { ranking, cards } = explain(advice);
    expect(ranking).toHaveLength(advice.candidates.length);
    for (const { candidateId, headline } of ranking) {
      expect(plainText(headline.inlines)).not.toBe("");
      expect(cards[candidateId]).toBeDefined();
    }
  }
});

test("③ 스지에는 막힌 양면과 남는 대기를 함께 알려준다", () => {
  expect(texts(card("three", "7筒切り").safety)).toEqual([
    "7筒は4筒のスジなので、北家の56筒の両面待ちには当たりません。" +
    "ただし、89筒のペンチャン、68筒のカンチャン、シャンポン、単騎には当たることがあります。当たるパターンは26通りです（放銃率ではありません）。",
  ]);
  expect(summary("three")).toContain("4筒は北家の現物です。");
  expect(summary("three")).toContain("4筒は2枚あるので、2巡しのげます。");
});

test("④ 벽과 끝 스지는 샨퐁과 단기만 남는다", () => {
  expect(texts(card("four", "9索切り").safety)[0]).toContain("8索が4枚とも見えているので、78索の両面待ちには当たりません。当たるのはシャンポン、単騎だけです。");
  expect(texts(card("four", "1萬切り").safety)[0]).toContain("1萬は4萬のスジなので");
});

test("⑤ 현물로 돌아가는 문장과 무스지의 근거", () => {
  const { ranking, planVerdict } = explain(examples.five);
  expect(plainText(ranking[0]!.headline.inlines)).toBe("西家の現物で、イーシャンテンのまま回せる");
  expect(plainText(planVerdict!)).toBe("押し引き：回し打ち");
  expect(texts(card("five", "2索切り").safety)[0]).toBe(
    "5索が通っていないので、34索の両面待ちに当たる可能性があります。当たるパターンは24通りです（放銃率ではありません）。");
});

test("⑥ 목표와 역전 조건", () => {
  const { goal } = explain(examples.six);
  expect(plainText(goal.inlines)).toBe("目標：トップ終了 — どのアガリでも条件を満たします");
  expect(summary("six")).toContain("1000点のアガリでもトップ終了です。");
});

test("⑨ 역이 없는 치는 아가리할 수 없다고 먼저 알린다", () => {
  const call = card("nine", "23筒でチー → 北切り");
  expect(texts(call.demerits)[0]).toBe("今の形では役がなく、アガれない");
  expect(texts(explain(examples.nine).ranking.map(({ headline }) => headline))).toContain("今の形では役がなく、アガれない");
});

import { expect, test, vi } from "vitest";
import { advise } from "../advisor";
import { positionView } from "../advisor/testing/position";
import { roundViews } from "../advisor/testing/rounds";
import type { Advice, Candidate, ReasonCode } from "../advisor/types";
import { explain, explainHints, plainText } from "./index";
import type { Sentence } from "./types";

vi.setConfig({ testTimeout: 120_000 });

const views = [1, 2, 3, 4, 5, 6, 7, 8].flatMap((seed) => roundViews(seed).filter((_, index) => index % 6 === seed % 6));
const far = [roundViews(7)[5]!, roundViews(11)[13]!];
const advices = views.map((view) => advise(view)!);
const COMPARED: ReasonCode[] =
  ["UKEIRE_LESS", "UKEIRE_MORE", "WAIT_LESS", "VALUE_LESS", "VALUE_MORE", "ALMOST_EQUAL", "WORTH_COST"];

const all = (advice: Advice) => Object.values(explainHints(advice));
const texts = (sentences: Sentence[]) => sentences.map(({ inlines }) => plainText(inlines));
const discardOf = ({ steps }: Candidate) => {
  const [first] = steps;
  return first.type === "discard" ? first : null;
};

test("6萬2枚を分けると、対子が崩れて受け入れを失うと伝える", () => {
  const advice = advise(positionView({
    rivers: ["", "", "", ""], hand: "4066m2334p1069s14z",
    me: "南", dora: "9m", drawn: "6s",
  }))!;
  const six = advice.candidates.find((candidate) => discardOf(candidate)?.tile === "6m")!;
  const { demerits } = explainHints(advice)[six.id]!;
  expect(texts(demerits)).toContain("6萬の対子が崩れる");
  expect(demerits.map(({ code }) => code)).toContain("UKEIRE_LOST");
});

test("比較の理由と、ほかの候補の名前が出ない", () => {
  for (const advice of advices) {
    for (const { merits, demerits, safety, noYaku } of all(advice)) {
      const sentences = [...merits, ...demerits, ...safety, ...(noYaku ? [noYaku] : [])];
      expect(sentences.filter(({ code }) => code === null || COMPARED.includes(code))).toEqual([]);
      expect(texts(sentences).filter((text) => /切り|より|推奨|候補|同率|1位|回せる/.test(text))).toEqual([]);
    }
  }
});

test("順位、方針、比較の理由を入れ替えても、ヒントは同じ", () => {
  for (const advice of advices) {
    const disguised: Advice = {
      ...advice,
      ranking: [...advice.ranking].reverse().map((entry, index) => ({ ...entry, rank: index + 1 })),
      candidates: advice.candidates.map((candidate): Candidate => ({ ...candidate, plan: "push", reasons: [] })),
      flips: [], standardTop: null, discardConfidence: "split", planConfidence: "split",
    };
    expect(explainHints(disguised)).toEqual(explainHints(advice));
  }
});

test("打ち方の設定で1位が変わっても、ヒントは同じ", () => {
  let changed = 0;
  // 打ち方で順位が変わるのは遠い手だけなので、そこで変わる局面も足す
  for (const [index, view] of [...views, ...far].entries()) {
    const other = advise(view, { firstPlaceDrive: "low", bigLossAversion: "high" })!;
    const usual = advices[index] ?? advise(view)!;
    if (other.ranking[0]!.candidateId !== usual.ranking[0]!.candidateId) changed++;
    expect(explainHints(other)).toEqual(explainHints(usual));
  }
  expect(changed).toBeGreaterThan(0);
});

test("形や受け入れを失う打牌では、短所が空にならない", () => {
  let checked = 0;
  for (const advice of advices.filter(({ kind }) => kind === "turn")) {
    const hints = explainHints(advice);
    const discards = advice.candidates.filter((candidate) => discardOf(candidate));
    const shanten = Math.min(...discards.map((candidate) => candidate.shanten));
    const widest = Math.max(...discards.filter((candidate) => candidate.shanten === shanten).map(({ ukeire }) => ukeire.total));
    for (const candidate of discards) {
      const isLosing = candidate.shanten > shanten || candidate.ukeire.total < widest ||
        candidate.reasons.some(({ code }) => code === "SHAPE_BROKEN" || code === "DORA_LOST");
      if (!isLosing) continue;
      checked++;
      expect([candidate.id, hints[candidate.id]!.demerits.length]).not.toEqual([candidate.id, 0]);
    }
  }
  expect(checked).toBeGreaterThan(100);
});

test("すべての理由の文にコードがあり、結論にはない", () => {
  for (const advice of advices) {
    const { cards, ranking, summary, goal } = explain(advice);
    for (const { merits, demerits, safety } of Object.values(cards)) {
      expect([...merits, ...demerits, ...safety].every(({ code }) => code !== null)).toBe(true);
    }
    expect(ranking.every(({ headline }) => headline.code !== null)).toBe(true);
    expect([goal.code, summary[0]!.code]).toEqual([null, null]);
  }
});

import { expect, test, vi } from "vitest";
import { advise } from "../advisor";
import { positionView } from "../advisor/testing/position";
import { roundViews } from "../advisor/testing/rounds";
import type { Advice, Candidate, ReasonCode } from "../advisor/types";
import { explain, explainHints, plainText } from "./index";
import type { Sentence } from "./types";

vi.setConfig({ testTimeout: 120_000 });

const views = [1, 2, 3, 4, 5, 6, 7, 8].flatMap((seed) => roundViews(seed).filter((_, index) => index % 6 === seed % 6));
const advices = views.map((view) => advise(view)!);
const COMPARED: ReasonCode[] =
  ["UKEIRE_LESS", "UKEIRE_MORE", "WAIT_LESS", "VALUE_LESS", "VALUE_MORE", "ALMOST_EQUAL", "WORTH_COST"];

const all = (advice: Advice) => Object.values(explainHints(advice));
const texts = (sentences: Sentence[]) => sentences.map(({ inlines }) => plainText(inlines));
const discardOf = ({ steps }: Candidate) => {
  const [first] = steps;
  return first.type === "discard" ? first : null;
};

test("6만 두 장을 가르면 대자가 무너지고 유효패를 잃는다고 알린다", () => {
  const advice = advise(positionView({
    rivers: ["", "", "", ""], hand: "4066m2334p1069s14z",
    me: "南", dora: "9m", drawn: "6s",
  }))!;
  const six = advice.candidates.find((candidate) => discardOf(candidate)?.tile === "6m")!;
  const { demerits } = explainHints(advice)[six.id]!;
  expect(texts(demerits)).toContain("6萬の対子が崩れる");
  expect(demerits.map(({ code }) => code)).toContain("UKEIRE_LOST");
});

test("비교하는 이유와 다른 후보의 이름이 나오지 않는다", () => {
  for (const advice of advices) {
    for (const { merits, demerits, safety, noYaku } of all(advice)) {
      const sentences = [...merits, ...demerits, ...safety, ...(noYaku ? [noYaku] : [])];
      expect(sentences.filter(({ code }) => code === null || COMPARED.includes(code))).toEqual([]);
      expect(texts(sentences).filter((text) => /切り|より|推奨|候補|同率|1位|回せる/.test(text))).toEqual([]);
    }
  }
});

test("순위, 방침, 비교 이유를 뒤바꿔도 힌트는 같다", () => {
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

test("성향 때문에 1위가 바뀌어도 힌트는 같다", () => {
  let changed = 0;
  for (const [index, view] of views.entries()) {
    const other = advise(view, { firstPlaceDrive: "low", bigLossAversion: "high" })!;
    if (other.ranking[0]!.candidateId !== advices[index]!.ranking[0]!.candidateId) changed++;
    expect(explainHints(other)).toEqual(explainHints(advices[index]!));
  }
  expect(changed).toBeGreaterThan(0);
});

test("형태나 유효패를 잃는 타패에는 단점이 비어 있지 않다", () => {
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

test("모든 이유 문장에 코드가 있고, 결론에는 없다", () => {
  for (const advice of advices) {
    const { cards, ranking, summary, goal } = explain(advice);
    for (const { merits, demerits, safety } of Object.values(cards)) {
      expect([...merits, ...demerits, ...safety].every(({ code }) => code !== null)).toBe(true);
    }
    expect(ranking.every(({ headline }) => headline.code !== null)).toBe(true);
    expect([goal.code, summary[0]!.code]).toEqual([null, null]);
  }
});

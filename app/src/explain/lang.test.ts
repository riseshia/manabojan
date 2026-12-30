import { expect, test, vi } from "vitest";
import { advise } from "../advisor";
import { EXAMPLES } from "../advisor/testing/examples";
import { roundViews } from "../advisor/testing/rounds";
import type { Advice, Style } from "../advisor/types";
import { LANGS, type Lang, explain, explainHints, glossaryOf, plainText, rubyOf } from "./index";
import { type Phrasebook, bookOf } from "./phrasebook";
import { isKorean, koreanProblems, skeletonOf, wrongJosa } from "./testing/checks";

vi.setConfig({ testTimeout: 120_000 });

const CAUTIOUS: Style = { firstPlaceDrive: "low", bigLossAversion: "high" };
/** 문장 틀을 하나도 빠짐없이 쓰게 되는 국면들. 틀을 늘렸는데 여기서 안 쓰이면 국면을 더한다 */
const COVERING: [seed: number, index: number][] = [
  [50170, 47], [50079, 82], [50022, 6], [50099, 38], [50115, 53], [50011, 48], [50002, 36], [50008, 57], [50095, 37], [50004, 45],
];
const covering = COVERING.map(([seed, index]) => advise(roundViews(seed)[index]!, (seed + index) % 4 === 0 ? CAUTIOUS : undefined)!);
const random = [21, 22, 23, 24, 25, 26, 27, 28].flatMap((seed) =>
  roundViews(seed).filter((_, index) => index % 5 === seed % 5).map((view) => advise(view)!));
const advices = [...covering, ...Object.values(EXAMPLES).map((view) => advise(view)!), ...random];
const say = (advice: Advice, lang: Lang) => ({ explanation: explain(advice, lang), hints: explainHints(advice, lang) });

const unreachable = (lang: Lang) => bookOf(lang).goal.unreachable({ target: 1, cheap: { type: "stays", place: 3 } });

test.each(LANGS)("%s: 모든 문장 틀이 실제 국면에서 쓰인다", (lang) => {
  const { basis: _, ...sections } = bookOf(lang);
  const spies = Object.entries(sections).flatMap(([section, phrases]) =>
    Object.entries(phrases).filter(([, phrase]) => typeof phrase === "function")
      .map(([name]) => ({ name: `${section}.${name}`, spy: vi.spyOn(phrases as Phrasebook["reasons"], name as keyof Phrasebook["reasons"]) })));
  for (const advice of covering) say(advice, lang);
  const unused = spies.filter(({ spy }) => spy.mock.calls.length === 0).map(({ name }) => name);
  for (const { spy } of spies) spy.mockRestore();
  // 한 번의 화료로 어디에도 닿지 않는 국면은 드물어서 아래에서 따로 읽는다.
  expect(unused).toEqual(["goal.unreachable"]);
});

test("언어를 주지 않으면 일본어다", () => {
  for (const advice of covering) {
    expect(explain(advice)).toEqual(explain(advice, "ja"));
    expect(explainHints(advice)).toEqual(explainHints(advice, "ja"));
  }
});

test("두 언어는 같은 이유를 같은 순서로 말하고, 같은 패와 숫자를 댄다", () => {
  for (const advice of advices) expect(skeletonOf(say(advice, "ko"))).toEqual(skeletonOf(say(advice, "ja")));
});

test("한국어에는 가나와 한자가 섞이지 않고, 조사가 앞말에 맞는다", () => {
  expect(advices.flatMap((advice) => koreanProblems(say(advice, "ko")))).toEqual([]);
  expect(plainText(unreachable("ko"), "ko")).toBe("목표: 1위로 끝내기 — 싼 화료로는 3위 그대로 끝나요. 한 번의 화료로는 닿지 않아요.");
  expect(plainText(unreachable("ja"))).toBe("目標：トップ終了 — 安いアガリでは3着のまま終わります。一度のアガリでは届きません。");
});

test("조사 검사는 어긋난 조사를 찾아낸다", () => {
  const after = (face: string, s: string) => wrongJosa([{ t: "tile", face }, { t: "text", s }]);
  expect([after("9p", "를 버려요"), after("3z", "은 현물"), after("6z", "으로"), after("9p", "을 버려요")]).toEqual([["9통를 버려요"], ["서은 현물"], ["발으로"], []]);
});

test("남은 대기가 없으면 패 이름 자리를 비워 두지 않는다", () => {
  const { body } = bookOf("ko").reasons.waitLess({ kinds: [], count: 0, diff: 6, top: [{ t: "tile", face: "5m" }] });
  expect(plainText(body, "ko")).toBe("남은 대기는 0장으로, 5만보다 6장 적어요.");
});

test("한국어 용어 설명과 이름표에도 일본어가 없고, 읽기가 붙지 않는다", () => {
  for (const { text, meaning, reading } of Object.values(glossaryOf("ko"))) {
    expect([text, meaning].every(isKorean)).toBe(true);
    expect(reading).toBeNull();
  }
  expect(Object.values(bookOf("ko").basis)).toEqual(["계산값", "추정"]);
  for (const face of ["1m", "0p", "9s", "6z"]) expect(rubyOf({ t: "tile", face }, "ko").reading).toBeNull();
  expect(["1m", "9p", "3s", "0m", "1z", "6z"].map((face) => rubyOf({ t: "tile", face }, "ko").text)).toEqual(["1만", "9통", "3삭", "적5만", "동", "발"]);
  expect(rubyOf({ t: "num", value: 1, unit: "翻" }, "ko")).toEqual({ text: "1판", reading: null });
});

test("한국어 후보 이름과 요약", () => {
  const { explanation } = say(advise(EXAMPLES.five)!, "ko");
  expect(plainText(explanation.ranking[0]!.headline.inlines, "ko")).toBe("서가의 현물이고, 이샹텐을 지킬 수 있다");
  expect(plainText(explanation.planVerdict!, "ko")).toBe("공수 판단: 돌려치기");
});

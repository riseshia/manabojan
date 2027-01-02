import { expect, test, vi } from "vitest";
import { advise } from "../advisor";
import { EXAMPLES } from "../advisor/testing/examples";
import { roundViews } from "../advisor/testing/rounds";
import type { Advice, Style } from "../advisor/types";
import { LANGS, type Lang, explain, explainHints, glossaryOf, plainText, rubyOf } from "./index";
import { ROUND_TERMS_KO } from "./glossary";
import { shantenName } from "./names";
import { type Phrasebook, bookOf } from "./phrasebook";
import { isKorean, koreanProblems, skeletonOf, wrongJosa } from "./testing/checks";
import { YAKU_RUBIES } from "./yaku";

vi.setConfig({ testTimeout: 120_000 });

const CAUTIOUS: Style = { firstPlaceDrive: "low", bigLossAversion: "high" };
/** 文の型を一つ残らず使う局面。型を増やしてここで使われなければ、局面を足す */
const COVERING: [seed: number, index: number][] = [
  [50158, 37], [50083, 56], [50159, 5], [50066, 49], [50119, 66], [50008, 65], [50085, 51], [50013, 58], [50065, 34], [50095, 37],
  [50011, 60], [50004, 45], [27, 37],
];
const covering = COVERING.map(([seed, index]) => advise(roundViews(seed)[index]!, (seed + index) % 4 === 0 ? CAUTIOUS : undefined)!);
// 打ち方や点数が変わると1位が変わる、遠い手
covering.push(...[roundViews(1)[3]!, roundViews(3)[0]!, roundViews(7)[5]!, roundViews(7)[12]!, { ...roundViews(8)[0]!, roundNumber: 3 as const }].map((view) => advise(view, CAUTIOUS)!));
const random = [21, 22, 23, 24, 25, 26, 27, 28].flatMap((seed) =>
  roundViews(seed).filter((_, index) => index % 5 === seed % 5).map((view) => advise(view)!));
const advices = [...covering, ...Object.values(EXAMPLES).map((view) => advise(view)!), ...random];
const say = (advice: Advice, lang: Lang) => ({ explanation: explain(advice, lang), hints: explainHints(advice, lang) });

const unreachable = (lang: Lang) => bookOf(lang).goal.unreachable({ target: 1, cheap: { type: "stays", place: 3 } });

test.each(LANGS)("%s: すべての文の型が実際の局面で使われる", (lang) => {
  const { basis: _, ...sections } = bookOf(lang);
  const spies = Object.entries(sections).flatMap(([section, phrases]) =>
    Object.entries(phrases).filter(([, phrase]) => typeof phrase === "function")
      .map(([name]) => ({ name: `${section}.${name}`, spy: vi.spyOn(phrases as Phrasebook["reasons"], name as keyof Phrasebook["reasons"]) })));
  for (const advice of covering) say(advice, lang);
  const unused = spies.filter(({ spy }) => spy.mock.calls.length === 0).map(({ name }) => name);
  for (const { spy } of spies) spy.mockRestore();
  // 打ち方の設定だけで1位が入れ替わる局面は、遠い手でもまれ。
  // 一度のアガリではどこにも届かない局面はまれなので、下で別に読む。
  // 待ちの数と相手の種類で1位が変わる条件は、先を読んで順位を付ける番では調べない。
  expect(unused).toEqual(["conditions.style", "conditions.moreWaits", "conditions.fewerWaits", "conditions.riichiByDealer", "conditions.riichiByNonDealer", "goal.unreachable"]);
});

test("言語を渡さなければ日本語になる", () => {
  for (const advice of covering) {
    expect(explain(advice)).toEqual(explain(advice, "ja"));
    expect(explainHints(advice)).toEqual(explainHints(advice, "ja"));
  }
});

test("二つの言語は、同じ理由を同じ順番で伝え、同じ牌と数字を挙げる", () => {
  for (const advice of advices) expect(skeletonOf(say(advice, "ko"))).toEqual(skeletonOf(say(advice, "ja")));
});

test("韓国語に仮名と漢字が混ざらず、助詞が前の語に合う", () => {
  expect(advices.flatMap((advice) => koreanProblems(say(advice, "ko")))).toEqual([]);
  expect(plainText(unreachable("ko"), "ko")).toBe("목표: 1위로 끝내기 — 싼 화료로는 3위 그대로 끝나요. 한 번의 화료로는 닿지 않아요.");
  expect(plainText(unreachable("ja"))).toBe("目標：トップ終了 — 安いアガリでは3着のまま終わります。一度のアガリでは届きません。");
});

test("助詞の検査は、合わない助詞を見つける", () => {
  const after = (face: string, s: string) => wrongJosa([{ t: "tile", face }, { t: "text", s }]);
  expect([after("9p", "를 버려요"), after("3z", "은 현물"), after("6z", "으로"), after("9p", "을 버려요")]).toEqual([["9통를 버려요"], ["서은 현물"], ["발으로"], []]);
});

test("残りの待ちがなければ、牌の名前の場所を空けておかない", () => {
  const bodyIn = (lang: Lang) =>
    plainText(bookOf(lang).reasons.waitLess({ kinds: [], count: 0, diff: 6, top: [{ t: "tile", face: "5m" }] }).body, lang);
  expect(bodyIn("ko")).toBe("남은 대기는 0장으로, 5만보다 6장 적어요.");
  expect(bodyIn("ja")).toBe("残りの待ちは0枚で、5萬より6枚少なくなります。");
});

test("韓国語の用語、役の名前、読みにも日本語の文字がなく、名前と同じ読みは付けない", () => {
  expect(Object.values(glossaryOf("ko")).map(({ meaning }) => meaning).every(isKorean)).toBe(true);
  for (const { text, reading } of [...Object.values(glossaryOf("ko")), ...Object.values(YAKU_RUBIES.ko), ...Object.values(ROUND_TERMS_KO)]) {
    expect(isKorean(text + (reading ?? ""))).toBe(true);
    expect(reading).not.toBe(text);
  }
  expect(Object.values(bookOf("ko").basis)).toEqual(["계산값", "추정"]);
  expect(["1m", "2p", "9s", "0m", "0p"].map((face) => rubyOf({ t: "tile", face }, "ko").reading)).toEqual(["이완", "량핀", "큐소", "아카우완", "아카우핀"]);
  expect(["1z", "2z", "3z", "4z", "5z", "6z", "7z"].map((face) => rubyOf({ t: "tile", face }, "ko").reading))
    .toEqual(["톤", "난", "샤", "페", "하쿠", "하츠", "춘"]);
  expect(rubyOf({ t: "tile", face: "9s" }).reading).toBe("キューソー");
  expect(rubyOf({ t: "tiles", faces: ["4p", "5p"] }, "ko").reading).toBeNull();
  expect(["1m", "9p", "3s", "0m", "1z", "6z"].map((face) => rubyOf({ t: "tile", face }, "ko").text)).toEqual(["1만", "9통", "3삭", "적5만", "동", "발"]);
  expect(rubyOf({ t: "num", value: 1, unit: "翻" }, "ko")).toEqual({ text: "1판", reading: null });
});

test("遠いシャンテンも、数字ではなく音で書く", () => {
  expect([1, 3, 4, 6].map((shanten) => plainText(shantenName(shanten, "ko"), "ko"))).toEqual(["이샹텐", "산샹텐", "스샹텐", "로샹텐"]);
});

test("韓国語の候補の名前と要約", () => {
  const { explanation } = say(advise(EXAMPLES.five)!, "ko");
  expect(plainText(explanation.ranking[0]!.headline.inlines, "ko")).toBe("이샹텐 그대로");
  expect(plainText(explanation.planVerdict!, "ko")).toBe("공수판단: 뚫기");
});

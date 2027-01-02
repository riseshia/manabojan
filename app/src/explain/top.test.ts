import { expect, test, vi } from "vitest";
import { advise } from "../advisor";
import { EXAMPLES } from "../advisor/testing/examples";
import { roundViews } from "../advisor/testing/rounds";
import type { Advice, Candidate, ReasonCode } from "../advisor/types";
import { explain, plainText } from "./index";

vi.setConfig({ testTimeout: 120_000 });

const views = [...Object.values(EXAMPLES), ...[11, 12, 13, 14, 15, 16, 17, 18].flatMap((seed) =>
  roundViews(seed).filter((_, index) => index % 5 === seed % 5))];
const advices = views.map((view) => advise(view)!);
const topsOf = ({ ranking, candidates }: Advice) => ranking.filter(({ rank }) => rank === 1)
  .map(({ candidateId, headline }) => ({ headline, candidate: candidates.find(({ id }) => id === candidateId)! }));
const has = ({ reasons }: Candidate, code: ReasonCode) => reasons.some((reason) => reason.code === code);

test("1位の一行の理由は自分に有利な事実で、自分自身とは比べない", () => {
  for (const advice of advices) {
    const { ranking } = explain(advice);
    for (const { headline } of topsOf(advice)) {
      expect(headline.code).not.toBe("ALMOST_EQUAL");
      if (headline.code !== "CALL_NO_YAKU") expect(headline.side).toBe("pro");
    }
    for (const { title, headline } of ranking) expect(plainText(headline.inlines)).not.toContain(plainText(title));
  }
});

test("1位がシャンテンを戻すか形を崩すなら、要約で伝える", () => {
  let told = 0;
  for (const advice of advices) {
    const said = explain(advice).summary.map(({ code }) => code);
    for (const { candidate } of topsOf(advice).slice(0, 3)) {
      const cost = has(candidate, "SHANTEN_BACK") ? "SHANTEN_BACK" : has(candidate, "SHAPE_BROKEN") ? "SHAPE_BROKEN" : null;
      if (!cost) continue;
      told++;
      expect(said).toContain(cost);
      if (has(candidate, "WORTH_COST") && candidate.plan !== "fold") expect(said).toContain("WORTH_COST");
    }
  }
  expect(told).toBeGreaterThan(5);
});

test("危険な牌を1位に勧めるなら、要約で危険と、それでも押す理由を伝える", () => {
  const text = explain(advise(EXAMPLES.seven)!).summary.map(({ inlines }) => plainText(inlines)).join("");
  expect(text).toMatch(/ただし、5索が通っていないので.*それでも、アガリ率は約\d+%/);
});

test("リーチがないときにシャンテンを戻す1位には、それでも良い理由がある", () => {
  for (const advice of advices) {
    // 同率で並ぶ牌は勧める文を書かないので、勧める一枚だけを見る
    for (const { candidate } of topsOf(advice).slice(0, 1)) {
      if (candidate.plan === "build" && has(candidate, "SHANTEN_BACK")) expect([candidate.id, has(candidate, "WORTH_COST")]).toEqual([candidate.id, true]);
    }
  }
});

test("鳴きの順位が暫定だという知らせは、鳴けるときだけ出る", () => {
  const calls = Array.from({ length: 12 }, (_, seed) => roundViews(seed + 30)).flat().filter(({ respondingTo }) => respondingTo !== null);
  const canCall = (view: (typeof calls)[number]) => view.legalActions.some(({ type }) => type === "pon" || type === "chi");
  const ronOnly = calls.filter((view) => !canCall(view));
  expect(ronOnly.length).toBeGreaterThan(0);
  for (const view of [...ronOnly, ...calls.filter(canCall).slice(0, 15)]) {
    const { limits, candidates } = advise(view)!;
    expect(limits.some(({ code }) => code === "CALL_RANKING_PROVISIONAL")).toBe(canCall(view));
    if (!canCall(view)) expect(candidates.some((candidate) => has(candidate, "CALL_COMPARED"))).toBe(false);
  }
});

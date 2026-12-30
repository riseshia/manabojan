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

test("1위의 한 줄 이유는 자기에게 유리한 사실이고, 자기 자신과 견주지 않는다", () => {
  for (const advice of advices) {
    const { ranking } = explain(advice);
    for (const { headline } of topsOf(advice)) {
      expect(headline.code).not.toBe("ALMOST_EQUAL");
      if (headline.code !== "CALL_NO_YAKU") expect(headline.side).toBe("pro");
    }
    for (const { title, headline } of ranking) expect(plainText(headline.inlines)).not.toContain(plainText(title));
  }
});

test("1위가 샹텐을 되돌리거나 형태를 깨면 요약이 말한다", () => {
  let told = 0;
  for (const advice of advices.filter(({ discardConfidence }) => discardConfidence !== "outOfScope")) {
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

test("위험한 패를 1위로 권하면 요약이 위험과 그래도 미는 까닭을 말한다", () => {
  const text = explain(advise(EXAMPLES.seven)!).summary.map(({ inlines }) => plainText(inlines)).join("");
  expect(text).toMatch(/ただし、5索が通っていないので.*それでも、アガリ率は約\d+%/);
});

test("리치가 없을 때 샹텐을 되돌리는 1위에는 그래도 나은 까닭이 있다", () => {
  for (const advice of advices) {
    for (const { candidate } of topsOf(advice)) {
      if (candidate.plan === "build" && has(candidate, "SHANTEN_BACK")) expect([candidate.id, has(candidate, "WORTH_COST")]).toEqual([candidate.id, true]);
    }
  }
});

test("울기 순위가 잠정이라는 알림은 울 수 있을 때만 나온다", () => {
  const calls = Array.from({ length: 12 }, (_, seed) => roundViews(seed + 30)).flat().filter(({ respondingTo }) => respondingTo !== null);
  const canCall = (view: (typeof calls)[number]) => view.legalActions.some(({ type }) => type === "pon" || type === "chi");
  const ronOnly = calls.filter((view) => !canCall(view));
  expect(ronOnly.length).toBeGreaterThan(0);
  for (const view of [...ronOnly, ...calls.filter(canCall).slice(0, 15)]) {
    const { limits, candidates } = advise(view)!;
    expect(limits.some(({ code }) => code === "CALL_RANKING_PROVISIONAL")).toBe(canCall(view));
    if (!canCall(view)) expect(candidates.some((candidate) => has(candidate, "MENZEN_KEPT"))).toBe(false);
  }
});

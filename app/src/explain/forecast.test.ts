import { expect, test, vi } from "vitest";
import { advise } from "../advisor";
import { EXAMPLES } from "../advisor/testing/examples";
import { roundViews } from "../advisor/testing/rounds";
import { explain, explainHints, plainText } from "./index";

vi.setConfig({ testTimeout: 120_000 });

const advices = [...Object.values(EXAMPLES), ...[1, 2, 3, 4, 5, 6].flatMap((seed) => roundViews(seed).filter((_, i) => i % 6 === seed % 6))]
  .map((view) => advise(view)!);

test("예측은 확률이고, 지금 국면의 값은 1위 행동의 값이다", () => {
  for (const { candidates, ranking, forecast } of advices) {
    for (const { forecast: { win, dealIn, dealInNow, points, han, top, yaku } } of candidates) {
      for (const chance of [win, dealIn, dealInNow, top, ...yaku.map((each) => each.chance)]) {
        expect(chance).toBeGreaterThanOrEqual(0);
        expect(chance).toBeLessThanOrEqual(1 + 1e-9);
      }
      expect(dealIn).toBeGreaterThanOrEqual(dealInNow);
      expect(win + dealIn).toBeLessThanOrEqual(1 + 1e-9);
      expect(points === null).toBe(win === 0);
      if (points !== null) expect(han).toBeGreaterThanOrEqual(1);
    }
    expect(forecast).toEqual(candidates.find(({ id }) => id === ranking[0]!.candidateId)!.forecast);
  }
});

test("모든 값이 1위보다 좋은데 순위가 낮은 후보는 없다", () => {
  for (const { candidates, ranking } of advices) {
    const forecastOf = new Map(candidates.map(({ id, forecast }) => [id, forecast]));
    const best = forecastOf.get(ranking[0]!.candidateId)!;
    const better = ranking.filter(({ rank, candidateId }) => {
      const { win, dealIn, points, top } = forecastOf.get(candidateId)!;
      return rank > 1 && win > best.win + 0.025 && dealIn <= best.dealIn && (points ?? 0) >= (best.points ?? 0) && top >= best.top;
    });
    expect(better).toEqual([]);
  }
});

test("예측값은 정한 단위로만 나오고 힌트에는 나오지 않는다", () => {
  for (const advice of advices) {
    const { cards, forecast, notices } = explain(advice);
    const lines = [forecast, ...Object.values(cards).map((card) => card.forecast)].flat();
    if (advice.discardConfidence === "outOfScope") expect(lines).toEqual([]);
    else expect(notices.map(({ inlines }) => plainText(inlines)).join("")).toContain("CPUを相手にしたとき");
    for (const { id, value } of lines) {
      const text = plainText(value);
      if (id === "win" || id === "dealIn" || id === "top") expect(text).toMatch(/^(5%未満|95%以上|約\d?[05]%|100%)$/);
      if (id === "points") expect(text).toMatch(/^約?\d+00点$/);
      if (id === "han") expect(text).toMatch(/^約?\d+翻$/);
    }
    expect(JSON.stringify(explainHints(advice))).not.toContain("アガリ率");
  }
});

import { expect, test, vi } from "vitest";
import { advise, type Advice } from "./index";
import { positionView } from "./testing/position";
import { roundViews } from "./testing/rounds";

vi.setConfig({ testTimeout: 120_000 });

const topOf = ({ candidates, ranking }: Advice) => candidates.find(({ id }) => id === ranking[0]!.candidateId)!;
const nearestOf = ({ candidates }: Advice) => Math.min(...candidates.map(({ shanten }) => shanten));

test.each(["9p", "3s", "2s", "8s", "3z"])("七対子のほうが近いだけの手で、対子を崩してシャンテンを戻さない(表示牌%s)", (dora) => {
  const advice = advise(positionView({ rivers: ["2z", "3z", "9p", ""], hand: "1579m4p447s14567z3s", me: "北", dora, drawn: "3s" }))!;
  const top = topOf(advice);
  expect(top.shanten).toBe(5);
  // 実際に打つと1割前後の手
  expect(top.forecast.win).toBeLessThan(0.15);
});

test("国士無双に欠かせない牌が尽きていても、見込みは数になる", () => {
  const advice = advise(positionView({ rivers: ["7z7z", "7z7z", "", ""], hand: "119m2m119p19s2345z6z", me: "北", dora: "9s", drawn: "6z" }))!;
  for (const { forecast } of advice.candidates) expect(Number.isFinite(forecast.win)).toBe(true);
});

test("最初の番の遠い手で、1位よりずっとアガりやすそうな候補を見せない", () => {
  let seen = 0;
  for (const seed of Array.from({ length: 24 }, (_, index) => 300 + index)) {
    const view = roundViews(seed).find(({ drawn, respondingTo, players }) => drawn && !respondingTo && players.every(({ riichi }) => riichi.status === "none"));
    const advice = view && advise(view);
    if (!advice || nearestOf(advice) < 3) continue;
    seen++;
    const top = topOf(advice);
    expect(top.shanten).toBe(nearestOf(advice));
    expect(Math.max(...advice.candidates.map(({ forecast }) => forecast.win)) - top.forecast.win).toBeLessThan(0.05);
  }
  expect(seen).toBeGreaterThan(5);
});

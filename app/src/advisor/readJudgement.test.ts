import { expect, test, vi } from "vitest";
import { createDrafts } from "./candidates";
import { CLOSE_GAP, PICK } from "./constants";
import { createEvaluator } from "./evaluate";
import { createHandGraph } from "./handGraph";
import { advise } from "./index";
import { judge } from "./ranking";
import { canRead, judgeByReading } from "./readJudgement";
import { readOptions } from "./reading/index";
import { sightOf } from "./sight";
import { meanOf } from "./spread";
import { EXAMPLES } from "./testing/examples";
import { positionView } from "./testing/position";
import { roundViews } from "./testing/rounds";
import { NORMAL_STYLE } from "./types";

vi.setConfig({ testTimeout: 120_000 });

const views = [...Object.values(EXAMPLES), ...[41, 42, 43].flatMap((seed) => roundViews(seed).filter((_, index) => index % 6 === 0)), ...roundViews(14).filter((_, index) => index % 5 === 4)];
const turns = views.flatMap((view) => {
  const sight = sightOf(view);
  const drafts = createDrafts(sight, createHandGraph(sight, true));
  if (!canRead(view, drafts)) return [];
  const evaluator = createEvaluator(sight);
  const usual = judge(evaluator, drafts, view, NORMAL_STYLE);
  return [{ view, usual, shantens: new Map(drafts.map(({ input, candidate }) => [input.id, candidate.shanten])), judged: judgeByReading({ sight, isSingle: false, drafts, evaluator, judged: () => usual }) }];
});
const idsOf = ({ evaluations }: (typeof turns)[number]["judged"]) => evaluations.map(({ id }) => id);

test("点の分布は、合計が1で、平均が期待点数と同じになる", () => {
  let seen = 0;
  for (const { judged } of turns) {
    for (const { points, spread } of judged.forecasts.values()) {
      if (!spread) continue;
      seen++;
      expect(spread.scores.reduce((sum, [, share]) => sum + share, 0)).toBeCloseTo(1, 8);
      expect(Math.abs(meanOf(spread) / points! - 1)).toBeLessThan(0.01);
    }
  }
  expect(seen).toBeGreaterThan(200);
});

test("遠い手は順位をそのまま残し、ほかは先読みの1位を1位にする", () => {
  const seen = { far: 0, near: 0 };
  for (const { view, usual, judged, shantens } of turns) {
    if (judged.isByStyle) {
      seen.far++;
      expect(idsOf(judged)).toEqual(idsOf(usual));
      // 学んだ遠さの手だけ、和了率を読みから取る
      const isRead = judged.evaluations.every(({ id }) => judged.forecasts.get(id)!.win === usual.forecasts.get(id)!.win);
      expect(isRead).toBe(Math.min(...judged.evaluations.map(({ id }) => shantens.get(id)!)) > 3);
    } else {
      seen.near++;
      const [top] = readOptions(view);
      if (top!.win < PICK.listable) continue;
      expect(idsOf(judged)[0]!.split(/[:>]/)[0]).toBe(top!.option.id.split(/[:>]/)[0]);
    }
  }
  expect(Math.min(seen.far, seen.near)).toBeGreaterThan(3);
});

test("見積もりの学んでいない、ばらばらな手の点と分布は、役を数えた予測から取る", () => {
  const view = positionView({ rivers: ["", "", "", ""], hand: "1448m1679p378s257z", me: "東", dora: "9p", drawn: "8m" });
  const sight = sightOf(view);
  const drafts = createDrafts(sight, createHandGraph(sight, true));
  const evaluator = createEvaluator(sight);
  const usual = judge(evaluator, drafts, view, NORMAL_STYLE);
  const { forecasts } = judgeByReading({ sight, isSingle: false, drafts, evaluator, judged: () => usual });
  for (const [id, { points, spread }] of forecasts) {
    expect(points).toBe(usual.forecasts.get(id)!.points);
    if (spread) expect(meanOf(spread) / points!).toBeCloseTo(1, 2);
  }
});

test("まずアガれず、見送りとほとんど差がない鳴きは勧めない", () => {
  let seen = 0;
  for (const { view, judged } of turns) {
    if (!view.respondingTo) continue;
    const [top] = judged.evaluations;
    const pass = judged.evaluations.find(({ id }) => id === "pass")!;
    if (judged.forecasts.get(top!.id)!.win >= PICK.listable) continue;
    seen++;
    if (top !== pass) expect(top!.total - pass.total).toBeGreaterThanOrEqual(CLOSE_GAP);
  }
  expect(seen).toBeGreaterThan(0);
});

test("同じ局面なら、何度読んでも同じ数になる", () => {
  for (const view of Object.values(EXAMPLES)) expect(advise(view)).toEqual(advise(view));
});

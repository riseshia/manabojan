import { readFileSync, readdirSync } from "node:fs";
import type { Level, PlayerView } from "@contract";
import { describe, expect, test, vi } from "vitest";
import { advise } from "./index";
import { EXAMPLES } from "./testing/examples";
import { roundViews } from "./testing/rounds";
import type { Advice } from "./types";

// 국면을 수백 번 평가하므로 기본 5초로는 바쁜 기계에서 모자란다.
vi.setConfig({ testTimeout: 120_000 });

const LEVELS: Level[] = ["low", "mid", "high"];
const sampled = [1, 2, 3, 4, 5, 6].flatMap((seed) => roundViews(seed).filter((_, index) => index % 9 === seed % 9));

test("PlayerView 말고는 상태, 이벤트, 패산, 난수에 닿지 않는다", () => {
  const files = readdirSync(import.meta.dirname).filter((name) => name.endsWith(".ts") && !name.endsWith(".test.ts"));
  const banned = /createRound|applyAction|replay|viewFor|pendingDecisions|resultOf|auditTiles|simpleCpu|RoundState|CoreEvent|Math\.random|Date\.now|bakeoff/;
  for (const name of files) expect([name, banned.exec(readFileSync(`${import.meta.dirname}/${name}`, "utf8"))]).toEqual([name, null]);
});

test("입력을 바꾸지 않고, 같은 입력이면 답이 같다", () => {
  for (const view of Object.values(EXAMPLES)) {
    const before = structuredClone(view);
    const first = advise(view);
    expect(advise(structuredClone(view))).toEqual(first);
    expect(view).toEqual(before);
  }
});

test("숨은 CPU 유형은 답에 영향을 주지 않는다", () => {
  for (const view of Object.values(EXAMPLES)) {
    const other: PlayerView = { ...view, opponentStyles: ["hidden", "hidden", "hidden", "hidden"] };
    expect(advise(other)).toEqual(advise({ ...view, opponentStyles: [null, null, null, null] }));
  }
});

test("성향은 사실을 바꾸지 않는다", () => {
  const facts = (advice: Advice) => advice.candidates.map(({ plan, reasons, forecast, ...rest }) => rest);
  for (const name of ["two", "seven", "eight"] as const) {
    const base = facts(advise(EXAMPLES[name])!);
    for (const firstPlaceDrive of LEVELS) {
      for (const bigLossAversion of LEVELS) {
        expect(facts(advise(EXAMPLES[name], { firstPlaceDrive, bigLossAversion })!)).toEqual(base);
      }
    }
  }
});

test("성향 때문에 1위가 바뀌면 표준 설정의 1위를 함께 낸다", () => {
  for (const view of Object.values(EXAMPLES)) {
    for (const level of LEVELS) {
      const styled = advise(view, { firstPlaceDrive: level, bigLossAversion: level })!;
      if (styled.standardTop !== null) expect(styled.standardTop).not.toBe(styled.ranking[0]!.candidateId);
    }
    expect(advise(view)!.standardTop).toBeNull();
  }
});

describe("실제 대국의 국면", () => {
  test("모든 합법 타패와 울기를 순위에 넣는다", () => {
    expect(sampled.length).toBeGreaterThan(30);
    for (const view of sampled) {
      const { candidates, ranking, unrated } = advise(view)!;
      expect(ranking.map(({ candidateId }) => candidateId).sort()).toEqual(candidates.map(({ id }) => id).sort());
      expect(new Set(candidates.map(({ id }) => id)).size).toBe(candidates.length);
      const covered = new Set(candidates.map(({ steps: [first] }) => JSON.stringify(
        first.type === "discard" ? { tile: first.tile, riichi: first.riichi } : first)));
      for (const action of view.legalActions) {
        if (unrated.includes(action)) continue;
        expect(covered).toContain(JSON.stringify(action.type === "discard" ? { tile: action.tile, riichi: action.riichi } : action));
      }
    }
  });

  test("순위는 1부터 빈틈없이 이어진다", () => {
    for (const view of sampled) {
      const ranks = advise(view)!.ranking.map(({ rank }) => rank);
      expect(ranks[0]).toBe(1);
      ranks.slice(1).forEach((rank, index) => expect([0, 1]).toContain(rank - ranks[index]!));
    }
  });

  test("화료할 수 있으면 화료를 추천한다", () => {
    const wins = Array.from({ length: 12 }, (_, seed) => roundViews(seed + 1)).flat()
      .filter(({ legalActions }) => legalActions.some(({ type }) => type === "ron" || type === "tsumo"));
    expect(wins.length).toBeGreaterThan(5);
    for (const view of wins) {
      const advice = advise(view)!;
      const best = advice.candidates.find(({ id }) => id === advice.ranking[0]!.candidateId)!;
      expect(best.plan).toBe("win");
    }
  });
});

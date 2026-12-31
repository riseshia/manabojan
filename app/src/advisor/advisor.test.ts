import { readFileSync, readdirSync } from "node:fs";
import type { Level, PlayerView } from "@contract";
import { describe, expect, test, vi } from "vitest";
import { advise } from "./index";
import { EXAMPLES } from "./testing/examples";
import { roundViews } from "./testing/rounds";
import type { Advice } from "./types";

// 局面を何百回も評価するので、既定の5秒では混んだマシンで足りない。
vi.setConfig({ testTimeout: 120_000 });

const LEVELS: Level[] = ["low", "mid", "high"];
const sampled = [1, 2, 3, 4, 5, 6].flatMap((seed) => roundViews(seed).filter((_, index) => index % 9 === seed % 9));

test("PlayerViewのほかには、状態、イベント、牌山、乱数に触れない", () => {
  const files = readdirSync(import.meta.dirname).filter((name) => name.endsWith(".ts") && !name.endsWith(".test.ts"));
  const banned = /createRound|applyAction|replay|viewFor|pendingDecisions|resultOf|auditTiles|simpleCpu|RoundState|CoreEvent|Math\.random|Date\.now|\.\.\/core\//;
  for (const name of files) expect([name, banned.exec(readFileSync(`${import.meta.dirname}/${name}`, "utf8"))]).toEqual([name, null]);
});

test("入力を変えず、同じ入力なら答えも同じになる", () => {
  for (const view of Object.values(EXAMPLES)) {
    const before = structuredClone(view);
    const first = advise(view);
    expect(advise(structuredClone(view))).toEqual(first);
    expect(view).toEqual(before);
  }
});

test("隠れたCPUの種類は答えに影響しない", () => {
  for (const view of Object.values(EXAMPLES)) {
    const other: PlayerView = { ...view, opponentStyles: ["hidden", "hidden", "hidden", "hidden"] };
    expect(advise(other)).toEqual(advise({ ...view, opponentStyles: [null, null, null, null] }));
  }
});

test("打ち方の設定は事実を変えない", () => {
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

test("打ち方の設定で1位が変わったら、標準の設定での1位も一緒に出す", () => {
  for (const view of Object.values(EXAMPLES)) {
    for (const level of LEVELS) {
      const styled = advise(view, { firstPlaceDrive: level, bigLossAversion: level })!;
      if (styled.standardTop !== null) expect(styled.standardTop).not.toBe(styled.ranking[0]!.candidateId);
    }
    expect(advise(view)!.standardTop).toBeNull();
  }
});

describe("実際の対局の局面", () => {
  test("合法な打牌と鳴きをすべて順位に入れる", () => {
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

  test("順位は1から抜けなく続く", () => {
    for (const view of sampled) {
      const ranks = advise(view)!.ranking.map(({ rank }) => rank);
      expect(ranks[0]).toBe(1);
      ranks.slice(1).forEach((rank, index) => expect([0, 1]).toContain(rank - ranks[index]!));
    }
  });

  test("アガれるなら、アガリを推奨する", () => {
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

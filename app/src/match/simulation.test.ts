import { core } from "@core";
import { expect, it } from "vitest";
import { afterRound, FIRST_ROUND, type RoundStart } from "./match";
import { shuffledWall } from "./wall";

const MATCHES_PER_TEST = 50;

function randomFrom(seed: number) {
  let value = seed;
  return () => (value = (Math.imul(value, 1664525) + 1013904223) >>> 0) / 2 ** 32;
}

function playRound(start: RoundStart, random: () => number) {
  let { state } = core.createRound({ ...start, wall: shuffledWall(random) });
  for (;;) {
    const result = core.resultOf(state);
    if (result) return result;
    const { player } = core.pendingDecisions(state)[0]!;
    state = core.applyAction(state, player, core.simpleCpu(core.viewFor(state, player))).state;
  }
}

const orderOf = ({ roundWind, roundNumber }: RoundStart) => roundWind * 4 + roundNumber;
const totalOf = (scores: number[]) => scores.reduce((sum, score) => sum + score, 0);

it.each([0, 1, 2, 3])("CPU-only matches always reach a valid end (batch %i)", (batch) => {
  for (let i = 0; i < MATCHES_PER_TEST; i++) {
    const random = randomFrom(batch * MATCHES_PER_TEST + i + 1);
    let start = FIRST_ROUND;
    for (let count = 1; ; count++) {
      expect(count).toBeLessThan(100);
      const result = playRound(start, random);
      expect(totalOf(result.scores) + result.deposits * 1000).toBe(100000);
      const step = afterRound(start, result);
      if (step.kind === "end") {
        expect(totalOf(step.standings.map(({ score }) => score))).toBe(100000);
        const isBusted = result.scores.some((score) => score < 0);
        expect(isBusted || orderOf(start) >= 4).toBe(true);
        expect(isBusted || orderOf(start) === 8 || Math.max(...result.scores) >= 30000).toBe(true);
        break;
      }
      expect(Math.min(...result.scores)).toBeGreaterThanOrEqual(0);
      expect(orderOf(step.start) - orderOf(start)).toBe(result.dealerContinues ? 0 : 1);
      start = step.start;
    }
  }
}, 300_000);

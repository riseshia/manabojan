import type { RoundSetup } from "../../contract/types.ts";
import { FULL_SET } from "../tiles.ts";

export type Random = () => number;

export function createRandom(seed: number): Random {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let mixed = Math.imul(state ^ (state >>> 15), 1 | state);
    mixed = (mixed + Math.imul(mixed ^ (mixed >>> 7), 61 | mixed)) ^ mixed;
    return ((mixed ^ (mixed >>> 14)) >>> 0) / 4294967296;
  };
}

export function randomInt(random: Random, limit: number): number {
  return Math.floor(random() * limit);
}

export function pick<T>(random: Random, items: readonly T[]): T {
  return items[randomInt(random, items.length)]!;
}

export function shuffle<T>(random: Random, items: readonly T[]): T[] {
  const result = [...items];
  for (let i = result.length - 1; i > 0; i--) {
    const j = randomInt(random, i + 1);
    [result[i], result[j]] = [result[j]!, result[i]!];
  }
  return result;
}

export function randomSetup(random: Random): RoundSetup {
  const deposits = randomInt(random, 3);
  const scores: RoundSetup["scores"] = [25000, 25000, 25000, 25000];
  for (let i = 0; i < 6; i++) {
    const amount = randomInt(random, 80) * 100;
    scores[randomInt(random, 4)]! -= amount;
    scores[randomInt(random, 4)]! += amount;
  }
  scores[0] -= deposits * 1000;
  return {
    wall: shuffle(random, FULL_SET),
    roundWind: pick(random, [0, 1] as const),
    roundNumber: pick(random, [1, 2, 3, 4] as const),
    honba: randomInt(random, 4),
    deposits,
    scores,
  };
}

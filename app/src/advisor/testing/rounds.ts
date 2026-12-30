import { core } from "@core";
import type { PlayerView, TileFace } from "@contract";

/** 같은 씨앗이면 같은 수가 나온다 (mulberry32) */
function randomFrom(seed: number): () => number {
  let state = seed;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let mixed = Math.imul(state ^ (state >>> 15), 1 | state);
    mixed = (mixed + Math.imul(mixed ^ (mixed >>> 7), 61 | mixed)) ^ mixed;
    return ((mixed ^ (mixed >>> 14)) >>> 0) / 2 ** 32;
  };
}

function shuffledWall(random: () => number): TileFace[] {
  const wall = Array.from({ length: 136 }, (_, index): TileFace => {
    const rank = (Math.floor(index / 4) % 9) + 1;
    const isRed = rank === 5 && index % 4 === 0 && index < 108;
    return `${isRed ? 0 : rank}${"mpsz"[Math.floor(index / 36)]}`;
  });
  for (let i = wall.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [wall[i], wall[j]] = [wall[j]!, wall[i]!];
  }
  return wall;
}

/** simpleCpu 넷이 한 국을 두는 동안 나온 결정 시점의 PlayerView 전부 */
export function roundViews(seed: number): PlayerView[] {
  const random = randomFrom(seed);
  const roundNumber = ((seed % 4) + 1) as 1 | 2 | 3 | 4;
  const [a, b, c] = [0, 0, 0].map(() => Math.round((random() - 0.5) * 20) * 1000 * (roundNumber === 1 ? 0 : 1)) as [number, number, number];
  let { state } = core.createRound({
    wall: shuffledWall(random), roundWind: 0, roundNumber, honba: seed % 3 === 0 ? 1 : 0, deposits: 0,
    scores: [25000 + a, 25000 + b, 25000 + c, 25000 - a - b - c],
  });
  const views: PlayerView[] = [];
  while (!core.resultOf(state)) {
    const { player } = core.pendingDecisions(state)[0]!;
    const view = core.viewFor(state, player);
    views.push(view);
    state = core.applyAction(state, player, core.simpleCpu(view)).state;
  }
  return views;
}

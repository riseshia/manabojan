import { core } from "@core";
import type { PlayerView } from "@contract";
import { randomFrom } from "./rollout";
import { shuffledWall } from "./walls";

/** シードごとに違う東1局から、リーチのない自分の門前の打牌を一つ選ぶ */
export function quietPosition(seed: number): PlayerView | null {
  const random = randomFrom(seed * 7919);
  let { state } = core.createRound({
    wall: shuffledWall(random), roundWind: 0, roundNumber: 1, honba: 0, deposits: 0, scores: [25000, 25000, 25000, 25000],
  });
  const found: PlayerView[] = [];
  while (!core.resultOf(state)) {
    const { player } = core.pendingDecisions(state)[0]!;
    const view = core.viewFor(state, player);
    if (isQuiet(view)) found.push(view);
    state = core.applyAction(state, player, core.simpleCpu(view)).state;
  }
  return found[Math.floor(random() * found.length)] ?? null;
}

function isQuiet({ respondingTo, drawn, hand, players, legalActions }: PlayerView): boolean {
  return respondingTo === null && drawn !== null && hand.melds.length === 0 &&
    players.every(({ riichi }) => riichi.status === "none") &&
    legalActions.every(({ type }) => type !== "tsumo") &&
    new Set([...hand.concealed, drawn.tile]).size > 1;
}

import { core } from "../../../bakeoff/claude/index.ts";
import { createRandom, pick } from "../../../bakeoff/claude/testing/random.ts";
import type { Player } from "../players.ts";

/** simpleCpuはカンと九種九牌をしないので、そうした局面を作るため打牌以外の行動をよく選ぶ */
export function wildPlayer(seed: number): Player {
  const random = createRandom(seed);
  return (view) => {
    const win = view.legalActions.find(({ type }) => type === "ron" || type === "tsumo");
    if (win) return win;
    const special = view.legalActions.filter(({ type }) => type !== "discard" && type !== "pass");
    return special.length > 0 && random() < 0.5 ? pick(random, special) : core.simpleCpu(view);
  };
}

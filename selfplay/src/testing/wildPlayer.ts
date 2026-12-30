import { core } from "../../../bakeoff/claude/index.ts";
import { createRandom, pick } from "../../../bakeoff/claude/testing/random.ts";
import type { Player } from "../players.ts";

/** simpleCpu는 깡과 구종구패를 하지 않아, 그런 국면을 만들려고 타패 아닌 행동을 자주 고른다 */
export function wildPlayer(seed: number): Player {
  const random = createRandom(seed);
  return (view) => {
    const win = view.legalActions.find(({ type }) => type === "ron" || type === "tsumo");
    if (win) return win;
    const special = view.legalActions.filter(({ type }) => type !== "discard" && type !== "pass");
    return special.length > 0 && random() < 0.5 ? pick(random, special) : core.simpleCpu(view);
  };
}

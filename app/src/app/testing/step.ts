import { core } from "@core";
import type { Action } from "@contract";
import type { newGame } from "../game";

type Game = ReturnType<typeof newGame>;

export const simpleAnswers = ({ asked }: Game): Action[] => asked.map(({ view }) => core.simpleCpu(view));

/** 自分の行動かCPUの打牌を一つ進め、その牌を鳴くか決めるところまでCPUに答えさせる。速さのため、CPUはどれも単純なCPUで打つ */
export function step(game: Game, action?: Action, selected?: string): Game {
  let next = action ? game.play(action, selected) : game.advance(simpleAnswers(game));
  while (next.asked[0]?.view.respondingTo) next = next.advance(simpleAnswers(next));
  return next;
}

import { type RoundState, core } from "../../../core/index.ts";
import { createRandom, shuffle } from "../../../core/testing/random.ts";
import type { Action, PlayerIndex, PlayerView, RoundResult } from "../../../core/contract.ts";
import { decisionsOf, resultOf } from "../decisions.ts";
import type { StyleMatch } from "./run.ts";
import { type Deviation, roundKey, seat } from "./styles.ts";

export type Scene = {
  style: string; matchId: string; seats: string[]; view: PlayerView; deviation: Deviation;
  /** 実際に打った局の結果と、この一手だけエンジン1位に替えて同じ牌山で続けた結果 */
  actual: RoundResult; instead: RoundResult;
};

const TRIALS = 16;
/** 最初の数巡は河が空で読むものがない */
const MIN_DISCARDS = 3;

async function playOn(from: RoundState, seats: string[], hero: PlayerIndex, forced: Action[], seed: number): Promise<RoundResult> {
  const players = seats.map((name, player) => seat(name, player as PlayerIndex, [], seed).play);
  const steps = [...forced];
  let state = from;
  for (;;) {
    const result = core.resultOf(state);
    if (result) return result;
    const asked = state;
    for (const { player } of core.pendingDecisions(asked)) {
      const action = player === hero && steps.length > 0 ? steps.shift()! : await players[player]!(core.viewFor(asked, player));
      state = core.applyAction(state, player, action).state;
    }
  }
}

/** スタイルが表れた場面を無作為に抽出し、エンジンどおりに打った場合の局の結末まで打つ */
export async function scenesOf(matches: StyleMatch[], style: string): Promise<Scene[]> {
  const found = matches.flatMap((match) => match.deviations
    .filter(({ player }) => match.players[player] === style).map((deviation) => ({ match, deviation })));
  const scenes: Scene[] = [];
  for (const { match, deviation } of shuffle(createRandom(5), found)) {
    if (scenes.length === TRIALS) break;
    const { player, decisionId } = deviation;
    for (const round of match.rounds) {
      const decision = [...decisionsOf(round)].find(({ state, player: decider }) =>
        decider === player && state.players[player].decisionCount - 1 === decisionId && roundKey({ ...state.setup }) === deviation.round);
      if (!decision) continue;
      const view = core.viewFor(decision.state, player);
      if (view.players[player].river.length < MIN_DISCARDS) break;
      scenes.push({
        style, matchId: match.id, seats: match.players, view, deviation,
        actual: resultOf(round), instead: await playOn(decision.state, match.players, player, deviation.top.steps, Number(/^s(\d+)/.exec(match.id)![1])),
      });
      break;
    }
  }
  return scenes;
}

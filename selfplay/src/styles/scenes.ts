import { type RoundState, core } from "../../../bakeoff/claude/index.ts";
import { createRandom, shuffle } from "../../../bakeoff/claude/testing/random.ts";
import type { Action, PlayerIndex, PlayerView, RoundResult } from "../../../bakeoff/contract/types.ts";
import { decisionsOf, resultOf } from "../decisions.ts";
import type { StyleMatch } from "./run.ts";
import { type Deviation, roundKey, seat } from "./styles.ts";

export type Scene = {
  style: string; matchId: string; seats: string[]; view: PlayerView; deviation: Deviation;
  /** 실제로 둔 국의 결과와, 이 한 수만 엔진 1위로 바꾸고 같은 패산으로 이어 둔 결과 */
  actual: RoundResult; instead: RoundResult;
};

const TRIALS = 16;
/** 첫 몇 순은 카와가 비어 있어 읽을 것이 없다 */
const MIN_DISCARDS = 3;

async function playOn(from: RoundState, seats: string[], hero: PlayerIndex, forced: Action[]): Promise<RoundResult> {
  const players = seats.map((name, player) => seat(name, player as PlayerIndex, []).play);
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

/** 성향이 드러난 장면을 무작위로 뽑아, 엔진대로 두었으면 그 국이 어떻게 끝났을지까지 둔다 */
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
        actual: resultOf(round), instead: await playOn(decision.state, match.players, player, deviation.top.steps),
      });
      break;
    }
  }
  return scenes;
}

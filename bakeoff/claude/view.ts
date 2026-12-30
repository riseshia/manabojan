import type { PlayerIndex, PlayerView } from "../contract/types.ts";
import {
  type RoundState, doraIndicatorsOf, furitenOf, handOf, perPlayer, wallCountOf,
} from "./state.ts";

export function viewFor(
  state: RoundState,
  me: PlayerIndex,
  opponentStyles: PlayerView["opponentStyles"] = perPlayer((p) => (p === me ? null : "hidden")),
): PlayerView {
  const { setup, dealer, scores, deposits, players, phase, decisions } = state;
  const decision = decisions.find(({ player }) => player === me);
  const isResponding = decision !== undefined && phase.type === "response";
  return {
    ruleset: "tenhou-dan-east",
    decisionId: decision ? players[me].decisionCount - 1 : null,
    me,
    roundWind: setup.roundWind,
    roundNumber: setup.roundNumber,
    dealer,
    honba: setup.honba,
    deposits,
    scores,
    wallCount: wallCountOf(state),
    doraIndicators: doraIndicatorsOf(state),
    hand: handOf(state, me),
    drawn: players[me].drawn,
    players: perPlayer((p) => {
      const { river, melds, riichi } = players[p];
      return { river, melds, riichi };
    }),
    furiten: furitenOf(state, me),
    respondingTo: isResponding
      ? { from: phase.from, tile: phase.tile, kind: phase.kind, seq: phase.seq }
      : null,
    legalActions: decision?.legal ?? [],
    opponentStyles,
  };
}

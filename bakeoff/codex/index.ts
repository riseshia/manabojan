import type { CoreApi } from "../contract/types";
import { shanten, ukeire, waits } from "./hand";
import { evaluateWin, waitValues } from "./score";
import { simpleCpu } from "./cpu";
import {
  createRound,
  applyAction,
  replay,
  remaining,
  hand,
  SEATS,
  type State,
  type Event,
} from "./round";

export const core: CoreApi<State, Event> = {
  shanten: (h) => shanten(h),
  ukeire: (h, v) => ukeire(h, v),
  waits,
  evaluateWin,
  waitValues,
  simpleCpu,
  createRound,
  applyAction,
  replay,
  pendingDecisions: (s) => s.pending,
  resultOf: (s) => s.result,
  auditTiles(s) {
    return [
      ...s.hands.flat(),
      ...s.players.flatMap((v) => [
        ...v.melds.flatMap((m) => m.tiles),
        ...v.river.filter((r) => r.calledBy === null).map((r) => r.tile),
      ]),
      ...(s.drawn ? [s.drawn.tile] : []),
      ...(s.response?.kind === "kakan" ? [s.response.tile] : []),
      ...s.setup.wall.slice(s.cursor, 122),
      ...s.setup.wall.slice(122 + s.kans),
    ];
  },
  viewFor(s, me, opponentStyles) {
    const { roundWind, roundNumber, honba } = s.setup;
    const legalActions = s.pending.find((d) => d.player === me)?.legal ?? [];
    return {
      ruleset: "tenhou-dan-east",
      me,
      roundWind,
      roundNumber,
      honba,
      dealer: s.dealer,
      deposits: s.deposits,
      scores: s.scores,
      wallCount: remaining(s),
      doraIndicators: s.dora,
      players: s.players,
      hand: hand(s, me),
      drawn: s.turn === me ? s.drawn : null,
      furiten: s.furiten[me]!,
      respondingTo: s.response,
      legalActions,
      decisionId: legalActions.length ? s.ids[me]! : null,
      opponentStyles: opponentStyles ?? SEATS.map((p) => (p === me ? null : "hidden")),
    };
  },
};

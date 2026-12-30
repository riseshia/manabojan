import type { Action, Meld, PendingDecision, PlayerIndex, RoundResult, RoundSetup } from "../contract/types.ts";
import { type Progress, emit, startProgress } from "./events.ts";
import { isSameAction } from "./legal.ts";
import { abortResult, exhaustiveResult, ronWinners, winResult } from "./settlement.ts";
import {
  type ResponseAction, type ResponsePhase, type RoundState, hasAnyMeld, isFourKansByMany, nextDoraIndicator, nextWallTile, playerAfter,
  rinshanTile, wallCountOf,
} from "./state.ts";
import { PLAYERS, isWind, kindOf, sortTiles } from "./tiles.ts";

function end(progress: Progress, result: RoundResult): Progress {
  return emit(progress, { type: "roundEnded", result });
}

function drawFromWall(progress: Progress, player: PlayerIndex): Progress {
  return emit(progress, { type: "drawn", player, tile: nextWallTile(progress.state), from: "wall" });
}

/** 깡마다 표시패가 하나씩 열린다. 아직 열 때가 아닌 `hidden`개만 남기고 연다. */
function revealDora(progress: Progress, hidden: 0 | 1): Progress {
  let current = progress;
  while (current.state.doraCount - 1 < current.state.kanCount - hidden) {
    current = emit(current, { type: "doraRevealed", indicator: nextDoraIndicator(current.state) });
  }
  return current;
}

function drawFromRinshan(progress: Progress, player: PlayerIndex, kan: "ankan" | "minkan" | "kakan"): Progress {
  const revealed = revealDora(progress, kan === "ankan" ? 0 : 1);
  return emit(revealed, { type: "drawn", player, tile: rinshanTile(revealed.state), from: "rinshan" });
}

function isFourWinds(state: RoundState): boolean {
  if (hasAnyMeld(state) || state.players.some(({ river }) => river.length !== 1)) return false;
  const kinds = new Set(state.players.map(({ river }) => kindOf(river[0]!.tile)));
  return kinds.size === 1 && [...kinds].every(isWind);
}

function abortReasonAfterDiscard(state: RoundState): "suufonrenda" | "suuchaRiichi" | "suukansanra" | null {
  if (isFourWinds(state)) return "suufonrenda";
  if (state.players.every(({ riichi }) => riichi.status === "accepted")) return "suuchaRiichi";
  if (isFourKansByMany(state)) return "suukansanra";
  return null;
}

function chosenCall(state: RoundState, { from, tile, responses }: ResponsePhase): { player: PlayerIndex; meld: Meld } | null {
  const player =
    PLAYERS.find((p) => responses[p]?.type === "pon" || responses[p]?.type === "minkan") ??
    PLAYERS.find((p) => responses[p]?.type === "chi");
  if (player === undefined) return null;
  const action = responses[player] as Extract<ResponseAction, { type: "pon" | "chi" | "minkan" }>;
  const used =
    action.type === "minkan"
      ? state.players[player].concealed.filter((held) => kindOf(held) === kindOf(tile))
      : action.use;
  return { player, meld: { type: action.type, tiles: sortTiles([...used, tile]), calledTile: tile, from, seq: null } };
}

function resolveResponses(progress: Progress, phase: ResponsePhase): Progress {
  const { from, kind } = phase;
  const winners = ronWinners(from, (player) => phase.responses[player]?.type === "ron");
  if (winners.length === 3) return end(progress, abortResult(progress.state, "sanchahou"));
  if (winners.length > 0) return end(progress, winResult(progress.state, winners));

  let current = emit(progress, { type: "tilePassed" });
  if (kind === "kakan") return drawFromRinshan(current, from, "kakan");
  if (current.state.players[from].riichi.status === "declared") {
    current = emit(current, { type: "riichiAccepted", player: from });
  }
  const abortReason = abortReasonAfterDiscard(current.state);
  if (abortReason) return end(current, abortResult(current.state, abortReason));
  const call = chosenCall(current.state, phase);
  if (call) {
    current = emit(current, { type: "called", ...call });
    return call.meld.type === "minkan" ? drawFromRinshan(current, call.player, "minkan") : current;
  }
  if (wallCountOf(current.state) === 0) return end(current, exhaustiveResult(current.state));
  return drawFromWall(current, playerAfter(from, 1));
}

function resolveIfAnswered(progress: Progress): Progress {
  const { phase, decisions } = progress.state;
  return phase.type === "response" && decisions.length === 0 ? resolveResponses(progress, phase) : progress;
}

export function createRound(setup: RoundSetup): Progress {
  const progress = startProgress(setup);
  return drawFromWall(progress, progress.state.dealer);
}

function perform(progress: Progress, player: PlayerIndex, action: Action): Progress {
  switch (action.type) {
    case "discard":
      return emit(revealDora(progress, 0), { ...action, type: "discarded", player });
    case "ankan":
      return drawFromRinshan(emit(progress, { type: "ankanDeclared", player, kind: action.kind }), player, "ankan");
    case "kakan":
      return emit(progress, { type: "kakanDeclared", player, tile: action.tile });
    case "tsumo": {
      const declared = emit(progress, { type: "winDeclared", player });
      return end(declared, winResult(declared.state, [player]));
    }
    case "kyuushu": {
      const declared = emit(progress, { type: "kyuushuDeclared", player });
      return end(declared, abortResult(declared.state, "kyuushu"));
    }
    default:
      return emit(progress, { type: "responded", player, action });
  }
}

export function applyAction(state: RoundState, player: PlayerIndex, action: Action): Progress {
  const decision = state.decisions.find((pending) => pending.player === player);
  if (!decision) throw new Error(`${player}번 자리는 결정할 차례가 아니다`);
  const legal = decision.legal.find((candidate) => isSameAction(candidate, action));
  if (!legal) throw new Error(`합법이 아닌 행동이다: ${JSON.stringify(action)}`);
  return resolveIfAnswered(perform({ state, events: [] }, player, legal));
}

export function pendingDecisions(state: RoundState): PendingDecision[] {
  return state.decisions;
}

export function resultOf(state: RoundState): RoundResult | null {
  return state.phase.type === "ended" ? state.phase.result : null;
}

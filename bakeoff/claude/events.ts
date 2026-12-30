import type {
  Action, Meld, PendingDecision, PlayerIndex, RiverTile, RoundResult, RoundSetup, TileFace, TileKind,
} from "../contract/types.ts";
import { forbiddenAfterCall, responseActions, turnActions } from "./legal.ts";
import { isCompletedBy } from "./shape.ts";
import {
  type PlayerState, RIICHI_STICK, type ResponseAction, type ResponsePhase, type RoundState, handOf, hasAnyMeld,
  initialState, perPlayer,
} from "./state.ts";
import { PLAYERS, kindOf, removeTiles, sortTiles } from "./tiles.ts";

export type CoreEvent =
  | { type: "roundStarted"; setup: RoundSetup }
  | { type: "drawn"; player: PlayerIndex; tile: TileFace; from: "wall" | "rinshan" }
  | { type: "doraRevealed"; indicator: TileFace }
  | { type: "discarded"; player: PlayerIndex; tile: TileFace; tsumogiri: boolean; riichi: boolean }
  | { type: "responded"; player: PlayerIndex; action: ResponseAction }
  | { type: "tilePassed" } // 타패나 가깡이 론 없이 지나갔다
  | { type: "riichiAccepted"; player: PlayerIndex }
  | { type: "called"; player: PlayerIndex; meld: Meld }
  | { type: "ankanDeclared"; player: PlayerIndex; kind: TileKind }
  | { type: "kakanDeclared"; player: PlayerIndex; tile: TileFace }
  | { type: "winDeclared"; player: PlayerIndex }
  | { type: "kyuushuDeclared"; player: PlayerIndex }
  | { type: "roundEnded"; result: RoundResult };

function updatePlayer(state: RoundState, player: PlayerIndex, change: Partial<PlayerState>): RoundState {
  return {
    ...state,
    players: perPlayer((p) => (p === player ? { ...state.players[p], ...change } : state.players[p])),
  };
}

function clearIppatsu(state: RoundState): RoundState {
  return {
    ...state,
    players: perPlayer((p) => {
      const { riichi } = state.players[p];
      return riichi.ippatsu ? { ...state.players[p], riichi: { ...riichi, ippatsu: false } } : state.players[p];
    }),
  };
}

function askDecisions(state: RoundState, decisions: PendingDecision[]): RoundState {
  return {
    ...state,
    decisions,
    players: perPlayer((p) => {
      const isAsked = decisions.some(({ player }) => player === p);
      const { decisionCount } = state.players[p];
      return isAsked ? { ...state.players[p], decisionCount: decisionCount + 1 } : state.players[p];
    }),
  };
}

function startTurn(state: RoundState, player: PlayerIndex, forbiddenKinds: TileKind[]): RoundState {
  const next: RoundState = { ...state, phase: { type: "turn", player, forbiddenKinds } };
  return askDecisions(next, [{ player, legal: turnActions(next, player, forbiddenKinds) }]);
}

function startResponses(state: RoundState, claim: Pick<ResponsePhase, "from" | "tile" | "kind">): RoundState {
  const next: RoundState = {
    ...state,
    nextSeq: state.nextSeq + 1,
    phase: { type: "response", ...claim, seq: state.nextSeq, responses: [null, null, null, null] },
  };
  const decisions = PLAYERS.map((player) => ({ player, legal: responseActions(next, player) as Action[] }));
  return askDecisions(next, decisions.filter(({ legal }) => legal.length > 0));
}

function handWithDrawn({ concealed, drawn }: PlayerState): TileFace[] {
  return drawn ? [...concealed, drawn.tile] : concealed;
}

function applyDiscard(state: RoundState, event: Extract<CoreEvent, { type: "discarded" }>): RoundState {
  const { player, tile, tsumogiri, riichi } = event;
  const current = state.players[player];
  const riverTile: RiverTile = { tile, seq: state.nextSeq, tsumogiri, riichi, calledBy: null };
  const isDouble = current.river.length === 0 && !hasAnyMeld(state);
  const discarded = updatePlayer(state, player, {
    concealed: sortTiles(removeTiles(handWithDrawn(current), [tile])),
    drawn: null,
    river: [...current.river, riverTile],
    riichi: riichi
      ? { status: "declared", double: isDouble, ippatsu: false }
      : { ...current.riichi, ippatsu: false },
    missedWin: { ...current.missedWin, temporary: current.missedWin.temporary && current.drawn === null },
  });
  return startResponses(discarded, { from: player, tile, kind: "discard" });
}

function applyTilePassed(state: RoundState): RoundState {
  const { from, tile, kind } = state.phase as ResponsePhase;
  const passed: RoundState = {
    ...state,
    phase: { type: "transition" },
    players: perPlayer((p) => {
      const player = state.players[p];
      if (p === from || !isCompletedBy(handOf(state, p), kindOf(tile))) return player;
      const isRiichi = player.riichi.status === "accepted";
      return { ...player, missedWin: { temporary: true, riichi: player.missedWin.riichi || isRiichi } };
    }),
  };
  return kind === "kakan" ? clearIppatsu({ ...passed, kanCount: state.kanCount + 1 }) : passed;
}

function applyCall(state: RoundState, player: PlayerIndex, meld: Meld): RoundState {
  const from = meld.from!;
  const called = meld.calledTile!;
  const used = removeTiles(meld.tiles, [called]);
  const { concealed, melds } = state.players[player];
  const { river } = state.players[from];
  const withMeld = updatePlayer(state, player, {
    concealed: removeTiles(concealed, used),
    melds: [...melds, meld],
  });
  const next = clearIppatsu(
    updatePlayer(withMeld, from, {
      river: river.map((entry, i) => (i === river.length - 1 ? { ...entry, calledBy: player } : entry)),
    }),
  );
  if (meld.type === "chi" || meld.type === "pon") {
    return startTurn(next, player, forbiddenAfterCall(meld.type, called, used));
  }
  return { ...next, kanCount: state.kanCount + 1 };
}

function applyAnkan(state: RoundState, player: PlayerIndex, kind: TileKind): RoundState {
  const current = state.players[player];
  const tiles = sortTiles(handWithDrawn(current));
  const meld: Meld = {
    type: "ankan", tiles: tiles.filter((tile) => kindOf(tile) === kind), calledTile: null, from: null, seq: null,
  };
  const next = updatePlayer(state, player, {
    concealed: tiles.filter((tile) => kindOf(tile) !== kind),
    drawn: null,
    melds: [...current.melds, meld],
  });
  return clearIppatsu({ ...next, kanCount: state.kanCount + 1, phase: { type: "transition" }, decisions: [] });
}

function applyKakan(state: RoundState, player: PlayerIndex, tile: TileFace): RoundState {
  const current = state.players[player];
  const next = updatePlayer(state, player, {
    concealed: sortTiles(removeTiles(handWithDrawn(current), [tile])),
    drawn: null,
    melds: current.melds.map((meld) =>
      meld.type === "pon" && kindOf(meld.tiles[0]!) === kindOf(tile)
        ? { ...meld, type: "kakan", tiles: sortTiles([...meld.tiles, tile]), seq: state.nextSeq }
        : meld,
    ),
  });
  return startResponses(next, { from: player, tile, kind: "kakan" });
}

function applyResponse(state: RoundState, player: PlayerIndex, action: ResponseAction): RoundState {
  const phase = state.phase as ResponsePhase;
  return {
    ...state,
    phase: { ...phase, responses: perPlayer((p) => (p === player ? action : phase.responses[p])) },
    decisions: state.decisions.filter((decision) => decision.player !== player),
  };
}

function reduce(state: RoundState, event: CoreEvent): RoundState {
  switch (event.type) {
    case "roundStarted":
      throw new Error("국은 한 번만 시작할 수 있다");
    case "drawn": {
      const { player, tile, from } = event;
      const drawCount = state.drawCount + (from === "wall" ? 1 : 0);
      return startTurn(updatePlayer({ ...state, drawCount }, player, { drawn: { tile, from } }), player, []);
    }
    case "doraRevealed":
      return { ...state, doraCount: state.doraCount + 1 };
    case "discarded":
      return applyDiscard(state, event);
    case "responded":
      return applyResponse(state, event.player, event.action);
    case "tilePassed":
      return applyTilePassed(state);
    case "riichiAccepted": {
      const { riichi } = state.players[event.player];
      const next = updatePlayer(state, event.player, { riichi: { ...riichi, status: "accepted", ippatsu: true } });
      return {
        ...next,
        scores: perPlayer((p) => state.scores[p] - (p === event.player ? RIICHI_STICK : 0)),
        deposits: state.deposits + 1,
      };
    }
    case "called":
      return applyCall(state, event.player, event.meld);
    case "ankanDeclared":
      return applyAnkan(state, event.player, event.kind);
    case "kakanDeclared":
      return applyKakan(state, event.player, event.tile);
    case "winDeclared":
    case "kyuushuDeclared":
      return state;
    case "roundEnded": {
      const { result } = event;
      const { scores, deposits } = result;
      return { ...state, scores, deposits, phase: { type: "ended", result }, decisions: [] };
    }
  }
}

export type Progress = { state: RoundState; events: CoreEvent[] };

export function emit({ state, events }: Progress, event: CoreEvent): Progress {
  return { state: reduce(state, event), events: [...events, event] };
}

export function startProgress(setup: RoundSetup): Progress {
  return { state: initialState(setup), events: [{ type: "roundStarted", setup }] };
}

export function replay(events: CoreEvent[]): RoundState {
  const [first, ...rest] = events;
  if (first?.type !== "roundStarted") throw new Error("첫 이벤트는 roundStarted여야 한다");
  return rest.reduce(reduce, initialState(first.setup));
}

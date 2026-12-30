import type {
  Action, Hand, Meld, PendingDecision, PlayerIndex, PlayerView, PublicPlayer, RoundResult, RoundSetup, TileFace,
  TileKind, Wind, WinContext,
} from "../contract/types.ts";
import { waits } from "./shape.ts";
import { FULL_SET, handSize, kindOf, sortTiles } from "./tiles.ts";

export const MAX_KANS = 4;
export const RIICHI_STICK = 1000;
const LIVE_WALL_START = 52;
const RINSHAN_START = 122;
const DORA_START = 126;
const URA_START = 131;
const DRAWABLE_TILES = RINSHAN_START - LIVE_WALL_START;
const TOTAL_POINTS = 100000;

export type PerPlayer<T> = [T, T, T, T];
export type ResponseAction = Extract<Action, { type: "ron" | "pon" | "chi" | "minkan" | "pass" }>;

export type PlayerState = PublicPlayer & {
  concealed: TileFace[];
  drawn: PlayerView["drawn"];
  missedWin: { temporary: boolean; riichi: boolean };
  decisionCount: number;
};

export type ResponsePhase = {
  type: "response";
  from: PlayerIndex;
  tile: TileFace;
  kind: "discard" | "kakan";
  seq: number;
  /** 答えた順番が状態に残らないようPlayerIndexの位置に入れる */
  responses: PerPlayer<ResponseAction | null>;
};
export type Phase =
  | { type: "turn"; player: PlayerIndex; forbiddenKinds: TileKind[] }
  | ResponsePhase
  | { type: "transition" } // イベントとイベントの間にのみ現れる
  | { type: "ended"; result: RoundResult };

export type RoundState = {
  setup: RoundSetup;
  dealer: PlayerIndex;
  players: PerPlayer<PlayerState>;
  scores: PerPlayer<number>;
  deposits: number;
  drawCount: number;
  kanCount: number;
  doraCount: number;
  nextSeq: number;
  phase: Phase;
  decisions: PendingDecision[];
};

export function perPlayer<T>(create: (player: PlayerIndex) => T): PerPlayer<T> {
  return [create(0), create(1), create(2), create(3)];
}

export function playerAfter(player: PlayerIndex, steps: number): PlayerIndex {
  return ((player + steps) % 4) as PlayerIndex;
}

function validateSetup(setup: RoundSetup): void {
  const { wall, scores, deposits, honba, roundNumber, roundWind } = setup;
  if (sortTiles(wall).join() !== FULL_SET.join()) throw new Error("牌山は定められた構成の136枚でなければならない");
  if (![1, 2, 3, 4].includes(roundNumber) || ![0, 1].includes(roundWind)) throw new Error("存在しない局");
  if (![honba, deposits].every((count) => Number.isInteger(count) && count >= 0)) {
    throw new Error("本場と供託は0以上の整数でなければならない");
  }
  if (scores.length !== 4 || scores.reduce((sum, score) => sum + score, deposits * RIICHI_STICK) !== TOTAL_POINTS) {
    throw new Error(`点数と供託の合計は${TOTAL_POINTS}でなければならない`);
  }
}

export function initialState(setup: RoundSetup): RoundState {
  validateSetup(setup);
  const dealer = (setup.roundNumber - 1) as PlayerIndex;
  return {
    setup,
    dealer,
    players: perPlayer((player) => {
      const start = ((player - dealer + 4) % 4) * 13;
      return {
        concealed: sortTiles(setup.wall.slice(start, start + 13)),
        drawn: null,
        river: [],
        melds: [],
        riichi: { status: "none", double: false, ippatsu: false },
        missedWin: { temporary: false, riichi: false },
        decisionCount: 0,
      };
    }),
    scores: [...setup.scores],
    deposits: setup.deposits,
    drawCount: 0,
    kanCount: 0,
    doraCount: 1,
    nextSeq: 0,
    phase: { type: "transition" },
    decisions: [],
  };
}

export function wallCountOf(state: RoundState): number {
  return DRAWABLE_TILES - state.drawCount - state.kanCount;
}

export function nextWallTile({ setup, drawCount }: RoundState): TileFace {
  return setup.wall[LIVE_WALL_START + drawCount]!;
}

/** 直前に成立したカンの嶺上牌 */
export function rinshanTile({ setup, kanCount }: RoundState): TileFace {
  return setup.wall[RINSHAN_START + kanCount - 1]!;
}

export function nextDoraIndicator({ setup, doraCount }: RoundState): TileFace {
  return setup.wall[DORA_START + doraCount]!;
}

export function doraIndicatorsOf({ setup, doraCount }: RoundState): TileFace[] {
  return setup.wall.slice(DORA_START, DORA_START + doraCount);
}

export function uraIndicatorsOf({ setup, doraCount }: RoundState): TileFace[] {
  return setup.wall.slice(URA_START, URA_START + doraCount);
}

export function handOf(state: RoundState, player: PlayerIndex): Hand {
  const { concealed, melds } = state.players[player];
  return { concealed, melds };
}

export function hasAnyMeld(state: RoundState): boolean {
  return state.players.some(({ melds }) => melds.length > 0);
}

export function isFirstTurn(state: RoundState, player: PlayerIndex): boolean {
  return state.players[player].river.length === 0 && !hasAnyMeld(state);
}

export function isKan(meld: Meld): boolean {
  return meld.type === "minkan" || meld.type === "kakan" || meld.type === "ankan";
}

/** 四つのカンを二人以上で分けた場合、次の打牌がロンされなければ流局 */
export function isFourKansByMany(state: RoundState): boolean {
  return state.kanCount === MAX_KANS && state.players.filter(({ melds }) => melds.some(isKan)).length >= 2;
}

export function furitenOf(state: RoundState, player: PlayerIndex): PlayerView["furiten"] {
  const { river, missedWin } = state.players[player];
  const hand = handOf(state, player);
  // 鳴いて打牌する前の14枚には決まった待ちがない。
  const waitKinds = handSize(hand) === 13 ? waits(hand) : [];
  return { discard: river.some(({ tile }) => waitKinds.includes(kindOf(tile))), ...missedWin };
}

export function winContextOf(state: RoundState, player: PlayerIndex, method: WinContext["method"]): WinContext {
  const { riichi, drawn } = state.players[player];
  const isRiichi = riichi.status === "accepted";
  const isChankan = method === "ron" && state.phase.type === "response" && state.phase.kind === "kakan";
  return {
    method,
    seatWind: ((player - state.dealer + 4) % 4) as Wind,
    roundWind: state.setup.roundWind,
    riichi: isRiichi ? (riichi.double ? "double" : "riichi") : "none",
    ippatsu: riichi.ippatsu,
    rinshan: method === "tsumo" && drawn?.from === "rinshan",
    chankan: isChankan,
    lastTile: wallCountOf(state) === 0,
    firstTurn: method === "tsumo" && isFirstTurn(state, player),
    doraIndicators: doraIndicatorsOf(state),
    uraIndicators: isRiichi ? uraIndicatorsOf(state) : [],
  };
}

export function auditTiles(state: RoundState): TileFace[] {
  const { setup, drawCount, kanCount, players } = state;
  const held = players.flatMap(({ concealed, drawn, melds, river }) => [
    ...concealed,
    ...(drawn ? [drawn.tile] : []),
    ...melds.flatMap((meld) => meld.tiles),
    ...river.filter(({ calledBy }) => calledBy === null).map(({ tile }) => tile),
  ]);
  return [
    ...held,
    ...setup.wall.slice(LIVE_WALL_START + drawCount, RINSHAN_START),
    ...setup.wall.slice(RINSHAN_START + kanCount),
  ];
}

import { forbiddenAfterCall } from "../../claude/legal.ts";
import { countKinds, doraKindOf, faceOf, kindOf, removeTiles } from "../../claude/tiles.ts";
import { evaluateWin } from "../../claude/win.ts";
import type { Action, Hand, Meld, TileFace, TileKind, WinContext, WinValue } from "../../contract/types.ts";
import type { SampleInput } from "../../../selfplay/src/samples.ts";
import { type Board, seatOf } from "./board.ts";
import { type Acceptance, KIND_COUNT, acceptanceOf, shantenOf } from "./hand.ts";

export type OngoingAction = Exclude<Action, { type: "tsumo" | "ron" | "kyuushu" }>;
/** 行動を終えて他家の番になる直前の13枚。鳴いた場合は最も速い打牌まで済ませたとみなす */
export type AfterState = {
  hand: Hand;
  isRiichi: boolean;
  isMissedWin: boolean;
  /** この行動で出してロンされうる牌 */
  exposed: TileKind | null;
  /** 今後自分がツモる回数 */
  draws: number;
};
export type HandReader = {
  acceptance: (counts: readonly number[], meldCount: number) => Acceptance;
};

/** 候補同士で同じ手を繰り返し読むので、一局面の中で結果を使い回す */
export function createHandReader({ unseen }: Board): HandReader {
  const known = new Map<string, Acceptance>();
  return {
    acceptance(counts, meldCount) {
      const key = `${meldCount}${counts.join("")}`;
      let result = known.get(key);
      if (!result) {
        result = acceptanceOf(counts, meldCount, unseen);
        known.set(key, result);
      }
      return result;
    },
  };
}

export function turnTiles(input: SampleInput): TileFace[] {
  return input.drawn ? [...input.hand.concealed, input.drawn.tile] : input.hand.concealed;
}

function bestDiscard(concealed: TileFace[], melds: Meld[], forbidden: TileKind[], reader: HandReader): TileFace[] {
  let best: { rest: TileFace[]; result: Acceptance } | null = null;
  const faces = [...new Set(concealed)].filter((face) => !forbidden.includes(kindOf(face)));
  const counts = countKinds(concealed);
  const shantens = faces.map((face) => {
    counts[kindOf(face)]!--;
    const shanten = shantenOf(counts, melds.length);
    counts[kindOf(face)]!++;
    return shanten;
  });
  const target = Math.min(...shantens);
  for (const [index, face] of faces.entries()) {
    if (shantens[index]! > target) continue;
    const rest = removeTiles(concealed, [face]);
    const result = reader.acceptance(countKinds(rest), melds.length);
    if (!best || result.total > best.result.total) best = { rest, result };
  }
  return best!.rest;
}

function drawsUntilEnd(wallCount: number, stepsToDraw: number): number {
  return wallCount < stepsToDraw ? 0 : Math.floor((wallCount - stepsToDraw) / 4) + 1;
}

export function afterStateOf(input: SampleInput, action: OngoingAction, reader: HandReader): AfterState {
  const { hand: { concealed, melds }, wallCount, respondingTo, me, players, legalActions } = input;
  const tiles = turnTiles(input);
  const base = {
    isRiichi: players[me].riichi.status !== "none",
    isMissedWin: legalActions.some(({ type }) => type === "ron"),
    exposed: null,
    draws: drawsUntilEnd(wallCount, 4),
  };
  const called = respondingTo?.tile ?? "";
  const from = respondingTo?.from ?? null;
  switch (action.type) {
    case "discard":
      return { ...base, hand: { concealed: removeTiles(tiles, [action.tile]), melds }, isRiichi: base.isRiichi || action.riichi, exposed: kindOf(action.tile) };
    case "pass":
      return { ...base, hand: { concealed, melds }, draws: drawsUntilEnd(wallCount, (me - from! + 4) % 4) };
    case "pon":
    case "chi": {
      const meld: Meld = { type: action.type, tiles: [...action.use, called], calledTile: called, from, seq: null };
      const nextMelds = [...melds, meld];
      const forbidden = forbiddenAfterCall(action.type, called, action.use);
      return { ...base, hand: { concealed: bestDiscard(removeTiles(concealed, action.use), nextMelds, forbidden, reader), melds: nextMelds } };
    }
    // 嶺上牌をすぐ引くので、ツモ回数は一つ増え残り牌山は一つ減る。
    case "minkan": {
      const used = concealed.filter((tile) => kindOf(tile) === kindOf(called));
      const meld: Meld = { type: "minkan", tiles: [...used, called], calledTile: called, from, seq: null };
      return { ...base, hand: { concealed: removeTiles(concealed, used), melds: [...melds, meld] }, draws: 1 + drawsUntilEnd(wallCount - 1, 4) };
    }
    case "ankan": {
      const used = tiles.filter((tile) => kindOf(tile) === action.kind);
      const meld: Meld = { type: "ankan", tiles: used, calledTile: null, from: null, seq: null };
      return { ...base, hand: { concealed: removeTiles(tiles, used), melds: [...melds, meld] }, draws: 1 + drawsUntilEnd(wallCount - 1, 4) };
    }
    case "kakan": {
      const nextMelds = melds.map((meld): Meld =>
        meld.type === "pon" && kindOf(meld.tiles[0]!) === kindOf(action.tile) ? { ...meld, type: "kakan", tiles: [...meld.tiles, action.tile] } : meld);
      return { ...base, hand: { concealed: removeTiles(tiles, [action.tile]), melds: nextMelds }, exposed: kindOf(action.tile), draws: 1 + drawsUntilEnd(wallCount - 1, 4) };
    }
  }
}

export function handPoints({ points }: WinValue): number {
  if ("ron" in points) return points.ron;
  return points.fromDealer === null ? points.fromNonDealer * 3 : points.fromDealer + points.fromNonDealer * 2;
}

function plainContext(input: SampleInput, method: WinContext["method"], riichi: WinContext["riichi"]): WinContext {
  return {
    method, riichi,
    seatWind: seatOf(input, input.me) as WinContext["seatWind"],
    roundWind: input.roundWind,
    ippatsu: false, rinshan: false, chankan: false, lastTile: false, firstTurn: false,
    doraIndicators: input.doraIndicators, uraIndicators: [],
  };
}

export type WaitSummary = {
  /** 和了できる(役がある)枚数の割合と、ロンもできる枚数の割合 */
  winShare: number;
  ronShare: number;
  points: number;
};

/** テンパイした手の待ちを和了したときの平均。偶然役と裏ドラは除く */
export function summarizeWaits(input: SampleInput, hand: Hand, isRiichi: boolean, waits: readonly TileKind[], unseen: readonly number[]): WaitSummary {
  const riichi = isRiichi ? "riichi" : "none";
  let total = 0;
  let winnable = 0;
  let ronable = 0;
  let points = 0;
  for (const kind of waits) {
    const count = unseen[kind]!;
    const ron = evaluateWin(hand, faceOf(kind), plainContext(input, "ron", riichi));
    const value = ron.ok ? ron : evaluateWin(hand, faceOf(kind), plainContext(input, "tsumo", riichi));
    total += count;
    if (ron.ok) ronable += count;
    if (!value.ok) continue;
    winnable += count;
    points += count * handPoints(value);
  }
  if (winnable === 0) return { winShare: 0, ronShare: 0, points: 0 };
  return { winShare: winnable / total, ronShare: ronable / total, points: points / winnable };
}

/** 今すぐ和了した場合の点数。未知の裏ドラは残り牌で平均する */
export function immediatePoints(board: Board, method: WinContext["method"]): number {
  const { input, unseen, unseenTotal } = board;
  const { me, players, drawn, respondingTo, hand, wallCount } = input;
  const { riichi, river } = players[me];
  const isRiichi = riichi.status === "accepted";
  const tile = method === "tsumo" ? drawn!.tile : respondingTo!.tile;
  const ctx: WinContext = {
    ...plainContext(input, method, isRiichi ? (riichi.double ? "double" : "riichi") : "none"),
    ippatsu: riichi.ippatsu,
    rinshan: method === "tsumo" && drawn!.from === "rinshan",
    chankan: method === "ron" && respondingTo!.kind === "kakan",
    lastTile: wallCount === 0,
    firstTurn: method === "tsumo" && river.length === 0 && players.every(({ melds }) => melds.length === 0),
  };
  const pointsWith = (uraIndicators: TileFace[]) => {
    const value = evaluateWin(hand, tile, { ...ctx, uraIndicators });
    return value.ok ? handPoints(value) : 0;
  };
  if (!isRiichi) return pointsWith([]);

  const owned = countKinds([...hand.concealed, tile, ...hand.melds.flatMap(({ tiles }) => tiles)]);
  const plain = pointsWith([]);
  let sum = 0;
  for (let kind = 0; kind < KIND_COUNT; kind++) {
    if (unseen[kind] === 0) continue;
    const face = faceOf(kind);
    sum += unseen[kind]! * (owned[doraKindOf(face)] === 0 ? plain : pointsWith(input.doraIndicators.map(() => face)));
  }
  return sum / unseenTotal;
}

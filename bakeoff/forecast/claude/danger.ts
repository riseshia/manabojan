import { kindOf } from "../../claude/tiles.ts";
import type { TileKind } from "../../contract/types.ts";
import { type Board, type Opponent, doraIn, isYakuhaiFor, seatOf } from "./board.ts";
import { isYaochu } from "./hand.ts";

const RYANMEN_LINES = [0, 1, 2].flatMap((suit) => [0, 1, 2, 3, 4, 5].map((low) => suit * 9 + low));

/** 相手一人のテンパイと速度を推し量る材料。どの牌を切っても同じ */
export function threatFeatures(board: Board, { state, player, isRiichi, isSafe }: Opponent): Record<string, number> {
  const { river, melds, riichi } = state;
  const meldTiles = melds.flatMap(({ tiles }) => tiles);
  const riichiIndex = river.findIndex((tile) => tile.riichi);
  const lastTedashiIndex = river.findLastIndex(({ tsumogiri }) => !tsumogiri);
  const tedashis = river.filter(({ tsumogiri }) => !tsumogiri);
  const suitCounts = [0, 1, 2].map((suit) => meldTiles.filter((tile) => Math.floor(kindOf(tile) / 9) === suit).length);
  const honors = meldTiles.filter((tile) => kindOf(tile) >= 27).length;
  const isFlushLike = melds.length > 0 && Math.max(...suitCounts) + honors === meldTiles.length;
  const flushSuit = isFlushLike && honors < meldTiles.length ? suitCounts.indexOf(Math.max(...suitCounts)) : -1;
  return {
    isRiichi: isRiichi ? 1 : 0,
    isIppatsu: riichi.ippatsu ? 1 : 0,
    turnsSinceRiichi: riichiIndex < 0 ? 0 : river.length - riichiIndex,
    riichiTurn: riichiIndex < 0 ? 0 : riichiIndex + 1,
    riverLength: river.length,
    drawsLeft: board.input.wallCount / 4,
    meldCount: melds.filter(({ type }) => type !== "ankan").length,
    kanCount: melds.filter(({ tiles }) => tiles.length === 4).length,
    tedashiCount: tedashis.length,
    turnsSinceTedashi: river.length - 1 - lastTedashiIndex,
    lateMiddleTedashi: river.slice(-4).filter(({ tile, tsumogiri }) => !tsumogiri && !isYaochu(kindOf(tile))).length,
    earlyMiddle: river.slice(0, 5).filter(({ tile }) => !isYaochu(kindOf(tile))).length,
    doraDiscarded: doraIn(river.map(({ tile }) => tile), board.doraCounts),
    doraInMelds: doraIn(meldTiles, board.doraCounts),
    yakuhaiMelds: melds.filter(({ type, tiles }) => type !== "chi" && isYakuhaiFor(board.input, player, kindOf(tiles[0]!))).length,
    yaochuMelds: melds.filter(({ tiles }) => tiles.some((tile) => isYaochu(kindOf(tile)))).length,
    isFlushLike: isFlushLike ? 1 : 0,
    flushSuitDiscards: flushSuit < 0 ? 0 : river.filter(({ tile }) => Math.floor(kindOf(tile) / 9) === flushSuit).length,
    isDealer: seatOf(board.input, player) === 0 ? 1 : 0,
    openLines: RYANMEN_LINES.filter((low) => !isSafe[low] && !isSafe[low + 3]).length,
  };
}

/** この牌がこの相手にロンされる確率を推し量る材料 */
export function tileFeatures(board: Board, { state, player, isSafe }: Opponent, kind: TileKind): Record<string, number> {
  const { unseen, doraCounts, input } = board;
  const isNumber = kind < 27;
  const rank = isNumber ? kind % 9 : -1;
  const suit = Math.floor(kind / 9);
  const hasNeighbor = (offset: number) => isNumber && rank + offset >= 0 && rank + offset <= 8;
  const at = (offset: number) => (hasNeighbor(offset) ? unseen[kind + offset]! : 0);
  const safeAt = (offset: number) => hasNeighbor(offset) && isSafe[kind + offset]!;
  const doraAt = (offset: number) => (hasNeighbor(offset) ? doraCounts[kind + offset]! : 0);
  const hasLowRyanmen = isNumber && rank >= 3;
  const hasHighRyanmen = isNumber && rank <= 5;
  const meldKinds = state.melds.flatMap(({ tiles }) => tiles.map(kindOf));
  const meldsInSuit = state.melds.filter(({ tiles }) => Math.floor(kindOf(tiles[0]!) / 9) === suit).length;
  const river = state.river.map(({ tile }) => kindOf(tile));
  return {
    isHonor: isNumber ? 0 : 1,
    isTerminal: rank === 0 || rank === 8 ? 1 : 0,
    centrality: isNumber ? Math.min(rank, 8 - rank) : 0,
    lowRyanmen: hasLowRyanmen && !safeAt(-3) ? (at(-1) * at(-2)) / 16 : 0,
    highRyanmen: hasHighRyanmen && !safeAt(3) ? (at(1) * at(2)) / 16 : 0,
    openSides: (hasLowRyanmen && !safeAt(-3) ? 1 : 0) + (hasHighRyanmen && !safeAt(3) ? 1 : 0),
    sujiSides: (safeAt(-3) ? 1 : 0) + (safeAt(3) ? 1 : 0),
    kanchan: (at(-1) * at(1)) / 16,
    penchan: rank === 2 ? (at(-1) * at(-2)) / 16 : rank === 6 ? (at(1) * at(2)) / 16 : 0,
    unseen: unseen[kind]!,
    pairWays: (unseen[kind]! * (unseen[kind]! - 1)) / 12,
    isYakuhai: isYakuhaiFor(input, player, kind) ? 1 : 0,
    dora: doraCounts[kind]!,
    nearDora: doraAt(-1) + doraAt(1) + (doraAt(-2) + doraAt(2)) / 2,
    isFive: rank === 4 ? 1 : 0,
    nearDiscards: river.filter((other) => isNumber && Math.floor(other / 9) === suit && Math.abs(other - kind) <= 2).length,
    earlyNearDiscards: river.slice(0, 6).filter((other) => isNumber && Math.floor(other / 9) === suit && Math.abs(other - kind) <= 2).length,
    suitDiscards: isNumber ? river.filter((other) => Math.floor(other / 9) === suit).length / Math.max(1, river.length) : 0,
    honorDiscards: river.filter((other) => other >= 27).length / Math.max(1, river.length),
    meldsInSuit,
    meldsElsewhere: state.melds.length - meldsInSuit,
    isMelded: meldKinds.includes(kind) ? 1 : 0,
    // 么九牌なしだけで鳴いた相手はタンヤオのことが多く、么九牌では役にならない。
    breaksTanyao: isYaochu(kind) && state.melds.length > 0 && !meldKinds.some(isYaochu) ? 1 : 0,
  };
}

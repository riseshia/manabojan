import { countKinds, isMenzen, isRed, kindOf } from "../../claude/tiles.ts";
import type { Hand, TileKind } from "../../contract/types.ts";
import type { SampleInput } from "../../../selfplay/src/samples.ts";
import {
  type AfterState, type HandReader, type OngoingAction, afterStateOf, createHandReader, summarizeWaits,
} from "./afterState.ts";
import { type Board, boardOf, doraIn, isYakuhaiFor, seatOf } from "./board.ts";
import { threatFeatures, tileFeatures } from "./danger.ts";
import { KIND_COUNT, chiitoiShanten, isYaochu, shantenOf } from "./hand.ts";
import { type Network, run, sigmoid } from "./network.ts";

export type DangerModel = { tenpai: Network; tile: Network };
export type CaseFeatures = { values: Record<string, number>; /** この行動の直後にロンされる確率 */ exposure: number };

/** 有効牌を直接数えない遠いシャンテンで使う概算値。[シャンテン] = その段階の有効牌数 */
const TYPICAL_ACCEPTANCE = [6, 18, 30, 42, 54, 66, 78];
/** 打点を直接数えない手に入れる値(1,000点単位) */
const TYPICAL_POINTS = 4;
/** 三色、一気通貫、チャンタのように直接測らない役の概算値 */
const OTHER_YAKU_DISTANCE = 5;
const OPEN_RON_SHARE = 0.8;

type Outlook = {
  shanten: number; total: number; kinds: number;
  /** 次の段階の有効牌(1シャンテンなら待ち)の平均。遠ければ概算値 */
  nextTotal: number;
  winShare: number; ronShare: number; points: number; speed: number;
  isFuriten: boolean;
  distance: number;
};
type Reading = { board: Board; reader: HandReader; tenpai: number[]; danger: number[][] };

function readBoard(input: SampleInput, model: DangerModel): Reading {
  const board = boardOf(input);
  const threats = board.opponents.map((opponent) => Object.values(threatFeatures(board, opponent)));
  const held = countKinds([...input.hand.concealed, ...(input.drawn ? [input.drawn.tile] : [])]);
  const tenpai = board.opponents.map(({ isRiichi }, index) => (isRiichi ? 1 : sigmoid(run(model.tenpai, threats[index]!)[0]!)));
  const danger = board.opponents.map((opponent, index) =>
    held.map((count, kind) => {
      if (count === 0 || opponent.isSafe[kind]) return 0;
      return sigmoid(run(model.tile, [...threats[index]!, ...Object.values(tileFeatures(board, opponent, kind))])[0]!);
    }));
  return { board, reader: createHandReader(board), tenpai, danger };
}

/**
 * 鳴いた手に役を付けるために替える必要がある牌数。役牌、タンヤオ、混一色、対々のうち最も近いもの。
 * AkaFoxは役なしの鳴きをしないので、そうした手が和了できないことを牌譜だけでは学べない。
 */
function yakuDistance({ input, unseen }: Board, { concealed, melds }: Hand): number {
  const meldKinds = melds.flatMap(({ tiles }) => tiles.map(kindOf));
  const kinds = concealed.map(kindOf);
  const counts = countKinds([...concealed, ...melds.flatMap(({ tiles }) => tiles)]);
  const routes = [OTHER_YAKU_DISTANCE];
  counts.forEach((count, kind) => {
    if (count > 0 && isYakuhaiFor(input, input.me, kind) && unseen[kind]! >= 3 - count) routes.push(Math.max(0, 3 - count));
  });
  if (!meldKinds.some(isYaochu)) routes.push(kinds.filter(isYaochu).length);
  for (const suit of [0, 1, 2]) {
    const isOutside = (kind: TileKind) => kind < 27 && Math.floor(kind / 9) !== suit;
    if (!meldKinds.some(isOutside)) routes.push(kinds.filter(isOutside).length);
  }
  if (melds.every(({ type }) => type !== "chi")) {
    const triplets = counts.filter((count) => count >= 3).length;
    const pairs = Math.min(5 - triplets, counts.filter((count) => count === 2).length);
    routes.push(9 - triplets * 2 - pairs);
  }
  return Math.min(...routes);
}

/** 和了までに必要な段階ごとの有効牌で概算した、残り回数内に和了する確率 */
function reachChance(levels: readonly number[], draws: number, unseenTotal: number, waitRate: number): number {
  let reached = levels.map((_, index) => (index === 0 ? 1 : 0));
  let won = 0;
  for (let turn = 0; turn < draws; turn++) {
    const next = [...reached];
    levels.forEach((total, index) => {
      const isWaiting = index === levels.length - 1;
      const chance = Math.min(1, (total / unseenTotal) * (isWaiting ? waitRate : 1));
      const moved = reached[index]! * chance;
      next[index]! -= moved;
      if (isWaiting) won += moved;
      else next[index + 1]! += moved;
    });
    reached = next;
  }
  return won;
}

function outlookOf({ board, reader }: Reading, after: AfterState): Outlook {
  const { input, unseen, unseenTotal } = board;
  const { hand: { concealed, melds }, draws } = after;
  const counts = countKinds(concealed);
  const { shanten, kinds, total } = reader.acceptance(counts, melds.length);
  const isClosed = isMenzen(after.hand);

  let nextTotal = TYPICAL_ACCEPTANCE[Math.max(0, shanten - 1)]!;
  let winShare = 1;
  let ronShare = isClosed ? 1 : OPEN_RON_SHARE;
  let points = 0;
  let isFuriten = false;
  if (shanten === 0) {
    const river = input.players[input.me].river.map(({ tile }) => kindOf(tile));
    isFuriten = input.furiten.riichi || after.isMissedWin || kinds.some((kind) => kind === after.exposed || river.includes(kind));
    nextTotal = total;
    ({ winShare, ronShare, points } = summarizeWaits(input, after.hand, after.isRiichi, kinds, unseen));
    if (isFuriten) ronShare = 0;
  } else if (shanten <= 2 && total > 0) {
    let weighted = 0;
    let winWeighted = 0;
    let ronWeighted = 0;
    let pointsWeighted = 0;
    for (const drawn of kinds) {
      counts[drawn]!++;
      let best: { total: number; discard: TileKind; waits: TileKind[] } | null = null;
      for (let discard = 0; discard < KIND_COUNT; discard++) {
        if (counts[discard] === 0) continue;
        counts[discard]!--;
        if (shantenOf(counts, melds.length) < shanten) {
          const next = reader.acceptance(counts, melds.length);
          if (!best || next.total > best.total) best = { total: next.total, discard, waits: next.kinds };
        }
        counts[discard]!++;
      }
      counts[drawn]!--;
      const weight = unseen[drawn]!;
      weighted += weight * (best?.total ?? 0);
      if (shanten === 1 && best) {
        const drawnFace = `${(drawn % 9) + 1}${"mpsz"[Math.floor(drawn / 9)]}`;
        const tiles = [...concealed, drawnFace];
        // 同じ種類なら赤5を残す。
        const candidates = tiles.filter((tile) => kindOf(tile) === best.discard);
        tiles.splice(tiles.indexOf(candidates.find((tile) => !isRed(tile)) ?? candidates[0]!), 1);
        const summary = summarizeWaits(input, { concealed: tiles, melds }, isClosed, best.waits, unseen);
        winWeighted += weight * summary.winShare;
        ronWeighted += weight * summary.ronShare;
        pointsWeighted += weight * summary.winShare * summary.points;
      }
    }
    nextTotal = weighted / total;
    if (shanten === 1) {
      winShare = winWeighted / total;
      ronShare = ronWeighted / total;
      points = winWeighted === 0 ? 0 : pointsWeighted / winWeighted;
    }
  }

  const levels = Array.from({ length: shanten + 1 }, (_, index) => {
    if (index === 0) return total;
    return index === 1 ? nextTotal : TYPICAL_ACCEPTANCE[shanten - index]!;
  });
  let speed = reachChance(levels, draws, unseenTotal, winShare + 2 * ronShare);
  const distance = isClosed ? 0 : yakuDistance(board, after.hand);
  if (!isClosed) {
    // 役まで遠い手はシャンテンが低くてもその分多く替える必要がある。1シャンテンからは待ちごとに役を確認したので、手を組み直す方が速いときのみ使う。
    const detour = Math.max(distance - 1, shanten <= 1 ? shanten + 1 : shanten);
    const rebuilt = reachChance(TYPICAL_ACCEPTANCE.slice(0, detour + 1).reverse(), draws, unseenTotal, 1 + 2 * OPEN_RON_SHARE);
    if (shanten <= 1) speed = Math.max(speed, rebuilt);
    else if (detour > shanten) speed = rebuilt;
  }
  return { shanten, total, kinds: kinds.length, nextTotal, winShare, ronShare, points, speed, isFuriten, distance };
}

function combine(chances: readonly number[]): number {
  return 1 - chances.reduce((rest, chance) => rest * (1 - chance), 1);
}

function safetyFeatures({ board, danger }: Reading, { hand, exposed }: AfterState): Record<string, number> {
  const dangers = hand.concealed
    .map((tile) => {
      const kind = kindOf(tile);
      // 直前に切った牌が通れば、リーチした相手には最後まで安全。そうでなくてもその瞬間は待ちではなかった。
      return combine(board.opponents.map(({ isRiichi }, index) => (kind === exposed ? (isRiichi ? 0 : danger[index]![kind]! / 2) : danger[index]![kind]!)));
    })
    .sort((a, b) => a - b);
  const at = (index: number) => dangers[Math.min(index, dangers.length - 1)]!;
  return {
    safest: at(0),
    secondSafest: at(1),
    thirdSafest: at(2),
    fifthSafest: at(4),
    averageDanger: dangers.reduce((sum, value) => sum + value, 0) / dangers.length,
    safeTiles: dangers.filter((value) => value < 0.01).length,
  };
}

function valueFeatures({ board }: Reading, { hand }: AfterState): Record<string, number> {
  const { input, doraCounts } = board;
  const meldTiles = hand.melds.flatMap(({ tiles }) => tiles);
  const all = [...hand.concealed, ...meldTiles];
  const counts = countKinds(all);
  const concealedCounts = countKinds(hand.concealed);
  const suits = [0, 1, 2].map((suit) => all.filter((tile) => Math.floor(kindOf(tile) / 9) === suit).length);
  const honors = all.filter((tile) => kindOf(tile) >= 27).length;
  const yakuhai = counts.map((count, kind) => (isYakuhaiFor(input, input.me, kind) ? count : 0));
  const isOpen = !isMenzen(hand);
  return {
    dora: doraIn(all, doraCounts),
    yakuhaiSets: yakuhai.filter((count) => count >= 3).length,
    yakuhaiPairs: yakuhai.filter((count) => count === 2).length,
    yaochu: all.filter((tile) => isYaochu(kindOf(tile))).length,
    openYaochuMelds: isOpen ? hand.melds.filter(({ tiles }) => tiles.some((tile) => isYaochu(kindOf(tile)))).length : 0,
    outsideFlush: all.length - honors - Math.max(...suits),
    pairs: concealedCounts.filter((count) => count >= 2).length,
    triplets: counts.filter((count) => count >= 3).length,
    chiitoiShanten: hand.melds.length === 0 ? chiitoiShanten(concealedCounts) : 6,
  };
}

function scoreFeatures({ scores, me, roundWind, roundNumber, honba, deposits, dealer }: SampleInput): Record<string, number> {
  const mine = scores[me];
  const others = scores.filter((_, player) => player !== me).sort((a, b) => b - a);
  const isLast = roundWind === 1 || roundNumber === 4 ? 1 : 0;
  const rank = others.filter((score) => score > mine).length;
  const gapAbove = rank === 0 ? 0 : (others[rank - 1]! - mine) / 1000;
  const lead = rank === 3 ? 0 : (mine - others[rank]!) / 1000;
  return {
    isLast, roundNumber: roundNumber + roundWind * 4, honba, deposits, rank,
    score: mine / 1000, gapAbove, lead,
    dealerScore: scores[dealer] / 1000,
    lastRank: isLast * (rank + 1),
    lastGapAbove: isLast * gapAbove,
    lastLead: isLast * lead,
  };
}

function opponentFeatures({ board, tenpai }: Reading): Record<string, number> {
  const order = [0, 1, 2].sort((a, b) => tenpai[b]! - tenpai[a]!);
  return Object.fromEntries(order.flatMap((index, place) => {
    const { state, player, isRiichi } = board.opponents[index]!;
    const meldTiles = state.melds.flatMap(({ tiles }) => tiles);
    return Object.entries({
      tenpai: tenpai[index]!, isRiichi: isRiichi ? 1 : 0, melds: state.melds.length,
      dora: doraIn(meldTiles, board.doraCounts), isDealer: seatOf(board.input, player) === 0 ? 1 : 0,
    }).map(([name, value]): [string, number] => [`${name}${place}`, value]);
  }));
}

function caseFeatures(reading: Reading, action: OngoingAction): CaseFeatures {
  const { board, reader, danger, tenpai } = reading;
  const { input } = board;
  const { me, wallCount, doraIndicators } = input;
  const after = afterStateOf(input, action, reader);
  const { shanten, total, kinds, nextTotal, winShare, ronShare, points, speed, isFuriten, distance } = outlookOf(reading, after);
  const exposure = after.exposed === null ? 0 : combine(danger.map((row) => row[after.exposed!]!));
  const isClosed = isMenzen(after.hand);
  return {
    exposure,
    values: {
      draws: after.draws, wallCount, kans: doraIndicators.length - 1,
      isDealer: seatOf(input, me) === 0 ? 1 : 0,
      ...scoreFeatures(input),
      shanten, isTenpai: shanten === 0 ? 1 : 0, isFar: shanten >= 3 ? 1 : 0,
      total, kinds, nextTotal, winShare, ronShare, yakuDistance: distance,
      points: points / 1000, hasPoints: points > 0 ? 1 : 0,
      logPoints: Math.log((points > 0 ? points / 1000 : TYPICAL_POINTS) + 0.5),
      speed, speedLogit: Math.log((speed + 0.003) / (1.003 - speed)),
      isFuriten: isFuriten ? 1 : 0,
      isClosed: isClosed ? 1 : 0, melds: after.hand.melds.length,
      isRiichi: after.isRiichi ? 1 : 0,
      isDamaten: shanten === 0 && isClosed && !after.isRiichi ? 1 : 0,
      ...valueFeatures(reading, after),
      isPass: action.type === "pass" ? 1 : 0,
      isCall: action.type === "pon" || action.type === "chi" ? 1 : 0,
      isKan: action.type === "ankan" || action.type === "kakan" || action.type === "minkan" ? 1 : 0,
      exposure,
      ...safetyFeatures(reading, after),
      tenpaiSum: tenpai.reduce((sum, value) => sum + value, 0),
      riichis: board.opponents.filter(({ isRiichi }) => isRiichi).length,
      ...opponentFeatures(reading),
    },
  };
}

export function createCaseReader(input: SampleInput, model: DangerModel): (action: OngoingAction) => CaseFeatures {
  const reading = readBoard(input, model);
  return (action) => caseFeatures(reading, action);
}

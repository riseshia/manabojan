import type { Hand, TileKind } from "../contract/types.ts";
import { KIND_COUNT, assertHandSize, countKinds, isYaochu, kindOf } from "./tiles.ts";

export type ConcealedSet = { type: "run" | "triplet"; kind: TileKind }; // runのkindは最も小さい牌
export type Decomposition = { pair: TileKind; sets: ConcealedSet[] };

function canStartRun(counts: readonly number[], kind: TileKind): boolean {
  return kind < 27 && kind % 9 <= 6 && counts[kind + 1]! > 0 && counts[kind + 2]! > 0;
}

function listSets(counts: number[], from: TileKind): ConcealedSet[][] {
  let kind = from;
  while (kind < KIND_COUNT && counts[kind] === 0) kind++;
  if (kind === KIND_COUNT) return [[]];

  const results: ConcealedSet[][] = [];
  if (counts[kind]! >= 3) {
    counts[kind]! -= 3;
    for (const rest of listSets(counts, kind)) results.push([{ type: "triplet", kind }, ...rest]);
    counts[kind]! += 3;
  }
  if (canStartRun(counts, kind)) {
    for (const offset of [0, 1, 2]) counts[kind + offset]!--;
    for (const rest of listSets(counts, kind)) results.push([{ type: "run", kind }, ...rest]);
    for (const offset of [0, 1, 2]) counts[kind + offset]!++;
  }
  return results;
}

/** 雀頭一つと面子に余りなく分ける全通り */
export function decompose(counts: readonly number[]): Decomposition[] {
  const rest = [...counts];
  const results: Decomposition[] = [];
  for (let pair = 0; pair < KIND_COUNT; pair++) {
    if (rest[pair]! < 2) continue;
    rest[pair]! -= 2;
    for (const sets of listSets(rest, 0)) results.push({ pair, sets });
    rest[pair]! += 2;
  }
  return results;
}

/** 有無だけを見る。同じ順子3つは刻子3つにも分けられるので、刻子を先に外しても見落とさない。 */
function isAllSets(counts: readonly number[], pair: TileKind): boolean {
  let carriedByPrevious = 0;
  let carriedByCurrent = 0;
  for (let kind = 0; kind < KIND_COUNT; kind++) {
    const rest = counts[kind]! - (kind === pair ? 2 : 0) - carriedByPrevious - carriedByCurrent;
    if (rest < 0) return false;
    const runs = rest % 3;
    if (runs > 0 && (kind >= 27 || kind % 9 > 6)) return false;
    carriedByPrevious = carriedByCurrent;
    carriedByCurrent = runs;
  }
  return true;
}

export function isChiitoi(counts: readonly number[]): boolean {
  return counts.filter((count) => count === 2).length === 7;
}

export function isKokushi(counts: readonly number[]): boolean {
  let total = 0;
  for (let kind = 0; kind < KIND_COUNT; kind++) {
    if (!isYaochu(kind)) continue;
    if (counts[kind] === 0) return false;
    total += counts[kind]!;
  }
  return total === 14;
}

function isCompleteShape(counts: readonly number[], hasMelds: boolean): boolean {
  for (let pair = 0; pair < KIND_COUNT; pair++) {
    if (counts[pair]! >= 2 && isAllSets(counts, pair)) return true;
  }
  return !hasMelds && (isChiitoi(counts) || isKokushi(counts));
}

/** 13枚に一枚足すと和了形か */
export function isCompletedBy(hand: Hand, kind: TileKind): boolean {
  const counts = countKinds(hand.concealed);
  counts[kind]!++;
  return isCompleteShape(counts, hand.melds.length > 0);
}

export function waits(hand: Hand): TileKind[] {
  assertHandSize(hand, 13);
  const counts = countKinds(hand.concealed);
  const kinds: TileKind[] = [];
  for (let kind = 0; kind < KIND_COUNT; kind++) {
    if (counts[kind] === 4) continue;
    counts[kind]!++;
    if (isCompleteShape(counts, hand.melds.length > 0)) kinds.push(kind);
    counts[kind]!--;
  }
  return kinds;
}

export function ownKindCounts(hand: Hand): number[] {
  const counts = countKinds(hand.concealed);
  for (const meld of hand.melds) for (const tile of meld.tiles) counts[kindOf(tile)]!++;
  return counts;
}

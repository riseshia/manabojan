import type { Hand, ShantenResult, TileKind, UkeireResult } from "../contract/types.ts";
import { ownKindCounts } from "./shape.ts";
import { KIND_COUNT, assertHandSize, countKinds, isYaochu } from "./tiles.ts";

/** [머리 수 × 5 + 멘쯔 수] = 그때 만들 수 있는 멘쯔 후보의 최대 개수. 불가능하면 -1 */
type BlockTable = number[];

const SETS_LIMIT = 4;
const PAIR_OFFSET = SETS_LIMIT + 1;
const SUIT_STARTS = [0, 9, 18, 27] as const;

function emptyTable(): BlockTable {
  return new Array<number>(PAIR_OFFSET * 2).fill(-1);
}

function suitTable(counts: number[], start: TileKind): BlockTable {
  const table = emptyTable();
  const isNumberSuit = start < 27;
  const end = isNumberSuit ? start + 9 : KIND_COUNT;

  // 같은 묶음 집합을 순서만 바꿔 다시 세지 않도록, 한 종류 안에서는 option 번호가 줄지 않게 고른다.
  function search(from: TileKind, minOption: number, pairs: number, sets: number, partials: number): void {
    let kind = from;
    let option = minOption;
    while (kind < end && counts[kind] === 0) {
      kind++;
      option = 0;
    }
    if (kind === end) {
      const index = pairs * PAIR_OFFSET + sets;
      if (partials > table[index]!) table[index] = partials;
      return;
    }
    const count = counts[kind]!;
    const hasNext = isNumberSuit && kind + 1 < end && counts[kind + 1]! > 0;
    const hasSecond = isNumberSuit && kind + 2 < end && counts[kind + 2]! > 0;

    if (option <= 0 && count >= 3 && sets < SETS_LIMIT) {
      counts[kind]! -= 3;
      search(kind, 0, pairs, sets + 1, partials);
      counts[kind]! += 3;
    }
    if (option <= 1 && count >= 2 && pairs === 0) {
      counts[kind]! -= 2;
      search(kind, 1, 1, sets, partials);
      counts[kind]! += 2;
    }
    if (option <= 2 && count >= 2) {
      counts[kind]! -= 2;
      search(kind, 2, pairs, sets, partials + 1);
      counts[kind]! += 2;
    }
    if (option <= 3 && hasNext && hasSecond && sets < SETS_LIMIT) {
      counts[kind]!--;
      counts[kind + 1]!--;
      counts[kind + 2]!--;
      search(kind, 3, pairs, sets + 1, partials);
      counts[kind]!++;
      counts[kind + 1]!++;
      counts[kind + 2]!++;
    }
    if (option <= 4 && hasNext) {
      counts[kind]!--;
      counts[kind + 1]!--;
      search(kind, 4, pairs, sets, partials + 1);
      counts[kind]!++;
      counts[kind + 1]!++;
    }
    if (option <= 5 && hasSecond) {
      counts[kind]!--;
      counts[kind + 2]!--;
      search(kind, 5, pairs, sets, partials + 1);
      counts[kind]!++;
      counts[kind + 2]!++;
    }
    search(kind + 1, 0, pairs, sets, partials);
  }

  search(start, 0, 0, 0, 0);
  return table;
}

function mergeTables(left: BlockTable, right: BlockTable): BlockTable {
  const merged = emptyTable();
  for (let a = 0; a < left.length; a++) {
    if (left[a]! < 0) continue;
    for (let b = 0; b < right.length; b++) {
      if (right[b]! < 0) continue;
      const pairs = Math.floor(a / PAIR_OFFSET) + Math.floor(b / PAIR_OFFSET);
      const sets = (a % PAIR_OFFSET) + (b % PAIR_OFFSET);
      if (pairs > 1 || sets > SETS_LIMIT) continue;
      const index = pairs * PAIR_OFFSET + sets;
      merged[index] = Math.max(merged[index]!, left[a]! + right[b]!);
    }
  }
  return merged;
}

function shantenOfTable(table: BlockTable, meldCount: number): number {
  let best = 8;
  for (let index = 0; index < table.length; index++) {
    const sets = (index % PAIR_OFFSET) + meldCount;
    if (table[index]! < 0 || sets > SETS_LIMIT) continue;
    const pairs = Math.floor(index / PAIR_OFFSET);
    best = Math.min(best, 8 - sets * 2 - Math.min(table[index]!, SETS_LIMIT - sets) - pairs);
  }
  return best;
}

function chiitoiShanten(counts: readonly number[]): number {
  const kinds = counts.filter((count) => count > 0).length;
  const pairs = counts.filter((count) => count >= 2).length;
  return 6 - pairs + Math.max(0, 7 - kinds);
}

function kokushiShanten(counts: readonly number[]): number {
  const yaochu = counts.filter((_, kind) => isYaochu(kind));
  const kinds = yaochu.filter((count) => count > 0).length;
  return 13 - kinds - (yaochu.some((count) => count >= 2) ? 1 : 0);
}

function combineForms(counts: readonly number[], standard: number, meldCount: number): ShantenResult {
  if (meldCount > 0) return { min: standard, standard, chiitoi: null, kokushi: null };
  const chiitoi = chiitoiShanten(counts);
  const kokushi = kokushiShanten(counts);
  return { min: Math.min(standard, chiitoi, kokushi), standard, chiitoi, kokushi };
}

export function shanten(hand: Hand): ShantenResult {
  assertHandSize(hand, 13, 14);
  const counts = countKinds(hand.concealed);
  const table = SUIT_STARTS.map((start) => suitTable(counts, start)).reduce(mergeTables);
  return combineForms(counts, shantenOfTable(table, hand.melds.length), hand.melds.length);
}

export function ukeire(hand: Hand, visible: number[]): UkeireResult {
  assertHandSize(hand, 13);
  const counts = countKinds(hand.concealed);
  const own = ownKindCounts(hand);
  const meldCount = hand.melds.length;
  const tables = SUIT_STARTS.map((start) => suitTable(counts, start));
  const current = combineForms(counts, shantenOfTable(tables.reduce(mergeTables), meldCount), meldCount).min;

  const tiles: UkeireResult["tiles"] = [];
  SUIT_STARTS.forEach((start, suit) => {
    // 한 장을 더해도 바뀌는 것은 한 색뿐이라 나머지 색은 한 번만 합친다.
    const others = tables.filter((_, index) => index !== suit).reduce(mergeTables);
    for (let kind = start; kind < Math.min(start + 9, KIND_COUNT); kind++) {
      const count = 4 - own[kind]! - visible[kind]!;
      if (count <= 0) continue;
      counts[kind]!++;
      const standard = shantenOfTable(mergeTables(others, suitTable(counts, start)), meldCount);
      if (combineForms(counts, standard, meldCount).min < current) tiles.push({ kind, count });
      counts[kind]!--;
    }
  });
  return { shanten: current, tiles, total: tiles.reduce((sum, { count }) => sum + count, 0) };
}

import type { TileKind } from "../../contract/types.ts";

export const KIND_COUNT = 34;
const PAIR_OFFSET = 5;
const TABLE_SIZE = PAIR_OFFSET * 2;
const SUIT_STARTS = [0, 9, 18, 27] as const;
const CACHE_LIMIT = 60_000;

/** [雀頭の数 × 5 + 面子の数] = 作れる面子候補の最大数。不可能なら-1 */
type BlockTable = Int8Array;
export type Acceptance = { shanten: number; kinds: TileKind[]; total: number };

const suitCache = new Map<number, BlockTable>();

function buildTable(counts: number[], isNumberSuit: boolean): BlockTable {
  const table = new Int8Array(TABLE_SIZE).fill(-1);
  const end = counts.length;

  // 同じ組の集合を順番だけ変えて数え直さないよう、一種類の中ではoption番号が減らないように選ぶ。
  function search(from: number, minOption: number, pairs: number, sets: number, partials: number): void {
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
    const take = (offsets: readonly number[], next: () => void) => {
      for (const offset of offsets) counts[kind + offset]!--;
      next();
      for (const offset of offsets) counts[kind + offset]!++;
    };
    const count = counts[kind]!;
    const hasNext = isNumberSuit && kind + 1 < end && counts[kind + 1]! > 0;
    const hasSecond = isNumberSuit && kind + 2 < end && counts[kind + 2]! > 0;
    if (option <= 0 && count >= 3) take([0, 0, 0], () => search(kind, 0, pairs, sets + 1, partials));
    if (option <= 1 && count >= 2 && pairs === 0) take([0, 0], () => search(kind, 1, 1, sets, partials));
    if (option <= 2 && count >= 2) take([0, 0], () => search(kind, 2, pairs, sets, partials + 1));
    if (option <= 3 && hasNext && hasSecond) take([0, 1, 2], () => search(kind, 3, pairs, sets + 1, partials));
    if (option <= 4 && hasNext) take([0, 1], () => search(kind, 4, pairs, sets, partials + 1));
    if (option <= 5 && hasSecond) take([0, 2], () => search(kind, 5, pairs, sets, partials + 1));
    search(kind + 1, 0, pairs, sets, partials);
  }

  search(0, 0, 0, 0, 0);
  return table;
}

function suitTable(counts: readonly number[], start: TileKind): BlockTable {
  const isNumberSuit = start < 27;
  const end = isNumberSuit ? start + 9 : KIND_COUNT;
  let key = isNumberSuit ? 0 : 1;
  for (let kind = start; kind < end; kind++) key = key * 5 + counts[kind]!;
  key = key * 2 + (isNumberSuit ? 0 : 1);
  let table = suitCache.get(key);
  if (!table) {
    if (suitCache.size >= CACHE_LIMIT) suitCache.clear();
    table = buildTable(counts.slice(start, end), isNumberSuit);
    suitCache.set(key, table);
  }
  return table;
}

function mergeTables(left: BlockTable, right: BlockTable): BlockTable {
  const merged = new Int8Array(TABLE_SIZE).fill(-1);
  for (let a = 0; a < TABLE_SIZE; a++) {
    if (left[a]! < 0) continue;
    const hasPair = a >= PAIR_OFFSET;
    const limit = PAIR_OFFSET - (a % PAIR_OFFSET);
    for (let pairs = 0; pairs <= (hasPair ? 0 : 1); pairs++) {
      for (let sets = 0; sets < limit; sets++) {
        const other = right[pairs * PAIR_OFFSET + sets]!;
        if (other < 0) continue;
        const index = a + pairs * PAIR_OFFSET + sets;
        const partials = left[a]! + other;
        if (partials > merged[index]!) merged[index] = partials;
      }
    }
  }
  return merged;
}

function standardShanten(left: BlockTable, right: BlockTable, meldCount: number): number {
  const table = mergeTables(left, right);
  let best = 8;
  for (let index = 0; index < TABLE_SIZE; index++) {
    const sets = (index % PAIR_OFFSET) + meldCount;
    if (table[index]! < 0 || sets > 4) continue;
    const value = 8 - sets * 2 - Math.min(table[index]!, 4 - sets) - (index >= PAIR_OFFSET ? 1 : 0);
    if (value < best) best = value;
  }
  return best;
}

export function chiitoiShanten(counts: readonly number[]): number {
  let kinds = 0;
  let pairs = 0;
  for (const count of counts) {
    if (count > 0) kinds++;
    if (count >= 2) pairs++;
  }
  return 6 - pairs + Math.max(0, 7 - kinds);
}

export function isYaochu(kind: TileKind): boolean {
  return kind >= 27 || kind % 9 === 0 || kind % 9 === 8;
}

function kokushiShanten(counts: readonly number[]): number {
  let kinds = 0;
  let hasPair = false;
  for (let kind = 0; kind < KIND_COUNT; kind++) {
    if (counts[kind] === 0 || !isYaochu(kind)) continue;
    kinds++;
    if (counts[kind]! >= 2) hasPair = true;
  }
  return 13 - kinds - (hasPair ? 1 : 0);
}

function withSpecialForms(counts: readonly number[], standard: number, meldCount: number): number {
  return meldCount > 0 ? standard : Math.min(standard, chiitoiShanten(counts), kokushiShanten(counts));
}

export function shantenOf(counts: readonly number[], meldCount: number): number {
  const [a, b, c, d] = SUIT_STARTS.map((start) => suitTable(counts, start)) as [BlockTable, BlockTable, BlockTable, BlockTable];
  return withSpecialForms(counts, standardShanten(mergeTables(a, b), mergeTables(c, d), meldCount), meldCount);
}

/** 13枚(副露は3枚と数える)に加えるとシャンテンが下がる牌。`unseen`は種類ごとの見えていない枚数 */
export function acceptanceOf(hand: readonly number[], meldCount: number, unseen: readonly number[]): Acceptance {
  const counts = [...hand];
  const tables = SUIT_STARTS.map((start) => suitTable(counts, start));
  const shanten = shantenOf(counts, meldCount);
  const kinds: TileKind[] = [];
  let total = 0;
  SUIT_STARTS.forEach((start, suit) => {
    const others = tables.filter((_, index) => index !== suit).reduce(mergeTables);
    for (let kind = start; kind < Math.min(start + 9, KIND_COUNT); kind++) {
      if (unseen[kind]! <= 0 || counts[kind]! >= 4) continue;
      counts[kind]!++;
      if (withSpecialForms(counts, standardShanten(others, suitTable(counts, start), meldCount), meldCount) < shanten) {
        kinds.push(kind);
        total += unseen[kind]!;
      }
      counts[kind]!--;
    }
  });
  return { shanten, kinds, total };
}

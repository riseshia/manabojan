import { core } from "../../../bakeoff/claude/index.ts";
import { ownKindCounts } from "../../../bakeoff/claude/shape.ts";
import { countKinds, isYaochu } from "../../../bakeoff/claude/tiles.ts";
import type { Hand, ShantenResult, UkeireResult } from "../../../bakeoff/contract/types.ts";

/**
 * 엔진이 가장 오래 쓰는 샹텐과 유효패만, 한 색의 계산을 기억해 두는 방법으로 바꾼 코어. 값은 코어와 같다(styles.test.ts).
 * 표의 [머리 수 × 5 + 몸통 수]는 그때 만들 수 있는 타츠의 최대 개수이고, 만들 수 없으면 -1이다.
 */
type Table = Int8Array;

function compute(counts: number[], isHonor: boolean): Table {
  const table = new Int8Array(10).fill(-1);
  function search(from: number, pairs: number, sets: number, partials: number): void {
    let rank = from;
    while (rank < counts.length && counts[rank] === 0) rank++;
    if (rank === counts.length) {
      const index = pairs * 5 + sets;
      if (partials > table[index]!) table[index] = partials;
      return;
    }
    const take = (ranks: number[], next: [pairs: number, sets: number, partials: number]) => {
      if (next[0] > 1 || next[1] > 4 || ranks.some((r) => r >= counts.length)) return;
      for (const r of ranks) counts[r]!--;
      if (ranks.every((r) => counts[r]! >= 0)) search(rank, ...next);
      for (const r of ranks) counts[r]!++;
    };
    take([rank, rank, rank], [pairs, sets + 1, partials]);
    take([rank, rank], [pairs + 1, sets, partials]);
    take([rank, rank], [pairs, sets, partials + 1]);
    if (!isHonor) {
      take([rank, rank + 1, rank + 2], [pairs, sets + 1, partials]);
      take([rank, rank + 1], [pairs, sets, partials + 1]);
      take([rank, rank + 2], [pairs, sets, partials + 1]);
    }
    take([rank], [pairs, sets, partials]);
  }
  search(0, 0, 0, 0);
  return table;
}

/** 내용이 같은 표에 같은 번호를 준다. 서로 다른 표는 얼마 되지 않아 합친 결과까지 기억해 둘 수 있다 */
const tables: Table[] = [];
const ids = new Map<string, number>();
const merged: number[][] = [];

function intern(table: Table): number {
  const key = table.join();
  let id = ids.get(key);
  if (id === undefined) {
    ids.set(key, (id = tables.push(table) - 1));
    merged.push([]);
  }
  return id;
}

const known = { numbers: new Map<number, number>(), honors: new Map<number, number>() };

function tableOf(counts: number[], suit: number): number {
  const isHonor = suit === 3;
  const start = suit * 9;
  const end = isHonor ? 34 : start + 9;
  let key = 0;
  for (let kind = start; kind < end; kind++) key = key * 5 + counts[kind]!;
  const cache = isHonor ? known.honors : known.numbers;
  let id = cache.get(key);
  if (id === undefined) cache.set(key, (id = intern(compute(counts.slice(start, end), isHonor))));
  return id;
}

function combine(left: Table, right: Table): Table {
  const table = new Int8Array(10).fill(-1);
  for (let a = 0; a < 10; a++) {
    if (left[a]! < 0) continue;
    for (let b = 0; b < (a < 5 ? 10 : 5); b++) {
      if (right[b]! < 0 || (a % 5) + (b % 5) > 4) continue;
      table[a + b] = Math.max(table[a + b]!, left[a]! + right[b]!);
    }
  }
  return table;
}

function merge(left: number, right: number): number {
  return (merged[left]![right] ??= intern(combine(tables[left]!, tables[right]!)));
}
const mergeAll = (parts: number[]) => parts.reduce((left, right) => merge(left, right));

function standardOf(id: number, meldCount: number): number {
  const table = tables[id]!;
  let best = 8;
  for (let index = 0; index < 10; index++) {
    const sets = (index % 5) + meldCount;
    if (table[index]! < 0 || sets > 4) continue;
    best = Math.min(best, 8 - sets * 2 - Math.min(table[index]!, 4 - sets) - (index < 5 ? 0 : 1));
  }
  return best;
}

function resultOf(counts: number[], table: number, meldCount: number): ShantenResult {
  const standard = standardOf(table, meldCount);
  if (meldCount > 0) return { min: standard, standard, chiitoi: null, kokushi: null };
  let [kinds, pairs, orphans, orphanPair] = [0, 0, 0, 0];
  for (let kind = 0; kind < 34; kind++) {
    const count = counts[kind]!;
    if (count === 0) continue;
    kinds++;
    if (count >= 2) pairs++;
    if (!isYaochu(kind)) continue;
    orphans++;
    if (count >= 2) orphanPair = 1;
  }
  const chiitoi = 6 - pairs + Math.max(0, 7 - kinds);
  const kokushi = 13 - orphans - orphanPair;
  return { min: Math.min(standard, chiitoi, kokushi), standard, chiitoi, kokushi };
}

const SUITS = [0, 1, 2, 3] as const;

function shanten({ concealed, melds }: Hand): ShantenResult {
  const counts = countKinds(concealed);
  return resultOf(counts, mergeAll(SUITS.map((suit) => tableOf(counts, suit))), melds.length);
}

function ukeire(hand: Hand, visible: number[]): UkeireResult {
  const counts = countKinds(hand.concealed);
  const own = ownKindCounts(hand);
  const meldCount = hand.melds.length;
  const suits = SUITS.map((suit) => tableOf(counts, suit));
  const { min: current } = resultOf(counts, mergeAll(suits), meldCount);
  const tiles: UkeireResult["tiles"] = [];
  for (const suit of SUITS) {
    const others = mergeAll(suits.filter((_, index) => index !== suit));
    for (let kind = suit * 9; kind < Math.min(suit * 9 + 9, 34); kind++) {
      const count = 4 - own[kind]! - visible[kind]!;
      if (count <= 0) continue;
      counts[kind]!++;
      if (resultOf(counts, merge(others, tableOf(counts, suit)), meldCount).min < current) tiles.push({ kind, count });
      counts[kind]!--;
    }
  }
  return { shanten: current, tiles, total: tiles.reduce((sum, { count }) => sum + count, 0) };
}

const fastCore: typeof core = { ...core, shanten, ukeire };
export { fastCore as core };

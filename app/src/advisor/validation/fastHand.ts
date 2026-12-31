import type { TileKind } from "@contract";

/**
 * シミュレーション専用の速いシャンテン計算。エンジンとコアのコードを使わず、別に計算する。
 * 一色で「メンツm個(+雀頭)を作るには何枚足りないか」を求め、4色を合わせる。
 */
const IMPOSSIBLE = 99;
const SETS = 4;
/** [雀頭なし 0〜4メンツ, 雀頭あり 0〜4メンツ] */
type Needs = Uint8Array;
const needsCache = new Map<number, Needs>();

function computeNeeds(counts: readonly number[], isHonor: boolean): Needs {
  // 状態: 一つ前から始めた順子の数、その前から始めた順子の数、メンツの数、雀頭
  let states = new Map<number, number>([[0, 0]]);
  const length = isHonor ? 7 : 9;
  for (let rank = 0; rank < length; rank++) {
    const next = new Map<number, number>();
    for (const [state, cost] of states) {
      const previous = state % 5;
      const earlier = Math.floor(state / 5) % 5;
      const sets = Math.floor(state / 25) % 5;
      const head = Math.floor(state / 125);
      const maxRuns = isHonor || rank > 6 ? 0 : SETS - sets;
      for (let runs = 0; runs <= maxRuns; runs++) {
        for (let triplet = 0; triplet <= (sets + runs < SETS ? 1 : 0); triplet++) {
          for (let pair = 0; pair <= 1 - head; pair++) {
            const used = previous + earlier + runs + triplet * 3 + pair * 2;
            if (used > 4) continue;
            const key = runs + previous * 5 + (sets + runs + triplet) * 25 + (head + pair) * 125;
            const total = cost + Math.max(0, used - counts[rank]!);
            if (total < (next.get(key) ?? IMPOSSIBLE)) next.set(key, total);
          }
        }
      }
    }
    states = next;
  }
  const needs = new Uint8Array(10).fill(IMPOSSIBLE);
  for (const [state, cost] of states) {
    if (state % 25 !== 0) continue;
    const index = Math.floor(state / 25);
    needs[index] = Math.min(needs[index]!, cost);
  }
  return needs;
}

function needsOf(counts: Uint8Array, suit: number): Needs {
  const start = suit * 9;
  const length = suit === 3 ? 7 : 9;
  let key = suit === 3 ? 1 : 0;
  for (let i = 0; i < length; i++) key = key * 5 + counts[start + i]!;
  key = key * 2 + (suit === 3 ? 1 : 0);
  const known = needsCache.get(key);
  if (known) return known;
  const needs = computeNeeds([...counts.subarray(start, start + length)], suit === 3);
  needsCache.set(key, needs);
  return needs;
}

function combine(a: Needs, b: Needs): Needs {
  const merged = new Uint8Array(10).fill(IMPOSSIBLE);
  for (let m = 0; m <= SETS; m++) {
    for (let n = 0; n <= SETS - m; n++) {
      const plain = a[m]! + b[n]!;
      const withHead = Math.min(a[m + 5]! + b[n]!, a[m]! + b[n + 5]!);
      if (plain < merged[m + n]!) merged[m + n] = plain;
      if (withHead < merged[m + n + 5]!) merged[m + n + 5] = withHead;
    }
  }
  return merged;
}

function specialShanten(counts: Uint8Array): number {
  let pairs = 0;
  let kinds = 0;
  let orphans = 0;
  let orphanPair = 0;
  for (let kind = 0; kind < 34; kind++) {
    const count = counts[kind]!;
    if (count === 0) continue;
    kinds++;
    if (count >= 2) pairs++;
    if (kind >= 27 || kind % 9 === 0 || kind % 9 === 8) {
      orphans++;
      if (count >= 2) orphanPair = 1;
    }
  }
  return Math.min(6 - pairs + Math.max(0, 7 - kinds), 13 - orphans - orphanPair);
}

export function shantenOf(counts: Uint8Array): number {
  const half = combine(needsOf(counts, 0), needsOf(counts, 1));
  const other = combine(needsOf(counts, 2), needsOf(counts, 3));
  return Math.min(combine(half, other)[9]! - 1, specialShanten(counts));
}

/** aとbを合わせてメンツ4個と雀頭を作るときに、足りない枚数 */
function finish(a: Needs, b: Needs): number {
  let least = IMPOSSIBLE;
  for (let m = 0; m <= SETS; m++) least = Math.min(least, a[m + 5]! + b[SETS - m]!, a[m]! + b[SETS - m + 5]!);
  return least;
}

/** シャンテンが進む種類。countsは13枚 */
export function improvingKinds(counts: Uint8Array, shanten: number): TileKind[] {
  const suits = [0, 1, 2, 3].map((suit) => needsOf(counts, suit));
  // 1枚で進むシャンテンは1なので、七対子と国士無双のほうが遠ければ見なくてよい。
  const isSpecialNear = specialShanten(counts) <= shanten;
  const kinds: TileKind[] = [];
  for (let suit = 0; suit < 4; suit++) {
    const [a, b, c] = suits.filter((_, i) => i !== suit) as [Needs, Needs, Needs];
    const others = combine(combine(a, b), c);
    for (let kind = suit * 9; kind < (suit === 3 ? 34 : suit * 9 + 9); kind++) {
      if (counts[kind]! >= 4) continue;
      counts[kind]!++;
      const isCloser = finish(needsOf(counts, suit), others) - 1 < shanten || (isSpecialNear && specialShanten(counts) < shanten);
      counts[kind]!--;
      if (isCloser) kinds.push(kind);
    }
  }
  return kinds;
}

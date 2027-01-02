/**
 * 一色の牌の並びに番号を付け、面子と雀頭に足りない枚数を覚える。
 * 一枚の出し入れは番号から番号への表で済むので、シャンテンは変わった色だけ見直せばよい。
 * 中身は牌の並びだけで決まるので、局面をまたいで使い回す。
 */
const RANKS = 9;
const HONOR_RANKS = 7;
const SETS = 4;
/** 雀頭なしの0〜4面子、雀頭ありの0〜4面子の順 */
export const NEED_SIZE = 10;
const IMPOSSIBLE = 40;
const POWERS = [1, 5, 25, 125, 625, 3125, 15625, 78125, 390625, 1953125] as const;

let capacity = 1 << 13;
let size = 0;
const idsOfCode = [new Int32Array(POWERS[RANKS]), new Int32Array(POWERS[HONOR_RANKS])] as const;
let codes = new Int32Array(capacity);
let added = new Int32Array(capacity * RANKS).fill(-1);
let removed = new Int32Array(capacity * RANKS).fill(-1);
/** 対子、種類、ヤオチュウ牌の種類、ヤオチュウ牌の対子の有無 */
let specials = new Uint8Array(capacity * 4);
/** 番号 × NEED_SIZE + 位置 */
export let needs = new Uint8Array(capacity * NEED_SIZE);
/** 番号 × 9 + 順位 */
export let counts = new Uint8Array(capacity * RANKS);

function widen<T extends Uint8Array | Int32Array>(old: T, next: T): T {
  next.set(old);
  return next;
}

function grow(): void {
  capacity *= 2;
  codes = widen(codes, new Int32Array(capacity));
  needs = widen(needs, new Uint8Array(capacity * NEED_SIZE));
  counts = widen(counts, new Uint8Array(capacity * RANKS));
  specials = widen(specials, new Uint8Array(capacity * 4));
  added = widen(added, new Int32Array(capacity * RANKS).fill(-1));
  removed = widen(removed, new Int32Array(capacity * RANKS).fill(-1));
}

/** 添字は (((一つ前から始まる順子 × 5 + 二つ前から始まる順子) × 5 + 面子) × 2 + 雀頭) */
const STATES = 5 * 5 * 5 * 2;
let costs = new Uint8Array(STATES);
let nextCosts = new Uint8Array(STATES);

function relax(total: number, used: number, next: number): void {
  if (used <= 4 && total < nextCosts[next]!) nextCosts[next] = total;
}

function fillNeeds(id: number, isHonor: boolean): void {
  costs.fill(IMPOSSIBLE);
  costs[0] = 0;
  const length = isHonor ? HONOR_RANKS : RANKS;
  for (let rank = 0; rank < length; rank++) {
    const held = counts[id * RANKS + rank]!;
    nextCosts.fill(IMPOSSIBLE);
    for (let state = 0; state < STATES; state++) {
      const cost = costs[state]!;
      if (cost === IMPOSSIBLE) continue;
      const head = state & 1;
      const rest = state >> 1;
      const sets = rest % 5;
      const earlier = ((rest / 5) | 0) % 5;
      const previous = (rest / 25) | 0;
      const maxRuns = isHonor || rank > 6 ? 0 : SETS - sets;
      for (let runs = 0; runs <= maxRuns; runs++) {
        const used = previous + earlier + runs;
        if (used > 4) break;
        const next = ((runs * 5 + previous) * 5 + sets + runs) * 2;
        relax(cost + Math.max(0, used - held), used, next + head);
        if (head === 0) relax(cost + Math.max(0, used + 2 - held), used + 2, next + 1);
        if (sets + runs < SETS) relax(cost + Math.max(0, used + 3 - held), used + 3, next + 2 + head);
      }
    }
    [costs, nextCosts] = [nextCosts, costs];
  }
  for (let sets = 0; sets <= SETS; sets++) {
    needs[id * NEED_SIZE + sets] = costs[sets * 2]!;
    needs[id * NEED_SIZE + sets + 5] = costs[sets * 2 + 1]!;
  }
}

function fillSpecials(id: number, isHonor: boolean): void {
  let [pairs, kinds, orphans, hasOrphanPair] = [0, 0, 0, 0];
  for (let rank = 0; rank < RANKS; rank++) {
    const count = counts[id * RANKS + rank]!;
    if (count === 0) continue;
    kinds++;
    if (count >= 2) pairs++;
    if (!isHonor && rank !== 0 && rank !== 8) continue;
    orphans++;
    if (count >= 2) hasOrphanPair = 1;
  }
  specials.set([pairs, kinds, orphans, hasOrphanPair], id * 4);
}

function idOf(code: number, isHonor: boolean): number {
  const ids = idsOfCode[isHonor ? 1 : 0];
  const known = ids[code]!;
  if (known > 0) return known - 1;
  if (size === capacity) grow();
  const id = size++;
  ids[code] = id + 1;
  codes[id] = code;
  for (let rank = 0, rest = code; rank < RANKS; rank++, rest = (rest / 5) | 0) counts[id * RANKS + rank] = rest % 5;
  fillNeeds(id, isHonor);
  fillSpecials(id, isHonor);
  return id;
}

export function suitIdOf(hand: ArrayLike<number>, suit: number): number {
  let code = 0;
  for (let rank = (suit === 3 ? HONOR_RANKS : RANKS) - 1; rank >= 0; rank--) code = code * 5 + hand[suit * RANKS + rank]!;
  return idOf(code, suit === 3);
}

export function addTile(id: number, rank: number, suit: number): number {
  const known = added[id * RANKS + rank]!;
  if (known >= 0) return known;
  const next = idOf(codes[id]! + POWERS[rank]!, suit === 3);
  added[id * RANKS + rank] = next;
  return next;
}

export function removeTile(id: number, rank: number, suit: number): number {
  const known = removed[id * RANKS + rank]!;
  if (known >= 0) return known;
  const next = idOf(codes[id]! - POWERS[rank]!, suit === 3);
  removed[id * RANKS + rank] = next;
  return next;
}

/** 二つの並びを合わせたときの、足りない枚数の表 */
export function mergeNeeds(a: Uint8Array, aAt: number, b: Uint8Array, bAt: number, into: Uint8Array, at: number): void {
  for (let total = 0; total <= SETS; total++) {
    let plain = IMPOSSIBLE;
    let headed = IMPOSSIBLE;
    for (let sets = 0; sets <= total; sets++) {
      const aPlain = a[aAt + sets]!;
      const bPlain = b[bAt + total - sets]!;
      plain = Math.min(plain, aPlain + bPlain);
      headed = Math.min(headed, aPlain + b[bAt + total - sets + 5]!, a[aAt + sets + 5]! + bPlain);
    }
    into[at + total] = plain;
    into[at + total + 5] = headed;
  }
}

/** 面子sets個と雀頭を作るのに足りない枚数 */
export function missingFor(sets: number, a: Uint8Array, aAt: number, b: Uint8Array, bAt: number): number {
  let least = IMPOSSIBLE;
  for (let own = 0; own <= sets; own++) {
    least = Math.min(least, a[aAt + own + 5]! + b[bAt + sets - own]!, a[aAt + own]! + b[bAt + sets - own + 5]!);
  }
  return least;
}

/** 七対子と国士無双のシャンテン。鳴いていない手だけに使う */
export function specialShantens(a: number, b: number, c: number, d: number): [chiitoi: number, kokushi: number] {
  const sum = (at: number) => specials[a * 4 + at]! + specials[b * 4 + at]! + specials[c * 4 + at]! + specials[d * 4 + at]!;
  return [6 - sum(0) + Math.max(0, 7 - sum(1)), 13 - sum(2) - Math.min(1, sum(3))];
}

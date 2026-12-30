import type { Hand, ShantenResult, UkeireResult } from "../contract/types";
export const KINDS = Array.from({ length: 34 }, (_, i) => i);
export const kind = (t: string) => "mpsz".indexOf(t[1]!) * 9 + (Number(t[0]) || 5) - 1;
export const face = (k: number) => String((k % 9) + 1) + "mpsz"[Math.floor(k / 9)];
export const faces = (k: number) =>
  k < 27 && k % 9 === 4 ? ["0" + face(k)[1], face(k)] : [face(k)];
export const WALL = KINDS.flatMap((k) => [faces(k)[0]!, face(k), face(k), face(k)]);
export const outside = (k: number) => k >= 27 || k % 9 === 0 || k % 9 === 8;
export const ORPHANS = KINDS.filter(outside);
export const sort = (ts: string[]) =>
  ts.sort((a, b) => kind(a) - kind(b) || Number(a[0]) - Number(b[0]));
export const all = (h: Hand) => h.concealed.concat(h.melds.flatMap((m) => m.tiles));
export function counts(ts: string[]) {
  const c = KINDS.map(() => 0);
  for (const t of ts) c[kind(t)]!++;
  return c;
}
type Groups = { sets: number; partial: number; head: number };
export type Cache = Map<number, Groups[]>;
function suitOptions(c: number[], start: number, cache: Cache) {
  const end = Math.min(start + 9, 34);
  let key = start === 27 ? 100 : 0;
  for (let k = start; k < end; k++) key = 5 * key + c[k]!;
  const cached = cache.get(key);
  if (cached) return cached;
  const choices: Groups[] = [];
  function search(i: number, m: number, d: number, p: number) {
    while (i < end && !c[i]) i++;
    if (i === end) {
      // For the same head choice, more sets and at least as much progress always dominate.
      for (const g of choices)
        if (g.head === p && g.sets >= m && 2 * g.sets + g.partial >= 2 * m + d) return;
      choices.push({ sets: m, partial: d, head: p });
      return;
    }
    c[i]!--;
    const next = i < 27 && i % 9 < 8 && c[i + 1];
    const gap = i < 27 && i % 9 < 7 && c[i + 2];
    if (next && gap) {
      c[i + 1]!--;
      c[i + 2]!--;
      search(i, m + 1, d, p);
      c[i + 1]!++;
      c[i + 2]!++;
    }
    if (c[i]) {
      c[i]!--;
      if (c[i]) {
        c[i]!--;
        search(i, m + 1, d, p);
        c[i]!++;
      }
      if (!p) search(i, m, d, 1);
      if (d + m < 4) search(i, m, d + 1, p);
      c[i]!++;
    }
    if (m + d < 4) {
      if (next) {
        c[i + 1]!--;
        search(i, m, d + 1, p);
        c[i + 1]!++;
      }
      if (gap) {
        c[i + 2]!--;
        search(i, m, d + 1, p);
        c[i + 2]!++;
      }
    }
    if (!c[i] || m + d >= 4) search(i + 1, m, d, p);
    c[i]!++;
  }
  search(start, 0, 0, 0);
  cache.set(key, choices);
  return choices;
}
function distance(c: number[], melds: number, cache: Cache): ShantenResult {
  let standard = 8,
    chiitoi = null,
    kokushi = null;
  if (!melds) {
    let pairs = 0,
      distinct = 0;
    for (const n of c) {
      if (n) distinct++;
      if (n >= 2) pairs++;
    }
    chiitoi = 6 - pairs + Math.max(0, 7 - distinct);
    kokushi = 13 - ORPHANS.filter((k) => c[k]).length - Number(ORPHANS.some((k) => c[k]! >= 2));
  }
  const options = [0, 9, 18, 27].map((i) => suitOptions(c, i, cache));
  function combine(i: number, m: number, d: number, p: number) {
    if (i === 4) {
      standard = Math.min(standard, 8 - 2 * m - Math.min(d, 4 - m) - p);
      return;
    }
    for (const g of options[i]!)
      if (p + g.head <= 1) combine(i + 1, m + g.sets, d + g.partial, p + g.head);
  }
  combine(0, melds, 0, 0);
  return { standard, chiitoi, kokushi, min: Math.min(standard, chiitoi ?? 99, kokushi ?? 99) };
}
export const shanten = (h: Hand, cache: Cache = new Map()) =>
  distance(counts(h.concealed), h.melds.length, cache);
export function ukeire(h: Hand, visible: number[], cache: Cache = new Map()): UkeireResult {
  const c = counts(h.concealed),
    own = counts(all(h)),
    s = distance(c, h.melds.length, cache).min;
  let total = 0;
  const tiles = [];
  for (const k of KINDS) {
    const count = 4 - own[k]! - visible[k]!;
    if (count <= 0) continue;
    c[k]!++;
    if (distance(c, h.melds.length, cache).min < s) {
      total += count;
      tiles.push({ kind: k, count });
    }
    c[k]!--;
  }
  return { shanten: s, total, tiles };
}
export type Shape = { pair: number; runs: number[]; sets: number[]; special?: "pairs" | "orphans" };
export function shapes(c: number[], closed: boolean) {
  const results: Shape[] = [],
    runs: number[] = [],
    sets: number[] = [];
  if (closed) {
    if (c.filter((n) => n === 2).length === 7)
      results.push({ special: "pairs", pair: -1, runs: [], sets: [] });
    if (ORPHANS.every((k) => c[k]) && ORPHANS.some((k) => c[k] === 2))
      results.push({ special: "orphans", pair: -1, runs: [], sets: [] });
  }
  function split(k: number, pair: number) {
    while (k < 34 && !c[k]) k++;
    if (k === 34) {
      if (pair >= 0) results.push({ pair, runs: [...runs], sets: [...sets] });
      return;
    }
    if (pair < 0 && c[k]! >= 2) {
      c[k]! -= 2;
      split(k, k);
      c[k]! += 2;
    }
    if (c[k]! >= 3) {
      c[k]! -= 3;
      sets.push(k);
      split(k, pair);
      sets.pop();
      c[k]! += 3;
    }
    if (k < 27 && k % 9 < 7 && c[k + 1] && c[k + 2]) {
      c[k]!--;
      c[k + 1]!--;
      c[k + 2]!--;
      runs.push(k);
      split(k, pair);
      runs.pop();
      c[k]!++;
      c[k + 1]!++;
      c[k + 2]!++;
    }
  }
  split(0, -1);
  return results;
}
function complete(c: number[], i = 0, pair = false): boolean {
  while (i < 34 && !c[i]) i++;
  if (i === 34) return pair;
  if (!pair && c[i]! >= 2) {
    c[i]! -= 2;
    const ok = complete(c, i, true);
    c[i]! += 2;
    if (ok) return true;
  }
  if (c[i]! >= 3) {
    c[i]! -= 3;
    const ok = complete(c, i, pair);
    c[i]! += 3;
    if (ok) return true;
  }
  if (i >= 27 || i % 9 >= 7 || !c[i + 1] || !c[i + 2]) return false;
  c[i]!--;
  c[i + 1]!--;
  c[i + 2]!--;
  const ok = complete(c, i, pair);
  c[i]!++;
  c[i + 1]!++;
  c[i + 2]!++;
  return ok;
}
export function waits(h: Hand) {
  const c = counts(h.concealed),
    sizes = [0, 0, 0, 0];
  for (const t of h.concealed) sizes[Math.floor(kind(t) / 9)]!++;
  const pairs = !h.melds.length && c.filter((n) => n === 2).length === 6;
  const orphans = !h.melds.length && h.concealed.every((t) => outside(kind(t)));
  return KINDS.filter((k) => {
    if (c[k] === 4) return false;
    if (pairs && c[k] === 1) return true;
    if (orphans && outside(k) && ORPHANS.every((i) => i === k || c[i])) return true;
    // Each suit must contain whole groups, with one pair across all suits.
    const suit = Math.floor(k / 9);
    let heads = 0;
    for (let i = 0; i < 4; i++) {
      const mod = (sizes[i]! + Number(i === suit)) % 3;
      if (mod === 1 || (mod === 2 && ++heads > 1)) return false;
    }
    c[k]!++;
    const ok = complete(c);
    c[k]!--;
    return ok;
  });
}

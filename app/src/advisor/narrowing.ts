import type { Hand, TileFace, TileKind, UkeireResult } from "@contract";
import { countKinds, faceOf, isHonor, kindOf, shifted } from "./tiles";
import type { Narrowing } from "./types";

type Progress = { hand: Hand; ukeire: UkeireResult };
type Split = { sets: number; partials: number; head: 0 | 1 };

const SETS = 4;
const NONE = new Array<number>((SETS + 1) * 2).fill(-1);
/** [雀頭の数 × 5 + 面子の数] = そのとき作れる面子の候補(2枚の形)の最大数。できなければ-1 */
const suitTables = new Map<string, number[]>();

function suitTable(counts: readonly number[], isHonors: boolean): number[] {
  const key = `${isHonors}${counts.join("")}`;
  const known = suitTables.get(key);
  if (known) return known;
  const table = [...NONE];
  const first = counts.findIndex((count) => count > 0);
  if (first < 0) table[0] = 0;
  else {
    const take = (offsets: number[], sets: number, partials: number, head: number) => {
      const rest = [...counts];
      for (const offset of offsets) {
        if (!rest[first + offset]) return;
        rest[first + offset]!--;
      }
      suitTable(rest, isHonors).forEach((most, index) => {
        const to = index + sets + head * (SETS + 1);
        if (most < 0 || (index % (SETS + 1)) + sets > SETS || to >= NONE.length) return;
        table[to] = Math.max(table[to]!, most + partials);
      });
    };
    take([0], 0, 0, 0);
    take([0, 0, 0], 1, 0, 0);
    take([0, 0], 0, 0, 1);
    take([0, 0], 0, 1, 0);
    if (!isHonors) {
      take([0, 1, 2], 1, 0, 0);
      take([0, 1], 0, 1, 0);
      take([0, 2], 0, 1, 0);
    }
  }
  suitTables.set(key, table);
  return table;
}

/** 面子手としての、テンパイまでの枚数と、それを実現する分け方 */
function splitsOf(counts: readonly number[], called: number): { shanten: number; splits: Split[] } {
  const merged = [0, 9, 18, 27].map((start) => suitTable(counts.slice(start, Math.min(start + 9, 34)), start === 27)).reduce((a, b) => {
    const both = [...NONE];
    a.forEach((x, i) => b.forEach((y, j) => {
      if (x < 0 || y < 0 || i + j >= NONE.length || (i % (SETS + 1)) + (j % (SETS + 1)) > SETS) return;
      both[i + j] = Math.max(both[i + j]!, x + y);
    }));
    return both;
  });
  const all = merged.flatMap((most, index) => {
    const sets = (index % (SETS + 1)) + called;
    if (most < 0 || sets > SETS) return [];
    const [partials, head] = [Math.min(most, SETS - sets), index > SETS ? 1 as const : 0 as const];
    return [{ sets, partials, head, shanten: 2 * SETS - 2 * sets - partials - head }];
  });
  const shanten = Math.min(...all.map((each) => each.shanten));
  return { shanten, splits: all.filter((each) => each.shanten === shanten) };
}

function added(counts: readonly number[], ...kinds: TileKind[]): number[] {
  const next = [...counts];
  for (const kind of kinds) next[kind]!++;
  return next;
}

/** この牌が入ると、形がどう進むか。setsは、それで面子になる2枚の形 */
export function progressBy(counts: readonly number[], called: number, kind: TileKind): { sets: [TileKind, TileKind][]; isHead: boolean } | null {
  const target = splitsOf(counts, called).shanten - 1;
  const full = added(counts, kind);
  if (splitsOf(full, called).shanten !== target) return null;
  const pairs = [[0, 0], ...(isHonor(kind) ? [] : [[-2, -1], [-1, 1], [1, 2]])].map((offsets) => offsets.map((offset) => shifted(kind, offset)));
  const sets = pairs.filter((pair): pair is [TileKind, TileKind] => {
    if (pair.some((each) => each === null)) return false;
    const rest = added(full);
    for (const each of [kind, ...(pair as TileKind[])]) rest[each]!--;
    return rest.every((count) => count >= 0) && splitsOf(rest, called + 1).shanten === target;
  });
  const rest = added(full);
  rest[kind]! -= 2;
  const isHead = rest[kind]! >= 0 && splitsWithoutHead(rest, called) - 1 === target;
  return { sets, isHead };
}

function splitsWithoutHead(counts: readonly number[], called: number): number {
  const most = [0, 9, 18, 27].map((start) => suitTable(counts.slice(start, Math.min(start + 9, 34)), start === 27).slice(0, SETS + 1)).reduce((a, b) => {
    const both = new Array<number>(SETS + 1).fill(-1);
    a.forEach((x, i) => b.forEach((y, j) => { if (x >= 0 && y >= 0 && i + j <= SETS) both[i + j] = Math.max(both[i + j]!, x + y); }));
    return both;
  });
  return Math.min(...most.flatMap((partials, own) => (partials < 0 || own + called > SETS ? [] : [2 * SETS - 2 * (own + called) - Math.min(partials, SETS - own - called)])));
}

/** 面子をいちばん多く取った分け方。いくつもあれば全部 */
function mainSplits(counts: readonly number[], called: number): Split[] {
  const { splits } = splitsOf(counts, called);
  const most = Math.max(...splits.map(({ sets }) => sets));
  return splits.filter(({ sets }) => sets === most);
}

export const isHeadless = (counts: readonly number[], called: number) => mainSplits(counts, called).every(({ sets, partials, head }) => head === 0 && sets + partials === SETS);

/** 面子は増えず、面子の候補か雀頭が増えるだけで進む牌か。候補が足りている手では進まない */
export function isNewShape(counts: readonly number[], called: number, kind: TileKind): boolean {
  const [before, after] = [splitsOf(counts, called), splitsOf(added(counts, kind), called)];
  const [{ sets }] = mainSplits(counts, called) as [Split];
  return after.shanten < before.shanten && after.splits.some((split) => split.sets === sets);
}

/**
 * 同じ枚数でテンパイする二つの手で、ownの受け入れがotherより少ない理由。
 * 失った枚数の半分より多くを説明できるものだけを返し、どれにも当たらなければnull。discardは、ownで切った牌。
 */
export function narrowingOf(own: Progress, other: Progress, discard: TileFace): Narrowing | null {
  const called = own.hand.melds.length;
  const { shanten } = own.ukeire;
  if (shanten < 1 || other.ukeire.shanten !== shanten || other.hand.melds.length !== called) return null;
  const [mine, theirs] = [own, other].map(({ hand }) => countKinds(hand.concealed)) as [number[], number[]];
  // 七対子や国士無双のほうが早い手は、面子の話では説明できない
  if ([mine, theirs].some((counts) => splitsOf(counts, called).shanten !== shanten)) return null;
  const kept = new Set(own.ukeire.tiles.map(({ kind }) => kind));
  const lost = other.ukeire.tiles.filter(({ kind }) => !kept.has(kind)).map((each) => ({ ...each, by: progressBy(theirs, called, each.kind) }));
  const total = lost.reduce((sum, { count }) => sum + count, 0);
  const cut = kindOf(discard);

  const found: { size: number; why: Narrowing }[] = [];
  const accepted = own.ukeire.tiles.map(({ kind }) => progressBy(mine, called, kind));
  if (isHeadless(mine, called) && !isHeadless(theirs, called) && accepted.every((by) => by !== null && (by.sets.length > 0 || by.isHead)) && accepted.some((by) => by!.isHead)) {
    found.push({ size: lost.filter(({ kind }) => isNewShape(theirs, called, kind)).reduce((sum, { count }) => sum + count, 0), why: { code: "NO_HEAD" } });
  }
  const shapes = new Map<string, { size: number; why: Narrowing }>();
  const count = (key: string, size: number, why: Narrowing) => {
    const known = shapes.get(key) ?? { size: 0, why };
    known.size += size;
    shapes.set(key, known);
  };
  for (const { kind, count: size, by } of lost) {
    if (!by || by.isHead || by.sets.length === 0) continue;
    const intact = by.sets.filter(([a, b]) => mine[a]! >= (a === b ? 2 : 1) && mine[b]! >= 1);
    if (intact.length === 0) {
      const [pair] = by.sets;
      if (by.sets.length === 1 && pair!.includes(cut)) count(`broken${pair!.join()}`, size, { code: "BROKEN", shape: shapeOf(pair!), tiles: pair!.map((each) => (each === cut ? discard : faceOf(each))) });
      continue;
    }
    // もう一枚あればこの牌も受け入れられるなら、その牌を二つの形で取り合っている
    const contested = [...new Set(intact.flat())].filter((each) => {
      const more = added(mine, each);
      return splitsOf(more, called).shanten === shanten && splitsOf(added(more, kind), called).shanten < shanten;
    });
    for (const each of contested) count(`shared${each}`, size, { code: "SHARED", tile: faceOf(each), isCut: each === cut });
  }
  const [most] = [...found, ...shapes.values()].sort((a, b) => b.size - a.size);
  return most && most.size * 2 > total ? most.why : null;
}

function shapeOf([a, b]: [TileKind, TileKind]): "pair" | "ryanmen" | "kanchan" | "penchan" {
  if (a === b) return "pair";
  if (b - a === 2) return "kanchan";
  return shifted(a, -1) === null || shifted(b, 1) === null ? "penchan" : "ryanmen";
}

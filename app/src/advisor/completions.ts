import type { TileKind } from "@contract";
import { isHonor } from "./tiles";

/** 順子は一番小さい牌で表す */
export type CompletedSet = { kind: TileKind; isRun: boolean };
/** 鳴いた面子を除いた完成形。missingは、手牌に足りない枚数 */
export type Completion = { sets: CompletedSet[]; head: TileKind; missing: number };

type Partial = { sets: CompletedSet[]; head: TileKind | null; missing: number };

const SETS = 4;
const COPIES = 4;
const SUIT_STARTS = [0, 9, 18, 27] as const;

export const tilesIn = ({ kind, isRun }: CompletedSet): TileKind[] => (isRun ? [kind, kind + 1, kind + 2] : [kind, kind, kind]);

/** 4面子1雀頭のうち、足りない牌がlimit枚以下で、足りない牌がまだ見えずに残っているものすべて */
export function completionsOf(counts: readonly number[], unseen: readonly number[], meldCount: number, limit: number): Completion[] {
  const needed = SETS - meldCount;

  /** 一色で作れる、面子と雀頭の組 */
  function partialsOf(start: number): Partial[] {
    const length = isHonor(start) ? 7 : 9;
    const options = Array.from({ length }, (_, rank) => start + rank)
      .flatMap((kind): CompletedSet[] => [...(isHonor(kind) || rankOf(kind) > 6 ? [] : [{ kind, isRun: true }]), { kind, isRun: false }]);
    const used = new Map<TileKind, number>();
    const found: Partial[] = [];

    /** 牌を使い、足りない枚数の増えた分を返す。もう残っていない牌が要るならnull */
    function take(tiles: TileKind[]): number | null {
      let added = 0;
      let isPossible = true;
      for (const kind of tiles) {
        const count = (used.get(kind) ?? 0) + 1;
        used.set(kind, count);
        if (count > counts[kind]!) added++;
        if (count > COPIES || count - counts[kind]! > unseen[kind]!) isPossible = false;
      }
      return isPossible ? added : null;
    }
    const release = (tiles: TileKind[]) => { for (const kind of tiles) used.set(kind, used.get(kind)! - 1); };

    function extend(from: number, sets: CompletedSet[], head: TileKind | null, missing: number): void {
      found.push({ sets, head, missing });
      if (sets.length === needed) return;
      for (let i = from; i < options.length; i++) {
        const tiles = tilesIn(options[i]!);
        const added = take(tiles);
        if (added !== null && missing + added <= limit) extend(i, [...sets, options[i]!], head, missing + added);
        release(tiles);
      }
    }
    extend(0, [], null, 0);
    for (let kind = start; kind < start + length; kind++) {
      const added = take([kind, kind]);
      if (added !== null && added <= limit) extend(0, [], kind, added);
      release([kind, kind]);
    }
    return found;
  }

  function merge(some: Partial[], others: Partial[]): Partial[] {
    const byMissing = [...others].sort((a, b) => a.missing - b.missing);
    return some.flatMap((a) => {
      const merged: Partial[] = [];
      for (const b of byMissing) {
        if (a.missing + b.missing > limit) break;
        if (a.sets.length + b.sets.length > needed || (a.head !== null && b.head !== null)) continue;
        merged.push({ sets: [...a.sets, ...b.sets], head: a.head ?? b.head, missing: a.missing + b.missing });
      }
      return merged;
    });
  }

  const [man, pin, sou, honors] = SUIT_STARTS.map(partialsOf) as [Partial[], Partial[], Partial[], Partial[]];
  return merge(merge(man, pin), merge(sou, honors))
    .flatMap(({ sets, head, missing }) => (sets.length === needed && head !== null ? [{ sets, head, missing }] : []));
}

const rankOf = (kind: TileKind) => kind % 9;

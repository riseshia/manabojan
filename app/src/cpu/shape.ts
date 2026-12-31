import type { TileKind } from "@contract";

/** 目で見て付ける形の点。待ちの枚数は数えず、「両面は広い、カンチャンは狭い」だけを使う */
const POINTS = { set: 10, ryanmen: 6, kanchan: 3.5, penchan: 3, pair: 3.5, head: 2.5, middle: 1.2, near: 0.8, edge: 0.4, honor: 0.2, attached: 1 };

/** 手を面子、塔子、対子、孤立牌に分け、いちばん良い分け方の点を返す。isGoneは、もう出てこないと気づいた牌か */
export function shapeOf(counts: number[], isGone: (kind: TileKind) => boolean): number {
  let total = 0;
  let head = 0;
  for (const start of [0, 9, 18]) {
    const suit = bestSplit(counts.slice(start, start + 9), (rank) => rank >= 0 && rank <= 8 && !isGone(start + rank));
    total += suit.any;
    head = Math.max(head, suit.withPair - suit.any + POINTS.head);
  }
  for (let kind = 27; kind < counts.length; kind++) {
    const count = counts[kind]!;
    const pair = isGone(kind) ? 0 : POINTS.pair;
    total += [0, POINTS.honor, pair, POINTS.set, POINTS.set][count]!;
    if (count === 2) head = Math.max(head, POINTS.head);
  }
  return total + head;
}

/** anyはいちばん良い分け方、withPairは対子を一つ以上残す分け方の点 */
function bestSplit(held: number[], isAlive: (rank: number) => boolean): { any: number; withPair: number } {
  const counts = [...held];
  const best = { any: 0, withPair: -Infinity };

  function search(from: number, points: number, hasPair: boolean): void {
    let rank = from;
    while (rank < 9 && counts[rank] === 0) rank++;
    if (rank === 9) {
      best.any = Math.max(best.any, points);
      if (hasPair) best.withPair = Math.max(best.withPair, points);
      return;
    }
    const take = (ranks: number[], gained: number, isPair = false) => {
      if (ranks.at(-1)! > 8) return;
      for (const each of ranks) counts[each]!--;
      if (ranks.every((each) => counts[each]! >= 0)) search(rank, points + gained, hasPair || isPair);
      for (const each of ranks) counts[each]!++;
    };
    take([rank, rank, rank], POINTS.set);
    take([rank, rank], isAlive(rank) ? POINTS.pair : 0, true);
    take([rank, rank + 1, rank + 2], POINTS.set);
    take([rank, rank + 1], [0, POINTS.penchan, POINTS.ryanmen][Number(isAlive(rank - 1)) + Number(isAlive(rank + 2))]!);
    take([rank, rank + 2], isAlive(rank + 1) ? POINTS.kanchan : 0);
    take([rank], loneOf(rank));
  }
  function loneOf(rank: number): number {
    const own = rank === 0 || rank === 8 ? POINTS.edge : rank === 1 || rank === 7 ? POINTS.near : POINTS.middle;
    const isAttached = held[rank]! > 1 || [-2, -1, 1, 2].some((offset) => (held[rank + offset] ?? 0) > 0);
    return own + (isAttached ? POINTS.attached : 0);
  }
  search(0, 0, false);
  return best;
}

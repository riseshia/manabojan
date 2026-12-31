import { core } from "@core";
import type { Hand, TileFace, TileKind } from "@contract";
import { type Completion, completionsOf, tilesIn } from "./completions";
import type { Sight } from "./sight";
import { countKinds, isRed, kindOf, sortTiles } from "./tiles";
import type { Block, Division } from "./types";

type Part = { role: Block["role"]; tiles: TileKind[] };
type Split = { blocks: { role: Block["role"]; held: TileKind[]; needs: TileKind[] }[]; left: TileKind[] };

/** 七対子にそろえる対子の数 */
const PAIRS = 7;

/** 手牌の牌を、足りない牌の少ない形から順に配る。残りが余る牌になる */
function splitOf(counts: readonly number[], { sets, head }: Completion): Split {
  const rest = [...counts];
  const parts: Part[] = [...sets.map((set): Part => ({ role: "set", tiles: tilesIn(set) })), { role: "head", tiles: [head, head] }];
  const missingIn = ({ tiles }: Part) => countKinds([]).map((_, kind) => Math.max(0, tiles.filter((each) => each === kind).length - rest[kind]!)).reduce((a, b) => a + b, 0);
  const blocks: Split["blocks"] = [];
  while (parts.length > 0) {
    parts.sort((a, b) => missingIn(a) - missingIn(b) || b.tiles.length - a.tiles.length);
    const { role, tiles } = parts.shift()!;
    const [held, needs]: [TileKind[], TileKind[]] = [[], []];
    for (const kind of tiles) {
      if (rest[kind]! > 0) {
        rest[kind]!--;
        held.push(kind);
      } else needs.push(kind);
    }
    blocks.push({ role, held, needs });
  }
  return { blocks, left: rest.flatMap((count, kind) => new Array<TileKind>(count).fill(kind)) };
}

const keyOf = ({ blocks }: Split) => blocks.map(({ role, held }) => `${role}${held.join()}`).sort().join("|");

/**
 * テンパイにいちばん近い完成形から見た、手牌の分け方。残りの牌で作れる組み合わせが多いものを選ぶ。
 * cutを余らせる分け方があればそれを優先する。勧める牌を余りに描けないと、絵と結論が食い違って見えるため。
 * 国士無双の手は面子で分けられないのでnull。
 */
export function divisionOf({ unseen }: Sight, hand: Hand, cut: TileFace | null): Division | null {
  const tiles = [...hand.concealed, ...(cut ? [cut] : [])];
  const counts = countKinds(tiles);
  const { min, standard, chiitoi } = core.shanten(hand);
  if (standard > min) return chiitoi === min ? faced(tiles, pairsOf(counts), cut) : null;

  let forms: Completion[] = [];
  for (let limit = 0; forms.length === 0; limit++) forms = completionsOf(counts, unseen, hand.melds.length, limit);
  const found = new Map<string, { split: Split; weight: number }>();
  for (const form of forms) {
    const split = splitOf(counts, form);
    const lacking = countKinds([]);
    for (const { needs } of split.blocks) for (const kind of needs) lacking[kind]!++;
    const weight = lacking.reduce((product, count, kind) => {
      for (let more = 0; more < count; more++) product *= (unseen[kind]! - more) / (more + 1);
      return product;
    }, 1);
    const key = keyOf(split);
    const known = found.get(key);
    if (!known) {
      found.set(key, { split, weight });
      continue;
    }
    known.weight += weight;
    const open = [...split.blocks];
    for (const block of known.split.blocks) {
      const at = open.findIndex(({ role, held }) => role === block.role && held.join() === block.held.join());
      const [same] = open.splice(at, 1);
      block.needs = [...new Set([...block.needs, ...same!.needs])];
    }
  }
  const splits = [...found.values()].sort((a, b) => b.weight - a.weight).map(({ split }) => split);
  return faced(tiles, splits.find(({ left }) => cut !== null && left.includes(kindOf(cut))) ?? splits[0]!, cut);
}

function pairsOf(counts: readonly number[]): Split {
  const kinds = (wanted: (count: number) => boolean) => counts.flatMap((count, kind) => (wanted(count) ? [kind] : []));
  const pairs = kinds((count) => count >= 2).slice(0, PAIRS);
  return {
    blocks: pairs.map((kind) => ({ role: "pair", held: [kind, kind], needs: [] })),
    left: counts.flatMap((count, kind) => new Array<TileKind>(pairs.includes(kind) ? count - 2 : count).fill(kind)),
  };
}

/** 種類を実際の牌に戻す。同じ5なら、赤い牌を面子のほうに残す。切る牌が赤いときだけは余りに置く */
function faced(tiles: TileFace[], { blocks, left }: Split, cut: TileFace | null): Division {
  const pool = [...tiles].sort((a, b) => Number(isRed(b)) - Number(isRed(a)));
  const take = (kind: TileKind, isLeft: boolean) => {
    const own = pool.map((tile, index) => ({ tile, index })).filter(({ tile }) => kindOf(tile) === kind);
    const { index } = own.find(({ tile }) => isLeft === (tile === cut)) ?? own[0]!;
    return pool.splice(index, 1)[0]!;
  };
  const spare = [...left].sort((a, b) => a - b).map((kind) => take(kind, true));
  const first = (each: Split["blocks"][number]) => Math.min(...each.held, ...each.needs) + (each.role === "head" ? 100 : 0);
  return {
    blocks: [...blocks].sort((a, b) => first(a) - first(b)).map(({ role, held, needs }) => ({
      role, held: sortTiles(held.map((kind) => take(kind, false))), needs: [...needs].sort((a, b) => a - b), missing: (role === "set" ? 3 : 2) - held.length,
    })),
    left: sortTiles(spare),
  };
}

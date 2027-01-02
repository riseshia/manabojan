import type { TileKind } from "@contract";

/** 順子は一番小さい牌で表す */
export type MeldShape = { type: "chi" | "pon" | "minkan" | "ankan"; kind: TileKind };
/** countsは副露で使っている枚数 */
export type MeldSet = { melds: readonly MeldShape[]; counts: Uint8Array; isMenzen: boolean };

const tilesIn = ({ type, kind }: MeldShape): TileKind[] =>
  type === "chi" ? [kind, kind + 1, kind + 2] : new Array<TileKind>(type === "pon" ? 3 : 4).fill(kind);

/** 副露の組に番号を付ける。鳴いた順が違っても同じ番号になる */
export function createMeldSets() {
  const sets: MeldSet[] = [];
  const ids = new Map<string, number>();
  const grown = new Map<number, number>();

  function idOf(melds: readonly MeldShape[]): number {
    const sorted = [...melds].sort((a, b) => a.kind - b.kind || a.type.localeCompare(b.type));
    const key = sorted.map(({ type, kind }) => `${type}${kind}`).join();
    const known = ids.get(key);
    if (known !== undefined) return known;
    const counts = new Uint8Array(34);
    for (const kind of sorted.flatMap(tilesIn)) counts[kind]!++;
    ids.set(key, sets.length);
    sets.push({ melds: sorted, counts, isMenzen: sorted.every(({ type }) => type === "ankan") });
    return sets.length - 1;
  }

  function add(id: number, type: "chi" | "pon", kind: TileKind): number {
    const key = (id * 34 + kind) * 2 + Number(type === "pon");
    const known = grown.get(key);
    if (known !== undefined) return known;
    const next = idOf([...sets[id]!.melds, { type, kind }]);
    grown.set(key, next);
    return next;
  }

  return { sets, idOf, add };
}

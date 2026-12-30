import type { Hand, PlayerIndex, TileFace, TileKind } from "@contract";

export const KIND_COUNT = 34;
export const PLAYERS: readonly PlayerIndex[] = [0, 1, 2, 3];

export function kindOf(face: TileFace): TileKind {
  return "mpsz".indexOf(face[1]!) * 9 + (Number(face[0]) || 5) - 1;
}

export function faceOf(kind: TileKind): TileFace {
  return `${(kind % 9) + 1}${"mpsz"[Math.floor(kind / 9)]}`;
}

export function isRed(face: TileFace): boolean {
  return face[0] === "0";
}

export function isHonor(kind: TileKind): boolean {
  return kind >= 27;
}

export function isDragon(kind: TileKind): boolean {
  return kind >= 31;
}

export function isYaochu(kind: TileKind): boolean {
  return isHonor(kind) || kind % 9 === 0 || kind % 9 === 8;
}

/** 같은 색에서 offset만큼 떨어진 종류. 색을 벗어나면 null */
export function shifted(kind: TileKind, offset: number): TileKind | null {
  const rank = (kind % 9) + offset;
  return isHonor(kind) || rank < 0 || rank > 8 ? null : kind + offset;
}

export function sortTiles(tiles: readonly TileFace[]): TileFace[] {
  const order = (face: TileFace) => kindOf(face) * 2 + (isRed(face) ? 0 : 1);
  return [...tiles].sort((a, b) => order(a) - order(b));
}

export function removeTiles(tiles: readonly TileFace[], removed: readonly TileFace[]): TileFace[] {
  const rest = [...tiles];
  for (const tile of removed) {
    const index = rest.indexOf(tile);
    if (index < 0) throw new Error(`손에 없는 패: ${tile}`);
    rest.splice(index, 1);
  }
  return rest;
}

export function uniqueFaces(tiles: readonly TileFace[]): TileFace[] {
  return [...new Set(tiles)];
}

export function countKinds(tiles: readonly TileFace[]): number[] {
  const counts = new Array<number>(KIND_COUNT).fill(0);
  for (const tile of tiles) counts[kindOf(tile)]!++;
  return counts;
}

export function tilesOf(hand: Hand): TileFace[] {
  return [...hand.concealed, ...hand.melds.flatMap((meld) => meld.tiles)];
}

export function isMenzen(hand: Hand): boolean {
  return hand.melds.every((meld) => meld.type === "ankan");
}

export function doraKindOf(indicator: TileFace): TileKind {
  const kind = kindOf(indicator);
  if (isDragon(kind)) return kind === 33 ? 31 : kind + 1;
  if (isHonor(kind)) return kind === 30 ? 27 : kind + 1;
  return kind % 9 === 8 ? kind - 8 : kind + 1;
}

export function countDora(tiles: readonly TileFace[], indicators: readonly TileFace[]): number {
  const kinds = indicators.map(doraKindOf);
  return tiles.reduce(
    (sum, tile) => sum + (isRed(tile) ? 1 : 0) + kinds.filter((kind) => kind === kindOf(tile)).length,
    0,
  );
}

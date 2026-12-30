import type { Hand, PlayerIndex, TileFace, TileKind } from "../contract/types.ts";

const SUITS = ["m", "p", "s", "z"] as const;

export const KIND_COUNT = 34;
export const HAKU: TileKind = 31;
export const HATSU: TileKind = 32;
export const CHUN: TileKind = 33;
export const PLAYERS: readonly PlayerIndex[] = [0, 1, 2, 3];

const FACES: readonly TileFace[] = Array.from(
  { length: KIND_COUNT },
  (_, kind) => `${(kind % 9) + 1}${SUITS[Math.floor(kind / 9)]}`,
);
const KINDS: ReadonlyMap<TileFace, TileKind> = new Map([
  ...FACES.map((face, kind): [TileFace, TileKind] => [face, kind]),
  ["0m", 4],
  ["0p", 13],
  ["0s", 22],
]);

/** 정렬된 패 한 벌 */
export const FULL_SET: readonly TileFace[] = FACES.flatMap((face) =>
  face[0] === "5" && face[1] !== "z" ? [`0${face[1]}`, face, face, face] : [face, face, face, face],
);

export function kindOf(face: TileFace): TileKind {
  const kind = KINDS.get(face);
  if (kind === undefined) throw new Error(`알 수 없는 패: ${face}`);
  return kind;
}

export function faceOf(kind: TileKind): TileFace {
  return FACES[kind]!;
}

export function isRed(face: TileFace): boolean {
  return face[0] === "0";
}

export function isHonor(kind: TileKind): boolean {
  return kind >= 27;
}

export function isWind(kind: TileKind): boolean {
  return kind >= 27 && kind <= 30;
}

export function isDragon(kind: TileKind): boolean {
  return kind >= HAKU;
}

export function isTerminal(kind: TileKind): boolean {
  return kind < 27 && (kind % 9 === 0 || kind % 9 === 8);
}

export function isYaochu(kind: TileKind): boolean {
  return isHonor(kind) || isTerminal(kind);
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

/** 후로는 깡이어도 3장으로 센다 */
export function handSize(hand: Hand): number {
  return hand.concealed.length + hand.melds.length * 3;
}

export function assertHandSize(hand: Hand, ...sizes: number[]): void {
  if (!sizes.includes(handSize(hand))) {
    throw new Error(`손패는 ${sizes.join("장 또는 ")}장이어야 한다: ${handSize(hand)}장`);
  }
}

export function isMenzen(hand: Hand): boolean {
  return hand.melds.every((meld) => meld.type === "ankan");
}

export function doraKindOf(indicator: TileFace): TileKind {
  const kind = kindOf(indicator);
  if (isDragon(kind)) return kind === CHUN ? HAKU : kind + 1;
  if (isWind(kind)) return kind === 30 ? 27 : kind + 1;
  return kind % 9 === 8 ? kind - 8 : kind + 1;
}

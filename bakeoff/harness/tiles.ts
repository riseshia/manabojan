import type { Hand, Meld, RoundSetup, TileFace, TileKind } from "../contract/types.ts";

export const WALL_SIZE = 136;
export const DEAL_END = 52;
export const LIVE_END = 122;
export const DORA_START = 126;
export const URA_START = 131;
const SUITS = "mpsz";

export function kindOf(face: TileFace): TileKind {
  const digit = Number(face[0]);
  return SUITS.indexOf(face[1]!) * 9 + (digit === 0 ? 5 : digit) - 1;
}

export function faceOf(kind: TileKind): TileFace {
  return `${(kind % 9) + 1}${SUITS[Math.floor(kind / 9)]}`;
}

export function isRed(face: TileFace): boolean {
  return face[0] === "0";
}

export function compareFaces(a: TileFace, b: TileFace): number {
  return kindOf(a) - kindOf(b) || Number(isRed(b)) - Number(isRed(a));
}

export function sortFaces(faces: readonly TileFace[]): TileFace[] {
  return [...faces].sort(compareFaces);
}

/** "123m0p5z" → ["1m","2m","3m","0p","5z"] */
export function parseTiles(notation: string): TileFace[] {
  return [...notation.matchAll(/(\d+)([mpsz])/g)].flatMap(([, digits, suit]) =>
    [...digits!].map((digit) => `${digit}${suit}`),
  );
}

export const FULL_SET: readonly TileFace[] = Array.from({ length: 34 }, (_, kind) => {
  const face = faceOf(kind);
  const first = kind < 27 && kind % 9 === 4 ? `0${face[1]}` : face;
  return [first, face, face, face];
}).flat();

export function handSize(hand: Hand): number {
  return hand.concealed.length + hand.melds.length * 3;
}

export function countKinds(faces: readonly TileFace[]): number[] {
  const counts = Array<number>(34).fill(0);
  for (const face of faces) counts[kindOf(face)]!++;
  return counts;
}

export function facesOfHand(hand: Hand): TileFace[] {
  return [...hand.concealed, ...hand.melds.flatMap((meld) => meld.tiles)];
}

export function meldOf(type: Meld["type"], notation: string, calledTile: TileFace | null = null): Meld {
  const tiles = sortFaces(parseTiles(notation));
  if (type === "ankan") return { type, tiles, calledTile: null, from: null, seq: null };
  return { type, tiles, calledTile: calledTile ?? tiles[0]!, from: 3, seq: type === "kakan" ? 0 : null };
}

export type WallPlan = {
  /** 親から席順 */
  hands: [string, string, string, string];
  draws?: string;
  /** ツモ順番(0から)ごとの指定。流局直前のように後ろだけ決めるときに使う。 */
  drawsAt?: Record<number, string>;
  rinshan?: string;
  dora?: string;
  ura?: string;
};

/** 指定のない位置は残り牌をkind順に埋める。埋まる牌に頼る事例は直接指定すること。 */
export function buildWall(plan: WallPlan): TileFace[] {
  const wall = Array<TileFace | null>(WALL_SIZE).fill(null);
  const remaining = [...FULL_SET];
  const place = (start: number, end: number, notation: string) => {
    parseTiles(notation).forEach((face, offset) => {
      if (start + offset >= end) throw new Error(`牌山指定が範囲を超える: ${notation}`);
      const index = remaining.indexOf(face);
      if (index < 0) throw new Error(`牌山に${face}が足りない`);
      remaining.splice(index, 1);
      wall[start + offset] = face;
    });
  };
  plan.hands.forEach((hand, seat) => {
    if (parseTiles(hand).length !== 13) throw new Error(`配牌が13枚でない: ${hand}`);
    place(seat * 13, seat * 13 + 13, hand);
  });
  place(DEAL_END, LIVE_END, plan.draws ?? "");
  for (const [index, tile] of Object.entries(plan.drawsAt ?? {})) place(DEAL_END + Number(index), LIVE_END, tile);
  place(LIVE_END, DORA_START, plan.rinshan ?? "");
  place(DORA_START, URA_START, plan.dora ?? "");
  place(URA_START, WALL_SIZE, plan.ura ?? "");
  return wall.map((face) => face ?? remaining.shift()!);
}

export const DEFAULT_SETUP: Omit<RoundSetup, "wall"> = {
  roundWind: 0,
  roundNumber: 1,
  honba: 0,
  deposits: 0,
  scores: [25000, 25000, 25000, 25000],
};

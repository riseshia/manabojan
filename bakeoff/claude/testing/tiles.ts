import type { Hand, Meld, PlayerIndex, RoundSetup, TileFace, WinContext } from "../../contract/types.ts";
import { FULL_SET, removeTiles, sortTiles } from "../tiles.ts";

/** "123m0p1z" → ["1m", "2m", "3m", "0p", "1z"] */
export function parse(text: string): TileFace[] {
  return [...text.matchAll(/(\d+)([mpsz])/g)].flatMap(([, ranks, suit]) => [...ranks!].map((rank) => rank + suit));
}

export function meld(type: Meld["type"], text: string, from: PlayerIndex = 0): Meld {
  const tiles = sortTiles(parse(text));
  if (type === "ankan") return { type, tiles, calledTile: null, from: null, seq: null };
  return { type, tiles, calledTile: parse(text)[0]!, from, seq: type === "kakan" ? 0 : null };
}

export function hand(text: string, ...melds: Meld[]): Hand {
  return { concealed: sortTiles(parse(text)), melds };
}

export function context(change: Partial<WinContext> = {}): WinContext {
  return {
    method: "ron", seatWind: 1, roundWind: 0, riichi: "none", ippatsu: false, rinshan: false, chankan: false,
    lastTile: false, firstTurn: false, doraIndicators: [], uraIndicators: [], ...change,
  };
}

type WallPlan = {
  hands?: (string | undefined)[]; // 친부터 자리순
  draws?: Record<number, string>; // 1부터 센 쯔모 순서
  rinshan?: string;
  dora?: string;
  ura?: string;
};

/** 지정하지 않은 손은 남는 패를 띄엄띄엄 모은 노텐 손으로, 나머지 자리는 정렬된 순서로 채운다 */
export function planWall({ hands = [], draws = {}, rinshan = "", dora = "3z", ura = "3z" }: WallPlan): TileFace[] {
  const wall: (TileFace | null)[] = new Array(136).fill(null);
  const put = (start: number, text = "") => parse(text).forEach((tile, i) => { wall[start + i] = tile; });
  hands.forEach((text, seat) => put(seat * 13, text));
  for (const [order, tile] of Object.entries(draws)) put(51 + Number(order), tile);
  put(122, rinshan);
  put(126, dora);
  put(131, ura);
  const rest = removeTiles(FULL_SET, wall.filter((tile) => tile !== null));
  for (const seat of [0, 1, 2, 3]) {
    if (hands[seat]) continue;
    for (let i = 0; i < 13; i++) wall[seat * 13 + i] = rest.splice((i * 10) % rest.length, 1)[0]!;
  }
  return wall.map((tile) => tile ?? rest.shift()!);
}

export function setup(wall: TileFace[], change: Partial<RoundSetup> = {}): RoundSetup {
  return {
    wall, roundWind: 0, roundNumber: 1, honba: 0, deposits: 0, scores: [25000, 25000, 25000, 25000], ...change,
  };
}

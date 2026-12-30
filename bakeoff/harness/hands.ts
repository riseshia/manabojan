import type { Hand, Meld, TileFace, TileKind, WinContext } from "../contract/types.ts";
import type { Random } from "./random.ts";
import { faceOf, FULL_SET, sortFaces } from "./tiles.ts";

type Group = { type: "chi" | "triplet"; kind: TileKind };

/** 남은 실물에서만 꺼내 5장째 패나 두 번째 적5가 생기지 않게 한다. */
class TilePool {
  #faces: TileFace[];
  #random: Random;
  constructor(random: Random) {
    this.#random = random;
    this.#faces = random.shuffle(FULL_SET);
  }
  take(kind: TileKind): TileFace | null {
    const normal = faceOf(kind);
    const red = `0${normal[1]}`;
    const candidates = this.#faces.filter((face) => face === normal || (face === red && normal[0] === "5"));
    if (candidates.length === 0) return null;
    const face = this.#random.pick(candidates);
    this.#faces.splice(this.#faces.indexOf(face), 1);
    return face;
  }
  takeAll(kinds: readonly TileKind[]): TileFace[] | null {
    const taken: TileFace[] = [];
    for (const kind of kinds) {
      const face = this.take(kind);
      if (!face) return null;
      taken.push(face);
    }
    return taken;
  }
  takeAny(count: number): TileFace[] {
    return this.#faces.splice(0, count);
  }
}

const YAOCHU = [0, 8, 9, 17, 18, 26, 27, 28, 29, 30, 31, 32, 33];
const KIND_POOLS: readonly (readonly TileKind[])[] = [
  Array.from({ length: 34 }, (_, kind) => kind),
  Array.from({ length: 27 }, (_, kind) => kind),
  Array.from({ length: 9 }, (_, kind) => kind),
  [...Array.from({ length: 9 }, (_, kind) => kind + 9), 27, 28, 29, 30, 31, 32, 33],
  YAOCHU,
  [27, 28, 29, 30, 31, 32, 33],
  [27, 28, 29, 30, 0, 1, 2],
  [31, 32, 33, 0, 9, 18],
  [0, 8, 9, 17, 18, 26],
  [19, 20, 21, 23, 25, 32],
  [0, 1, 2, 9, 10, 11, 18, 19, 20],
];

function toMeld(group: Group, tiles: TileFace[], isKan: boolean, random: Random): Meld {
  const sorted = sortFaces(tiles);
  if (group.type === "chi") return { type: "chi", tiles: sorted, calledTile: random.pick(sorted), from: 3, seq: null };
  const type = isKan ? random.pick(["minkan", "kakan", "ankan"] as const) : "pon";
  if (type === "ankan") return { type, tiles: sorted, calledTile: null, from: null, seq: null };
  return { type, tiles: sorted, calledTile: random.pick(sorted), from: 3, seq: type === "kakan" ? 0 : null };
}

export type WinCase = { hand: Hand; tile: TileFace; context: WinContext };

function randomContext(random: Random, hand: Hand): WinContext {
  const isMenzen = hand.melds.every(({ type }) => type === "ankan");
  const hasKan = hand.melds.some(({ type }) => type !== "chi" && type !== "pon");
  const method = random.pick(["ron", "tsumo"] as const);
  const isFirstTurn = method === "tsumo" && hand.melds.length === 0 && random.next() < 0.03;
  const riichi = isMenzen && !isFirstTurn && random.next() < 0.5 ? random.pick(["riichi", "riichi", "double"] as const) : "none";
  const special = isFirstTurn ? 1 : random.next();
  const isRinshan = method === "tsumo" && hasKan && special < 0.1;
  const isChankan = method === "ron" && special < 0.05;
  const indicators = random.shuffle(FULL_SET);
  const doraCount = 1 + random.int(hasKan ? 4 : 1);
  return {
    method,
    seatWind: random.pick([0, 1, 2, 3] as const),
    roundWind: random.pick([0, 1] as const),
    riichi,
    // 매뉴얼에서 복합하지 않는 조합은 진행 쪽이 만들지 않아야 하므로 입력에 넣지 않는다.
    ippatsu: riichi !== "none" && !isRinshan && random.next() < 0.2,
    rinshan: isRinshan,
    chankan: isChankan,
    lastTile: !isFirstTurn && !isRinshan && !isChankan && random.next() < 0.05,
    firstTurn: isFirstTurn,
    doraIndicators: indicators.slice(0, doraCount),
    uraIndicators: indicators.slice(doraCount, doraCount * 2),
  };
}

function standardWin(random: Random): { hand: Hand; tile: TileFace } | null {
  const pool = new TilePool(random);
  const kinds = random.pick(KIND_POOLS);
  const meldCount = random.next() < 0.5 ? 0 : random.int(5);
  const tripletRate = random.pick([0.1, 0.4, 0.9]);
  const concealed: TileFace[] = [];
  const melds: Meld[] = [];
  for (let index = 0; index < 4; index++) {
    const kind = random.pick(kinds);
    const isChi = kind < 27 && kind % 9 <= 6 && random.next() >= tripletRate;
    const isKan = !isChi && index < meldCount && random.next() < 0.5;
    const group: Group = { type: isChi ? "chi" : "triplet", kind };
    const tiles = pool.takeAll(isChi ? [kind, kind + 1, kind + 2] : Array<TileKind>(isKan ? 4 : 3).fill(kind));
    if (!tiles) return null;
    if (index < meldCount) melds.push(toMeld(group, tiles, isKan, random));
    else concealed.push(...tiles);
  }
  const pairKind = random.pick(kinds);
  const pair = pool.takeAll([pairKind, pairKind]);
  return pair ? splitWinTile(random, [...concealed, ...pair], melds) : null;
}

function splitWinTile(random: Random, tiles: TileFace[], melds: Meld[]): { hand: Hand; tile: TileFace } {
  const index = random.int(tiles.length);
  return { hand: { concealed: sortFaces(tiles.filter((_, other) => other !== index)), melds }, tile: tiles[index]! };
}

function specialWin(random: Random): { hand: Hand; tile: TileFace } | null {
  const pool = new TilePool(random);
  const shape = random.int(3);
  if (shape === 0) {
    const kinds = random.shuffle(random.next() < 0.3 ? YAOCHU : KIND_POOLS[random.int(2)]!).slice(0, 7);
    const tiles = pool.takeAll(kinds.flatMap((kind) => [kind, kind]));
    return tiles && splitWinTile(random, tiles, []);
  }
  if (shape === 1) {
    const tiles = pool.takeAll([...YAOCHU, random.pick(YAOCHU)]);
    return tiles && splitWinTile(random, tiles, []);
  }
  const suit = random.int(3) * 9;
  const tiles = pool.takeAll([0, 0, 0, 1, 2, 3, 4, 5, 6, 7, 8, 8, 8, random.int(9)].map((offset) => suit + offset));
  return tiles && splitWinTile(random, tiles, []);
}

/** 대부분 화료형이고, 일부는 한 장을 바꿔 미완성이나 역 없음도 섞는다. */
export function randomWinCase(random: Random): WinCase {
  for (;;) {
    const made = random.next() < 0.06 ? specialWin(random) : standardWin(random);
    if (!made) continue;
    const context = randomContext(random, made.hand);
    const isBroken = random.next() < 0.03;
    if (!isBroken) return { ...made, context };
    const used = [...made.hand.concealed, ...made.hand.melds.flatMap(({ tiles }) => tiles)];
    const rest = random.shuffle(FULL_SET).filter((face) => used.filter((other) => other === face).length < (face[0] === "0" ? 1 : 3));
    return { hand: made.hand, tile: rest[0]!, context };
  }
}

export function randomHand(random: Random, size: 13 | 14): Hand {
  const pool = new TilePool(random);
  const melds: Meld[] = [];
  const meldCount = random.next() < 0.5 ? 0 : random.int(5);
  while (melds.length < meldCount) {
    const kind = random.int(34);
    const isChi = kind < 27 && kind % 9 <= 6 && random.next() < 0.5;
    const isKan = !isChi && random.next() < 0.3;
    const tiles = pool.takeAll(isChi ? [kind, kind + 1, kind + 2] : Array<TileKind>(isKan ? 4 : 3).fill(kind));
    if (tiles) melds.push(toMeld({ type: isChi ? "chi" : "triplet", kind }, tiles, isKan, random));
  }
  const count = size - meldCount * 3;
  if (random.next() < 0.5) return { concealed: sortFaces(pool.takeAny(count)), melds };
  // 균등하게 뽑은 손은 대부분 3샹텐 이상이라, 한두 색에 몰아 분해가 여러 갈래인 손을 만든다.
  const kinds = random.pick(KIND_POOLS);
  const concealed: TileFace[] = [];
  for (let attempt = 0; concealed.length < count && attempt < 200; attempt++) {
    const face = pool.take(random.pick(kinds));
    if (face) concealed.push(face);
  }
  return { concealed: sortFaces([...concealed, ...pool.takeAny(count - concealed.length)]), melds };
}

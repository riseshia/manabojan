import { core } from "@core";
import type { PlayerView, TileFace, WinContext } from "@contract";
import { improvingKinds, shantenOf } from "./fastHand";

/**
 * リーチのない門前の局面で、打牌一つ一つの実際の価値を測るモンテカルロ。
 * エンジンの評価式と定数は使わない。役と点数だけは、コアのルール計算を使う。
 *
 * 打牌のあと、見えない牌を混ぜて最後まで打つ。候補どうしで同じ山を使うので、差だけが残る。
 * 鳴きと守備は入れていない。そのため「門前で手を作る力」だけを比べる。
 */
export type Pilot = "speed" | "value";
/** ほかの人が捨てた当たり牌で実際にロンする割合。待ち牌を止める人やオリる人を見込んだ値 */
const RON_RATE = 0.5;
/** 自分のn巡目に、ほかの人が局を終わらせる割合。simpleCpu4人の800局で測った(run.mjs hazard) */
export const OTHERS_END_BY_TURN = [
  0, 0, 0, 0.004, 0.014, 0.018, 0.038, 0.047, 0.071, 0.08, 0.131, 0.14, 0.152, 0.169, 0.191, 0.194, 0.22, 0.24,
];

const kindOf = (face: TileFace) => "mpsz".indexOf(face[1]!) * 9 + (Number(face[0]) || 5) - 1;
const faceOf = (kind: number): TileFace => `${(kind % 9) + 1}${"mpsz"[Math.floor(kind / 9)]}`;
const isRed = (face: TileFace) => face[0] === "0";

export function randomFrom(seed: number): () => number {
  let state = seed | 0;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let mixed = Math.imul(state ^ (state >>> 15), 1 | state);
    mixed = (mixed + Math.imul(mixed ^ (mixed >>> 7), 61 | mixed)) ^ mixed;
    return ((mixed ^ (mixed >>> 14)) >>> 0) / 2 ** 32;
  };
}

function shuffle<T>(items: T[], random: () => number): T[] {
  for (let i = items.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [items[i], items[j]] = [items[j]!, items[i]!];
  }
  return items;
}

function countsOf(tiles: readonly TileFace[]): Uint8Array {
  const counts = new Uint8Array(34);
  for (const tile of tiles) counts[kindOf(tile)]!++;
  return counts;
}

function doraKinds(indicators: readonly TileFace[]): number[] {
  return indicators.map((face) => {
    const kind = kindOf(face);
    if (kind >= 31) return kind === 33 ? 31 : kind + 1;
    if (kind >= 27) return kind === 30 ? 27 : kind + 1;
    return kind % 9 === 8 ? kind - 8 : kind + 1;
  });
}

function unseenTiles(view: PlayerView): TileFace[] {
  const all: TileFace[] = Array.from({ length: 136 }, (_, i) => {
    const rank = (Math.floor(i / 4) % 9) + 1;
    return `${rank === 5 && i % 4 === 0 && i < 108 ? 0 : rank}${"mpsz"[Math.floor(i / 36)]}`;
  });
  const seen = [
    ...view.hand.concealed, ...(view.drawn ? [view.drawn.tile] : []), ...view.doraIndicators,
    ...view.players.flatMap(({ river, melds }) => [
      ...river.filter(({ calledBy }) => calledBy === null).map(({ tile }) => tile), ...melds.flatMap(({ tiles }) => tiles),
    ]),
  ];
  for (const tile of seen) all.splice(all.indexOf(tile), 1);
  return all;
}

export type CandidateResult = { tile: TileFace; /** 前半と後半の標本の、1局あたりの平均得点 */ halves: [number, number]; winRate: number; averageWin: number };

export function measureDiscards(view: PlayerView, samples: number, seed: number): CandidateResult[] {
  const held = [...view.hand.concealed, view.drawn!.tile];
  const discards = [...new Set(held)];
  const pilots: Pilot[] = ["speed", "value"];
  const unseen = unseenTiles(view);
  const unseenCounts = countsOf(unseen);
  const doras = doraKinds(view.doraIndicators);
  const { me, dealer, roundWind } = view;
  const startTurn = view.players[me].river.length + 1;
  const draws = Math.floor(view.wallCount / 4);
  const seat = (me - dealer + 4) % 4;
  const plans = new Map<string, number>();
  const tails = new Map<string, Tail>();
  const context: WinContext = {
    method: "ron", seatWind: seat as WinContext["seatWind"], roundWind, riichi: "riichi", ippatsu: false, rinshan: false,
    chankan: false, lastTile: false, firstTurn: false, doraIndicators: view.doraIndicators, uraIndicators: [],
  };

  /** 14枚から切る種類。シャンテン最小 → 受け入れ(価値優先なら、ドラ・役牌・タンヤオも合わせて)最多 */
  function choose(counts: Uint8Array, pilot: Pilot): number {
    const key = pilot + counts.join("");
    const known = plans.get(key);
    if (known !== undefined) return known;
    let best = { kind: -1, shanten: 99, score: -1 };
    for (let kind = 0; kind < 34; kind++) {
      if (counts[kind] === 0) continue;
      counts[kind]!--;
      const shanten = shantenOf(counts);
      if (shanten <= best.shanten) {
        let score = improvingKinds(counts, shanten).reduce((sum, each) => sum + unseenCounts[each]!, 0);
        if (pilot === "value") score *= promise(counts);
        if (shanten < best.shanten || score > best.score) best = { kind, shanten, score };
      }
      counts[kind]!++;
    }
    plans.set(key, best.kind);
    return best.kind;
  }

  function promise(counts: Uint8Array): number {
    let factor = 1;
    for (const dora of doras) factor *= 1.6 ** counts[dora]!;
    let yaochu = 0;
    for (let kind = 0; kind < 34; kind++) if (kind >= 27 || kind % 9 === 0 || kind % 9 === 8) yaochu += counts[kind]!;
    if (yaochu === 0) factor *= 1.35;
    for (const kind of [31, 32, 33, 27 + seat, 27 + roundWind]) if (counts[kind]! >= 3) factor *= 1.6;
    return factor;
  }

  /** この手がこの牌でアガるときの平均の点数。裏ドラは、ありうる表示牌のすべてで平均する。役がなければ0 */
  function winPoints(sorted: TileFace[], tile: TileFace, method: "ron" | "tsumo", ippatsu: boolean): number {
    const result = core.evaluateWin({ concealed: sorted, melds: [] }, tile, { ...context, method, ippatsu });
    if (!result.ok) return 0;
    if (result.yakuman > 0) return pointsOf(13, 0, seat === 0, method) * result.yakuman;
    const counts = countsOf([...sorted, tile]);
    let total = 0;
    for (let kind = 0; kind < 34; kind++) {
      if (unseenCounts[kind] === 0) continue;
      total += unseenCounts[kind]! * pointsOf(result.han + counts[doraKinds([faceOf(kind)])[0]!]!, result.fu, seat === 0, method);
    }
    return total / unseen.length;
  }

  type Tail = { kinds: number[]; ron: number; tsumo: number; ippatsuRon: number; ippatsuTsumo: number };
  /** テンパイした手の待ちと、待ち牌1枚あたりの平均の点数 */
  function tailOf(tiles: TileFace[], counts: Uint8Array): Tail {
    const sorted = [...tiles].sort();
    const key = sorted.join("");
    const known = tails.get(key);
    if (known) return known;
    const kinds = improvingKinds(counts, 0);
    const left = kinds.reduce((sum, kind) => sum + unseenCounts[kind]!, 0);
    const average = (method: "ron" | "tsumo", ippatsu: boolean) => left === 0 ? 0
      : kinds.reduce((sum, kind) => sum + (unseenCounts[kind]! > 0 ? unseenCounts[kind]! * winPoints(sorted, faceOf(kind), method, ippatsu) : 0), 0) / left;
    const tail = {
      kinds, ron: average("ron", false), tsumo: average("tsumo", false),
      ippatsuRon: average("ron", true), ippatsuTsumo: average("tsumo", true),
    };
    tails.set(key, tail);
    return tail;
  }

  const othersEnd = (turn: number) => OTHERS_END_BY_TURN[Math.min(startTurn + turn - 1, OTHERS_END_BY_TURN.length - 1)]!;

  /**
   * テンパイするまでだけ牌を実際に引き、そのあとのアガリは確率で足す。
   * まれなアガリを実際に引いて数えると、標本が数十倍必要になる。
   */
  function play(discard: TileFace, order: TileFace[], pilot: Pilot): { gain: number; win: number } {
    const tiles = [...held];
    tiles.splice(tiles.indexOf(discard), 1);
    const river = new Set<number>([kindOf(discard), ...view.players[me].river.map(({ tile }) => kindOf(tile))]);
    const counts = countsOf(tiles);
    const drawnKinds: number[] = [];
    let alive = 1;
    for (let turn = 0; turn <= draws; turn++) {
      if (turn > 0) {
        alive *= 1 - othersEnd(turn);
        const drawn = order[turn - 1]!;
        drawnKinds.push(kindOf(drawn));
        tiles.push(drawn);
        counts[kindOf(drawn)]!++;
        const kind = choose(counts, pilot);
        counts[kind]!--;
        const plain = tiles.findIndex((tile) => kindOf(tile) === kind && !isRed(tile));
        tiles.splice(plain >= 0 ? plain : tiles.findIndex((tile) => kindOf(tile) === kind), 1);
        river.add(kind);
      }
      if (shantenOf(counts) > 0) continue;
      const tail = tailOf(tiles, counts);
      const left = tail.kinds.reduce((sum, kind) => sum + unseenCounts[kind]! - drawnKinds.filter((drawn) => drawn === kind).length, 0);
      if (left > 0) return finishRiichi(tail, left / (unseen.length - drawnKinds.length), tail.kinds.some((kind) => river.has(kind)), turn, alive);
    }
    return { gain: 0, win: 0 };
  }

  function finishRiichi(tail: Tail, hit: number, isFuriten: boolean, declared: number, reached: number) {
    let alive = reached;
    let gain = 0;
    let win = 0;
    for (let turn = declared + 1; turn <= draws; turn++) {
      const isIppatsu = turn === declared + 1;
      const ron = isFuriten ? 0 : 1 - (1 - hit * RON_RATE) ** 3;
      gain += alive * ron * (isIppatsu ? tail.ippatsuRon : tail.ron);
      win += alive * ron;
      alive *= (1 - ron) * (1 - othersEnd(turn));
      gain += alive * hit * (isIppatsu ? tail.ippatsuTsumo : tail.tsumo);
      win += alive * hit;
      alive *= 1 - hit;
    }
    return { gain: gain - (reached - win) * 1000, win };
  }

  const random = randomFrom(seed);
  const totals = discards.map(() => pilots.map(() => ({ halves: [0, 0] as [number, number], win: 0 })));
  for (let sample = 0; sample < samples; sample++) {
    const order = shuffle([...unseen], random);
    discards.forEach((discard, i) => pilots.forEach((pilot, j) => {
      const { gain, win } = play(discard, order, pilot);
      const total = totals[i]![j]!;
      total.halves[sample % 2]! += gain;
      total.win += win;
    }));
  }
  return discards.map((tile, i) => {
    // 同じ打牌のあと、うまく打つほうの結果をその打牌の価値と見る。
    const better = totals[i]!.reduce((a, b) => (b.halves[0] + b.halves[1] > a.halves[0] + a.halves[1] ? b : a));
    const halves: [number, number] = [better.halves[0] / (samples / 2), better.halves[1] / (samples / 2)];
    const winRate = better.win / samples;
    // アガれなかったリーチ棒まで入れた平均なので、実際のアガリの点数より少し低い。
    return { tile, halves, winRate, averageWin: winRate > 0 ? (halves[0] + halves[1]) / 2 / winRate : 0 };
  });
}

function pointsOf(han: number, fu: number, isDealer: boolean, method: "ron" | "tsumo"): number {
  const up = (value: number) => Math.ceil(value / 100) * 100;
  const base = han >= 13 ? 8000 : han >= 11 ? 6000 : han >= 8 ? 4000 : han >= 6 ? 3000 : Math.min(2000, han >= 5 ? 2000 : fu * 2 ** (han + 2));
  if (method === "ron") return up(base * (isDealer ? 6 : 4));
  return isDealer ? up(base * 2) * 3 : up(base * 2) + up(base) * 2;
}

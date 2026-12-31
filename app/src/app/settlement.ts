import type { FuId, Limit, PlayerIndex, TileFace, TileKind, WinRecord, WinValue, YakuId } from "@contract";
import { countKinds, doraKindOf, isDragon, isMenzen, isRed, isYaochu, kindOf } from "../advisor/tiles";

/** 本場と供託を含まない、手の点数 */
export function handPoints(points: WinValue["points"]): number {
  if ("ron" in points) return points.ron;
  return points.fromDealer === null ? points.fromNonDealer * 3 : points.fromDealer + points.fromNonDealer * 2;
}

export type Income = { hand: number; honba: number; deposits: number; total: number };

/** 供託だけは他家が払わない点なので、支払いの合計に残る */
export function incomeOf({ winner, value, payments }: WinRecord): Income {
  const hand = handPoints(value.points);
  const total = payments[winner];
  const deposits = payments.reduce((sum, payment) => sum + payment, 0);
  return { hand, honba: total - deposits - hand, deposits, total };
}

/** アガった手の中の、ドラになった牌。同じ表示牌が2枚あれば翻は牌の数の倍になるが、牌は持っている枚数だけ返す */
export function doraTilesOf({ hand, tile, uraIndicators }: WinRecord, indicators: TileFace[]): Record<keyof WinValue["dora"], TileFace[]> {
  const tiles = [...hand.concealed, tile, ...hand.melds.flatMap((meld) => meld.tiles)].sort((a, b) => kindOf(a) - kindOf(b));
  const matching = (faces: TileFace[]) => {
    const kinds = faces.map(doraKindOf);
    return tiles.filter((face) => kinds.includes(kindOf(face)));
  };
  return { dora: matching(indicators), red: tiles.filter(isRed), ura: matching(uraIndicators) };
}

/** 鳴くと1翻下がる役の、門前での翻数 */
export const CLOSED_HAN: Partial<Record<YakuId, number>> = {
  chanta: 2, ittsuu: 2, sanshokuDoujun: 2, junchan: 3, honitsu: 3, chinitsu: 6,
};

/** 席の情報はWinRecordに入っていない */
export type Seating = { dealer: PlayerIndex; roundWind: 0 | 1 };

type SetType = "run" | "triplet" | "quad";
type TileSet = { type: SetType; kind: TileKind; tiles: TileFace[]; isClosed: boolean };
export type Wait = "ryanmen" | "kanchan" | "penchan" | "tanki" | "shanpon";
type Reading = { pair: TileFace[]; sets: TileSet[]; finish: TileSet | null; wait: Wait };

export type FuLine =
  | { type: "base" | "menzenRon" | "tsumo" | "openPinfuRon" | "pinfuTsumo" | "chiitoi"; fu: number }
  | { type: "set"; tiles: TileFace[]; isQuad: boolean; isYaochu: boolean; isClosed: boolean; isRonFinish: boolean; fu: number }
  | { type: "pair"; tiles: TileFace[]; roles: ("dragon" | "round" | "seat")[]; fu: number }
  | { type: "wait"; wait: Wait; tiles: TileFace[]; fu: number }
  | { type: "runs"; runs: TileFace[][]; fu: number };

function waitOf(set: TileSet, winKind: TileKind): Wait {
  if (set.type !== "run") return "shanpon";
  const position = winKind - set.kind;
  if (position === 1) return "kanchan";
  const isEdge = position === 2 ? set.kind % 9 === 0 : set.kind % 9 === 6;
  return isEdge ? "penchan" : "ryanmen";
}

function splitSets(counts: number[]): { type: SetType; kinds: TileKind[] }[][] {
  const kind = counts.findIndex((count) => count > 0);
  if (kind < 0) return [[]];
  const candidates = [
    { type: "triplet" as const, kinds: [kind, kind, kind] },
    ...(kind < 27 && kind % 9 < 7 ? [{ type: "run" as const, kinds: [kind, kind + 1, kind + 2] }] : []),
  ];
  return candidates.flatMap((set) => {
    const rest = [...counts];
    for (const used of set.kinds) rest[used]!--;
    return set.kinds.some((used) => rest[used]! < 0) ? [] : splitSets(rest).map((sets) => [set, ...sets]);
  });
}

/** 手牌の分け方と、アガリ牌の入る場所の全通り */
function readingsOf({ hand, tile, from }: WinRecord): Reading[] {
  const winKind = kindOf(tile);
  const counts = countKinds([...hand.concealed, tile]);
  const melds = hand.melds.map(({ type, tiles }): TileSet => ({
    type: type === "chi" ? "run" : type === "pon" ? "triplet" : "quad",
    kind: Math.min(...tiles.map(kindOf)),
    tiles,
    isClosed: type === "ankan",
  }));
  return counts.flatMap((count, pairKind) => {
    if (count < 2) return [];
    const rest = counts.with(pairKind, count - 2);
    return splitSets(rest).flatMap((split) => {
      const finishes = split.flatMap(({ kinds }, i) => (kinds.includes(winKind) ? [i] : []));
      return [...(pairKind === winKind ? [-1] : []), ...finishes].map((finish): Reading => {
        const pool = [...hand.concealed];
        const take = (kind: TileKind) => pool.splice(pool.findIndex((face) => kindOf(face) === kind), 1)[0]!;
        // アガリ牌は最後の1枚として、入る組の決まった場所に置く
        const place = (kinds: TileKind[], isFinish: boolean) => {
          const winAt = isFinish ? kinds.lastIndexOf(winKind) : -1;
          return kinds.map((kind, i) => (i === winAt ? tile : take(kind)));
        };
        const sets = split.map(({ type, kinds }, i): TileSet => ({
          type,
          kind: kinds[0]!,
          tiles: place(kinds, i === finish),
          isClosed: type === "run" || i !== finish || from === null,
        }));
        const finished = sets[finish] ?? null;
        return {
          pair: place([pairKind, pairKind], finish < 0),
          sets: [...sets, ...melds],
          finish: finished,
          wait: finished ? waitOf(finished, winKind) : "tanki",
        };
      });
    });
  });
}

function rolesOf(kind: TileKind, winner: PlayerIndex, { dealer, roundWind }: Seating) {
  return [
    ...(isDragon(kind) ? ["dragon" as const] : []),
    ...(kind === 27 + roundWind ? ["round" as const] : []),
    ...(kind === 27 + ((winner - dealer + 4) % 4) ? ["seat" as const] : []),
  ];
}

function linesOf({ pair, sets, finish, wait }: Reading, win: WinRecord, seating: Seating): FuLine[] {
  const roles = rolesOf(kindOf(pair[0]!), win.winner, seating);
  const runs = sets.filter(({ type }) => type === "run");
  const setLines = sets.filter(({ type }) => type !== "run").map((set): FuLine => {
    const isQuad = set.type === "quad";
    const isOutside = isYaochu(set.kind);
    return {
      type: "set",
      tiles: set.tiles,
      isQuad,
      isYaochu: isOutside,
      isClosed: set.isClosed,
      isRonFinish: set === finish && win.from !== null,
      fu: 2 * (isQuad ? 4 : 1) * (isOutside ? 2 : 1) * (set.isClosed ? 2 : 1),
    };
  });
  const waitFu = wait === "ryanmen" || wait === "shanpon" ? 0 : 2;
  const isPinfuShape = runs.length === 4 && roles.length === 0 && waitFu === 0;
  const isClosed = isMenzen(win.hand);
  const method: FuLine[] =
    win.from === null
      ? [isPinfuShape && isClosed ? { type: "pinfuTsumo", fu: 0 } : { type: "tsumo", fu: 2 }]
      : isClosed ? [{ type: "menzenRon", fu: 10 }] : isPinfuShape ? [{ type: "openPinfuRon", fu: 10 }] : [];
  const winKind = kindOf(win.tile);
  const waiting = finish ? finish.tiles.toSpliced(finish.tiles.findLastIndex((face) => kindOf(face) === winKind), 1) : pair.slice(0, 1);
  const lines: FuLine[] = [
    { type: "base", fu: 20 },
    ...method,
    ...setLines,
    { type: "pair", tiles: pair, roles, fu: roles.length * 2 },
    { type: "wait", wait, tiles: waiting, fu: waitFu },
    ...(runs.length > 0 ? [{ type: "runs" as const, runs: runs.map(({ tiles }) => tiles), fu: 0 }] : []),
  ];
  return [...lines.filter(({ fu }) => fu > 0), ...lines.filter(({ fu }) => fu === 0)];
}

/** 結果のfuItemsと突き合わせるための形。0符の行は結果に出てこない */
export function fuItemOf(line: FuLine): { id: FuId; fu: number; kind: TileKind | null } | null {
  if (line.fu === 0 || line.type === "runs" || line.type === "pinfuTsumo") return null;
  if (line.type === "set") {
    const id = line.isQuad ? (line.isClosed ? "ankan" : "minkan") : line.isClosed ? "anko" : "minko";
    return { id, fu: line.fu, kind: kindOf(line.tiles[0]!) };
  }
  return { id: line.type, fu: line.fu, kind: line.type === "pair" ? kindOf(line.tiles[0]!) : null };
}

const itemsKey = (items: WinValue["fuItems"]) => items.map(({ id, fu, kind }) => `${id}:${fu}:${kind}`).sort().join();

/** 22334455のように、符が同じまま二通りに読める手を役で見分ける */
function hasRunsOf(yaku: WinValue["yaku"], sets: TileSet[]): boolean {
  const starts = sets.filter(({ type }) => type === "run").map(({ kind }) => kind);
  const has = (id: YakuId) => yaku.some((item) => item.id === id);
  return (
    (!has("sanshokuDoujun") || starts.some((kind) => kind < 9 && starts.includes(kind + 9) && starts.includes(kind + 18))) &&
    (!has("ittsuu") || starts.some((kind) => kind % 9 === 0 && starts.includes(kind + 3) && starts.includes(kind + 6)))
  );
}

export type FuSteps = { lines: FuLine[]; sum: number; fu: number };

/** 役満では符を数えないのでnull */
export function fuStepsOf(win: WinRecord, seating: Seating): FuSteps | null {
  const { value } = win;
  if (value.yakuman > 0) return null;
  if (value.yaku.some(({ id }) => id === "chiitoitsu")) return { lines: [{ type: "chiitoi", fu: 25 }], sum: 25, fu: 25 };
  const expected = itemsKey(value.fuItems);
  for (const reading of readingsOf(win)) {
    if (!hasRunsOf(value.yaku, reading.sets)) continue;
    const lines = linesOf(reading, win, seating);
    if (itemsKey(lines.flatMap((line) => fuItemOf(line) ?? [])) !== expected) continue;
    const sum = lines.reduce((total, { fu }) => total + fu, 0);
    return { lines, sum, fu: Math.ceil(sum / 10) * 10 };
  }
  throw new Error(`符の内訳を手牌から組み立てられない: ${expected}`);
}

export const LIMITS: { id: Limit; minHan: number; maxHan: number | null; base: number }[] = [
  { id: "mangan", minHan: 5, maxHan: 5, base: 2000 },
  { id: "haneman", minHan: 6, maxHan: 7, base: 3000 },
  { id: "baiman", minHan: 8, maxHan: 10, base: 4000 },
  { id: "sanbaiman", minHan: 11, maxHan: 12, base: 6000 },
  { id: "yakuman", minHan: 13, maxHan: null, base: 8000 },
];
export const MANGAN_BASE = LIMITS[0]!.base;

/** ツモでは一人分、ロンでは放銃者の払う点 */
export type Share = { payer: "discarder" | "dealer" | "nonDealer"; count: number; times: number; raw: number; points: number };
export type PointSteps = {
  /** 符と翻から出した値。満貫で止まる前のもので、5翻以上と役満では計算しない */
  product: number | null;
  base: number;
  limit: Limit | null;
  shares: Share[];
  total: number;
};

export function pointStepsOf({ value, winner, from }: WinRecord, { dealer }: Seating): PointSteps {
  const { han, fu, yakuman } = value;
  const tier = yakuman > 0 ? LIMITS.at(-1)! : LIMITS.findLast(({ minHan }) => han >= minHan);
  const product = tier ? null : fu * 2 ** (han + 2);
  const limit = tier?.id ?? (product! >= MANGAN_BASE ? "mangan" : null);
  const base = tier ? tier.base * Math.max(yakuman, 1) : Math.min(product!, MANGAN_BASE);
  const share = (payer: Share["payer"], count: number, times: number): Share => {
    const raw = base * times;
    return { payer, count, times, raw, points: Math.ceil(raw / 100) * 100 };
  };
  const isDealer = winner === dealer;
  const shares =
    from !== null ? [share("discarder", 1, isDealer ? 6 : 4)]
    : isDealer ? [share("nonDealer", 3, 2)]
    : [share("nonDealer", 2, 1), share("dealer", 1, 2)];
  return { product, base, limit, shares, total: shares.reduce((sum, { count, points }) => sum + count * points, 0) };
}

export type Payer = { player: PlayerIndex; hand: number; honba: number };

/** 誰がいくら払うか。パオは大三元か大四喜の1倍分だけを負う */
export function payersOf(win: WinRecord, { dealer }: Seating): Payer[] {
  const { winner, from, pao, value } = win;
  const { hand, honba } = incomeOf(win);
  const liable = pao === null ? 0 : hand / value.yakuman;
  const honbaPayer = pao ?? from;
  return ([0, 1, 2, 3] as const).filter((player) => player !== winner).map((player) => {
    let points = 0;
    if ("ron" in value.points) points = player === from ? value.points.ron - liable / 2 : 0;
    else {
      const full = player === dealer ? value.points.fromDealer! : value.points.fromNonDealer;
      points = pao === null ? full : full - full / value.yakuman;
    }
    if (player === pao) points += from === null ? liable : liable / 2;
    return { player, hand: points, honba: honbaPayer === null ? honba / 3 : player === honbaPayer ? honba : 0 };
  }).filter((payer) => payer.hand + payer.honba > 0);
}

/** アガリの受け取りが、この局の増減になるまで。othersはダブロンのもう一人への支払い */
export function changeOf(win: WinRecord, wins: WinRecord[], hasStick: boolean) {
  const { total } = incomeOf(win);
  const others = wins.reduce((sum, other) => sum + (other === win ? 0 : other.payments[win.winner]), 0);
  const stick = hasStick ? 1000 : 0;
  return { total, others, stick, delta: total + others - stick };
}

const NOTEN_TOTAL = 3000;

/** 全員が同じなら動かないのでnull */
export function notenSharesOf(tenpai: boolean[]): { tenpaiCount: number; income: number; notenCount: number; payment: number } | null {
  const tenpaiCount = tenpai.filter(Boolean).length;
  const notenCount = 4 - tenpaiCount;
  if (tenpaiCount === 0 || notenCount === 0) return null;
  return { tenpaiCount, income: NOTEN_TOTAL / tenpaiCount, notenCount, payment: NOTEN_TOTAL / notenCount };
}

/** 流し満貫は満貫のツモと同じ */
export function nagashiChanges(nagashi: PlayerIndex[], dealer: PlayerIndex): number[] {
  const changes = [0, 0, 0, 0];
  for (const winner of nagashi) {
    for (const player of [0, 1, 2, 3]) {
      if (player === winner) continue;
      const points = MANGAN_BASE * (winner === dealer || player === dealer ? 2 : 1);
      changes[player]! -= points;
      changes[winner]! += points;
    }
  }
  return changes;
}

import type {
  FuId, FuItem, Hand, NoWin, TileFace, TileKind, WaitValue, WinContext, WinValue, YakuId,
} from "../contract/types.ts";
import { YAKUMAN_BASE, baseOf, pointsOf, totalPoints } from "./points.ts";
import { type Group, readings } from "./reading.ts";
import { waits } from "./shape.ts";
import { assertHandSize, countKinds, doraKindOf, faceOf, isMenzen, isRed, isYaochu, kindOf } from "./tiles.ts";
import { type WinShape, isPinfu, pairFu, yakuOf, yakumanOf } from "./yaku.ts";

const YAKU_ORDER: readonly YakuId[] = [
  "riichi", "doubleRiichi", "ippatsu", "menzenTsumo", "pinfu", "tanyao", "iipeikou",
  "yakuhaiSeat", "yakuhaiRound", "yakuhaiHaku", "yakuhaiHatsu", "yakuhaiChun",
  "rinshan", "chankan", "haitei", "houtei",
  "chanta", "ittsuu", "sanshokuDoujun", "sanshokuDoukou", "sankantsu", "toitoi",
  "sanankou", "shousangen", "honroutou", "chiitoitsu",
  "junchan", "honitsu", "ryanpeikou", "chinitsu",
  "tenhou", "chiihou", "daisangen", "suuankou", "suuankouTanki", "tsuuiisou",
  "ryuuiisou", "chinroutou", "kokushi", "kokushi13", "daisuushi", "shousuushi",
  "suukantsu", "chuuren", "chuuren9",
];
const FU_ORDER: readonly FuId[] = [
  "base", "menzenRon", "tsumo", "openPinfuRon", "chiitoi", "pair", "wait", "minko", "anko", "minkan", "ankan",
];

function groupFu({ type, kind, isConcealed }: Group): FuItem | null {
  if (type === "run") return null;
  const id = type === "triplet" ? (isConcealed ? "anko" : "minko") : isConcealed ? "ankan" : "minkan";
  const fu = { minko: 2, anko: 4, minkan: 8, ankan: 16 }[id];
  return { id, fu: isYaochu(kind) ? fu * 2 : fu, kind };
}

function fuItemsOf(shape: WinShape, ctx: WinContext): FuItem[] {
  const { reading } = shape;
  if (reading.form !== "standard") return [{ id: "chiitoi", fu: 25, kind: null }];

  const items: FuItem[] = [{ id: "base", fu: 20, kind: null }];
  const isTsumo = ctx.method === "tsumo";
  if (isTsumo && isPinfu(shape, ctx)) return items;
  if (isTsumo) items.push({ id: "tsumo", fu: 2, kind: null });
  if (!isTsumo && shape.isMenzen) items.push({ id: "menzenRon", fu: 10, kind: null });
  const pair = pairFu(reading.pair, ctx);
  if (pair > 0) items.push({ id: "pair", fu: pair, kind: reading.pair });
  if (reading.wait !== "ryanmen" && reading.wait !== "shanpon") items.push({ id: "wait", fu: 2, kind: null });
  for (const group of reading.groups) {
    const item = groupFu(group);
    if (item) items.push(item);
  }
  if (items.length === 1) items.push({ id: "openPinfuRon", fu: 10, kind: null });
  return items.sort((a, b) => FU_ORDER.indexOf(a.id) - FU_ORDER.indexOf(b.id) || (a.kind ?? 0) - (b.kind ?? 0));
}

function countDora(tiles: TileFace[], ctx: WinContext): WinValue["dora"] {
  const counts = countKinds(tiles);
  const countIndicated = (indicators: TileFace[]) =>
    indicators.reduce((sum, indicator) => sum + counts[doraKindOf(indicator)]!, 0);
  return {
    dora: countIndicated(ctx.doraIndicators),
    red: tiles.filter(isRed).length,
    ura: ctx.riichi === "none" ? 0 : countIndicated(ctx.uraIndicators),
  };
}

function valueOf(shape: WinShape, dora: WinValue["dora"], ctx: WinContext): WinValue | null {
  const isDealer = ctx.seatWind === 0;
  const byYakuOrder = (a: { id: YakuId }, b: { id: YakuId }) => YAKU_ORDER.indexOf(a.id) - YAKU_ORDER.indexOf(b.id);

  const yakuman = yakumanOf(shape, ctx);
  if (yakuman.length > 0) {
    return {
      ok: true,
      yaku: yakuman.sort(byYakuOrder),
      dora: { dora: 0, red: 0, ura: 0 },
      han: 0,
      yakuman: yakuman.length,
      fu: 0,
      fuItems: [],
      limit: "yakuman",
      points: pointsOf(YAKUMAN_BASE * yakuman.length, isDealer, ctx.method),
    };
  }

  const yaku = yakuOf(shape, ctx);
  if (yaku.length === 0) return null;
  const han = yaku.reduce((sum, { han }) => sum + han, 0) + dora.dora + dora.red + dora.ura;
  const fuItems = fuItemsOf(shape, ctx);
  const rawFu = fuItems.reduce((sum, { fu }) => sum + fu, 0);
  const fu = shape.reading.form === "chiitoi" ? rawFu : Math.ceil(rawFu / 10) * 10;
  const { base, limit } = baseOf(han, fu);
  const points = pointsOf(base, isDealer, ctx.method);
  return { ok: true, yaku: yaku.sort(byYakuOrder), dora, han, yakuman: 0, fu, fuItems, limit, points };
}

/** 역만은 han이 0이라, 점수가 같은 카조에 역만에 밀리지 않도록 판보다 먼저 비교한다. */
function isBetter(a: WinValue, b: WinValue): boolean {
  const difference =
    totalPoints(a.points) - totalPoints(b.points) || a.yakuman - b.yakuman || a.han - b.han || a.fu - b.fu;
  return difference > 0;
}

export function evaluateWin(hand: Hand, tile: TileFace, ctx: WinContext): WinValue | NoWin {
  assertHandSize(hand, 13);
  const candidates = readings(hand, tile, ctx.method);
  if (candidates.length === 0) return { ok: false, reason: "notComplete" };

  const concealed = [...hand.concealed, tile];
  const tiles = [...concealed, ...hand.melds.flatMap((meld) => meld.tiles)];
  const base = {
    isMenzen: isMenzen(hand),
    hasMelds: hand.melds.length > 0,
    kinds: tiles.map(kindOf),
    concealedCounts: countKinds(concealed),
    winKind: kindOf(tile),
  };
  const dora = countDora(tiles, ctx);
  let best: WinValue | null = null;
  for (const reading of candidates) {
    const value = valueOf({ ...base, reading }, dora, ctx);
    if (value && (best === null || isBetter(value, best))) best = value;
  }
  return best ?? { ok: false, reason: "noYaku" };
}

function facesOf(kind: TileKind): { tile: TileFace; copies: number }[] {
  const tile = faceOf(kind);
  if (kind >= 27 || kind % 9 !== 4) return [{ tile, copies: 4 }];
  return [{ tile: `0${tile[1]}`, copies: 1 }, { tile, copies: 3 }];
}

export function waitValues(hand: Hand, visibleFaces: TileFace[], ctx: WinContext): WaitValue[] {
  const seen = [...hand.concealed, ...hand.melds.flatMap((meld) => meld.tiles), ...visibleFaces];
  return waits(hand)
    .flatMap(facesOf)
    .map(({ tile, copies }) => ({ tile, count: copies - seen.filter((face) => face === tile).length }))
    .filter(({ count }) => count > 0)
    .map(({ tile, count }) => ({
      tile,
      count,
      ron: evaluateWin(hand, tile, { ...ctx, method: "ron" }),
      tsumo: evaluateWin(hand, tile, { ...ctx, method: "tsumo" }),
    }));
}

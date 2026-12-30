import type {
  Hand,
  WinContext,
  WinValue,
  NoWin,
  FuId,
  YakuId,
  WaitValue,
  Limit,
} from "../contract/types";
import { all, counts, faces, kind, outside, shapes, waits, WALL, type Shape } from "./hand";
function doraKind(t: string) {
  const k = kind(t);
  return k === 30 ? 27 : k === 33 ? 31 : k < 27 && k % 9 === 8 ? k - 8 : k + 1;
}
function price(han: number, fu: number, yakuman: number, ctx: WinContext) {
  let base = fu * 2 ** (han + 2),
    limit: Limit | null = null;
  if (yakuman || han >= 13) {
    base = 8000 * (yakuman || 1);
    limit = "yakuman";
  } else if (han >= 11) {
    base = 6000;
    limit = "sanbaiman";
  } else if (han >= 8) {
    base = 4000;
    limit = "baiman";
  } else if (han >= 6) {
    base = 3000;
    limit = "haneman";
  } else if (han >= 5 || base >= 2000) {
    base = 2000;
    limit = "mangan";
  }
  const pay = (n: number) => Math.ceil((base * n) / 100) * 100;
  const dealer = ctx.seatWind === 0;
  const points: WinValue["points"] =
    ctx.method === "ron"
      ? { ron: pay(dealer ? 6 : 4) }
      : { fromDealer: dealer ? null : pay(2), fromNonDealer: pay(dealer ? 2 : 1) };
  return { limit, points };
}
export function total(v: WinValue) {
  const p = v.points;
  return "ron" in p ? p.ron : (p.fromDealer ?? p.fromNonDealer) + 2 * p.fromNonDealer;
}
type Finish = "pair" | "set" | "special" | number;
function score(h: Hand, tile: string, x: WinContext, s: Shape, finish: Finish): WinValue | null {
  const ts = all(h).concat(tile),
    ks = ts.map(kind),
    win = kind(tile);
  const closed = h.melds.every((m) => m.type === "ankan"),
    tsumo = x.method === "tsumo";
  const runs = [...s.runs],
    sets = [...s.sets];
  let concealed = s.sets.length - Number(!tsumo && finish === "set"),
    kans = 0;
  const fuItems: WinValue["fuItems"] = [];
  function addFu(id: FuId, fu: number, kind: number | null = null) {
    if (fu) fuItems.push({ id, fu, kind });
  }
  addFu("base", 20);
  for (const k of s.sets) {
    const open = !tsumo && finish === "set" && k === win;
    addFu(open ? "minko" : "anko", (open ? 2 : 4) * (outside(k) ? 2 : 1), k);
  }
  for (const m of h.melds) {
    const k = Math.min(...m.tiles.map(kind));
    if (m.type === "chi") {
      runs.push(k);
      continue;
    }
    sets.push(k);
    if (m.type === "ankan") concealed++;
    if (m.tiles.length === 4) kans++;
    addFu(
      m.type === "ankan" ? "ankan" : m.type === "pon" ? "minko" : "minkan",
      (m.type === "ankan" ? 16 : m.type === "pon" ? 2 : 8) * (outside(k) ? 2 : 1),
      k,
    );
  }
  const yaku: WinValue["yaku"] = [];
  function add(id: YakuId, han = 0) {
    yaku.push({ id, han });
  }
  const dragons = sets.filter((k) => k >= 31).length,
    winds = sets.filter((k) => k >= 27 && k < 31).length;
  const suits = new Set(ks.filter((k) => k < 27).map((k) => Math.floor(k / 9)));
  const honors = ks.some((k) => k >= 27);
  if (tsumo && x.firstTurn) add(x.seatWind ? "chiihou" : "tenhou");
  if (s.special === "orphans")
    add(ks.filter((k) => k === win).length === 2 ? "kokushi13" : "kokushi");
  if (concealed === 4) add(finish === "pair" ? "suuankouTanki" : "suuankou");
  if (dragons === 3) add("daisangen");
  if (winds === 4) add("daisuushi");
  if (winds === 3 && s.pair >= 27 && s.pair < 31) add("shousuushi");
  if (!suits.size) add("tsuuiisou");
  if (ks.every((k) => [19, 20, 21, 23, 25, 32].includes(k))) add("ryuuiisou");
  if (!honors && ks.every(outside)) add("chinroutou");
  if (kans === 4) add("suukantsu");
  if (!h.melds.length && !honors && suits.size === 1) {
    const ranks = counts(ts).slice(win - (win % 9), win - (win % 9) + 9);
    const extras = ranks.map((n, i) => n - (i === 0 || i === 8 ? 3 : 1));
    if (extras.every((n) => n >= 0)) add(extras[win % 9] ? "chuuren9" : "chuuren");
  }
  const count = (indicators: string[]) =>
    indicators.reduce((n, t) => n + ks.filter((k) => k === doraKind(t)).length, 0);
  const dora = {
    dora: count(x.doraIndicators),
    red: ts.filter((t) => t[0] === "0").length,
    ura: x.riichi === "none" ? 0 : count(x.uraIndicators),
  };
  const yakuman = yaku.length;
  if (yakuman)
    return {
      ok: true,
      yaku,
      dora,
      yakuman,
      han: 0,
      fu: 0,
      fuItems: [],
      ...price(0, 0, yakuman, x),
    };
  if (x.riichi !== "none") {
    if (x.riichi === "double") add("doubleRiichi", 2);
    else add("riichi", 1);
    if (x.ippatsu && !x.rinshan) add("ippatsu", 1);
  }
  if (tsumo && closed) add("menzenTsumo", 1);
  if (tsumo && x.rinshan) add("rinshan", 1);
  else if (!tsumo && x.chankan) add("chankan", 1);
  else if (x.lastTile) add(tsumo ? "haitei" : "houtei", 1);
  if (ks.every((k) => !outside(k))) add("tanyao", 1);
  if (ks.every(outside)) add("honroutou", 2);
  if (suits.size === 1) add(honors ? "honitsu" : "chinitsu", (honors ? 2 : 5) + Number(closed));
  let fu = 25;
  if (s.special === "pairs") {
    add("chiitoitsu", 2);
    fuItems.length = 0;
    addFu("chiitoi", 25);
  } else {
    const seat = 27 + x.seatWind,
      round = 27 + x.roundWind;
    const pairFu = 2 * (Number(s.pair >= 31) + Number(s.pair === seat) + Number(s.pair === round));
    addFu("pair", pairFu, s.pair);
    const narrow =
      finish === "pair" ||
      (typeof finish === "number" &&
        (win === finish + 1 ||
          (finish % 9 === 0 && win === finish + 2) ||
          (finish % 9 === 6 && win === finish)));
    if (narrow) addFu("wait", 2);
    const pinfu = !pairFu && !narrow && runs.length === 4;
    if (closed && pinfu) add("pinfu", 1);
    if (tsumo) {
      if (!closed || !pinfu) addFu("tsumo", 2);
    } else if (closed) addFu("menzenRon", 10);
    else if (pinfu) addFu("openPinfuRon", 10);
    fu = 10 * Math.ceil(fuItems.reduce((n, f) => n + f.fu, 0) / 10);
    if (sets.includes(seat)) add("yakuhaiSeat", 1);
    if (sets.includes(round)) add("yakuhaiRound", 1);
    if (sets.includes(31)) add("yakuhaiHaku", 1);
    if (sets.includes(32)) add("yakuhaiHatsu", 1);
    if (sets.includes(33)) add("yakuhaiChun", 1);
    if (dragons === 2 && s.pair >= 31) add("shousangen", 2);
    if (concealed === 3) add("sanankou", 2);
    if (kans === 3) add("sankantsu", 2);
    if (!runs.length) add("toitoi", 2);
    if (closed) {
      let pairs = 0;
      for (const r of new Set(runs)) pairs += Math.floor(runs.filter((k) => k === r).length / 2);
      if (pairs === 2) add("ryanpeikou", 3);
      else if (pairs) add("iipeikou", 1);
    }
    const mixed = (a: number[]) => a.some((k) => k < 9 && a.includes(k + 9) && a.includes(k + 18));
    if (mixed(sets)) add("sanshokuDoukou", 2);
    if (mixed(runs)) add("sanshokuDoujun", closed ? 2 : 1);
    if (runs.some((k) => k % 9 === 0 && runs.includes(k + 3) && runs.includes(k + 6)))
      add("ittsuu", closed ? 2 : 1);
    if (
      runs.length &&
      runs.every((k) => k % 9 === 0 || k % 9 === 6) &&
      sets.every(outside) &&
      outside(s.pair)
    )
      add(honors ? "chanta" : "junchan", (honors ? 1 : 2) + Number(closed));
  }
  if (!yaku.length) return null;
  const han = yaku.reduce((n, y) => n + y.han, 0) + dora.dora + dora.red + dora.ura;
  return { ok: true, yaku, dora, han, yakuman, fu, fuItems, ...price(han, fu, 0, x) };
}
export function evaluateWin(h: Hand, tile: string, x: WinContext): WinValue | NoWin {
  const k = kind(tile),
    c = counts(h.concealed.concat(tile));
  const options = c[k]! > 4 ? [] : shapes(c, !h.melds.length);
  let best: WinValue | null = null;
  for (const s of options) {
    const finishes: Finish[] = s.runs.filter((r) => k >= r && k <= r + 2);
    if (s.special) finishes.push("special");
    if (k === s.pair) finishes.push("pair");
    if (s.sets.includes(k)) finishes.push("set");
    for (const f of finishes) {
      const v = score(h, tile, x, s, f);
      if (v && (!best || (total(v) - total(best) || v.han - best.han || v.fu - best.fu) > 0))
        best = v;
    }
  }
  return best ?? { ok: false, reason: options.length ? "noYaku" : "notComplete" };
}
export function waitValues(h: Hand, visible: string[], x: WinContext): WaitValue[] {
  const seen = all(h).concat(visible),
    result = [];
  for (const k of waits(h))
    for (const tile of faces(k)) {
      const count = WALL.filter((t) => t === tile).length - seen.filter((t) => t === tile).length;
      if (count > 0)
        result.push({
          tile,
          count,
          ron: evaluateWin(h, tile, { ...x, method: "ron" }),
          tsumo: evaluateWin(h, tile, { ...x, method: "tsumo" }),
        });
    }
  return result;
}

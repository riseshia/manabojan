import type { FuItem, Hand, Limit, Meld, NoWin, ShantenResult, TileFace, TileKind, UkeireResult, WaitValue, WinContext, WinValue, YakuId } from "./bakeoff/contract/types.ts";
import { countKinds, faceOf, isRed, kindOf } from "./bakeoff/harness/tiles.ts";
export const M = new Set<string>(); // 変異の名前
const yao = (k: number) => k >= 27 || k % 9 === 0 || k % 9 === 8;
function rec(c: number[], i: number, m: number, t: number, p: number): number {
  while (i < 34 && !c[i]) i++;
  if (i === 34) return 8 - 2 * m - Math.min(t, 4 - m) - p;
  let b = 99; const n = i < 27 ? i % 9 : 9;
  const go = (xs: number[], a: number, d: number, e: number) => { for (const x of xs) c[x]!--; b = Math.min(b, rec(c, i, m + a, t + d, p + e)); for (const x of xs) c[x]!++; };
  if (c[i]! >= 3 && m < 4) go([i, i, i], 1, 0, 0);
  if (n <= 6 && c[i + 1] && c[i + 2] && m < 4) go([i, i + 1, i + 2], 1, 0, 0);
  if (c[i]! >= 2) { if (!p) go([i, i], 0, 0, 1); go([i, i], 0, 1, 0); }
  if (n <= 7 && c[i + 1]) go([i, i + 1], 0, 1, 0);
  if (n <= 6 && c[i + 2]) go([i, i + 2], 0, 1, 0);
  go([i], 0, 0, 0);
  return b;
}
export function shanten(h: Hand): ShantenResult {
  const c = countKinds(h.concealed), std = rec(c, 0, h.melds.length, 0, 0);
  if (h.melds.length) return { min: std, standard: std, chiitoi: null, kokushi: null };
  const pr = c.filter((x) => x >= 2).length, k = c.filter((x) => x > 0).length;
  const ct = 6 - pr + Math.max(0, 7 - k);
  const y = c.filter((x, i) => x && yao(i)).length, ko = 13 - y - (c.some((x, i) => x >= 2 && yao(i)) ? 1 : 0);
  return { min: Math.min(std, ct, ko), standard: std, chiitoi: ct, kokushi: ko };
}
function sets(c: number[], i: number): boolean { while (i < 34 && !c[i]) i++; if (i === 34) return true; let r = false;
  if (c[i]! >= 3) { c[i]! -= 3; r = sets(c, i); c[i]! += 3; if (r) return true; }
  if (i < 27 && i % 9 <= 6 && c[i + 1] && c[i + 2]) { c[i]!--; c[i + 1]!--; c[i + 2]!--; r = sets(c, i); c[i]!++; c[i + 1]!++; c[i + 2]!++; }
  return r; }
export function complete(c: number[], melds: number): boolean {
  for (let i = 0; i < 34; i++) if (c[i]! >= 2) { c[i]! -= 2; const r = sets(c, 0); c[i]! += 2; if (r) return true; }
  if (melds) return false;
  if (c.filter((x) => x === 2).length === 7) return true;
  return c.every((x, i) => (yao(i) ? x >= 1 : x === 0));
}
export function waits(h: Hand): TileKind[] {
  const c = countKinds(h.concealed), r: number[] = [];
  for (let i = 0; i < 34; i++) { if (c[i]! >= 4) continue; c[i]!++; if (complete(c, h.melds.length)) r.push(i); c[i]!--; }
  return r;
}
export function ukeire(h: Hand, vis: number[]): UkeireResult {
  const s = shanten(h).min, own = countKinds([...h.concealed, ...h.melds.flatMap((m) => m.tiles)]), tiles = [];
  for (let k = 0; k < 34; k++) { const count = 4 - own[k]! - vis[k]!; if (count <= 0) continue;
    if (shanten({ concealed: [...h.concealed, faceOf(k)], melds: h.melds }).min < s) tiles.push({ kind: k, count }); }
  return { shanten: s, tiles, total: tiles.reduce((a, t) => a + t.count, 0) };
}
type Set3 = { t: "chi" | "tri" | "quad"; k: number; open: boolean; win: boolean };
type Dec = { pair: number; pairWin: boolean; sets: Set3[] };
function decs(c: number[], melds: Meld[], win: number): Dec[] {
  const base: Set3[] = melds.map((m) => ({ t: m.type === "chi" ? "chi" : m.tiles.length === 4 ? "quad" : "tri", k: Math.min(...m.tiles.map(kindOf)), open: m.type !== "ankan", win: false }));
  const out: Dec[] = [];
  const walk = (i: number, acc: Set3[], pair: number) => { while (i < 34 && !c[i]) i++;
    if (i === 34) { if (pair === win) out.push({ pair, pairWin: true, sets: [...base, ...acc] });
      acc.forEach((s, j) => { if (s.t === "tri" ? s.k === win : win >= s.k && win <= s.k + 2 && win < 27) out.push({ pair, pairWin: false, sets: [...base, ...acc.map((x, y) => (y === j ? { ...x, win: true } : x))] }); }); return; }
    if (c[i]! >= 3) { c[i]! -= 3; walk(i, [...acc, { t: "tri", k: i, open: false, win: false }], pair); c[i]! += 3; }
    if (i < 27 && i % 9 <= 6 && c[i + 1] && c[i + 2]) { c[i]!--; c[i + 1]!--; c[i + 2]!--; walk(i, [...acc, { t: "chi", k: i, open: false, win: false }], pair); c[i]!++; c[i + 1]!++; c[i + 2]!++; } };
  for (let p = 0; p < 34; p++) if (c[p]! >= 2) { c[p]! -= 2; walk(0, [], p); c[p]! += 2; }
  return out;
}
const next = (f: TileFace) => { const k = kindOf(f); return k < 27 ? Math.floor(k / 9) * 9 + ((k % 9) + 1) % 9 : k < 31 ? 27 + ((k - 27 + 1) % 4) : 31 + ((k - 31 + 1) % 3); };
export function evaluateAll(h: Hand, tile: TileFace, x: WinContext): WinValue[] | null { ALL = []; const v = evaluateWin(h, tile, x); const all = ALL; ALL = null; if (!v.ok) return null; return all.filter((o) => JSON.stringify(o.points) === JSON.stringify(v.points) && o.yakuman === v.yakuman && o.han === v.han && o.fu === v.fu); }
let ALL: WinValue[] | null = null;
export function evaluateWin(h: Hand, tile: TileFace, x: WinContext): WinValue | NoWin {
  const all = [...h.concealed, ...h.melds.flatMap((m) => m.tiles), tile], a = countKinds(all), c = countKinds([...h.concealed, tile]), win = kindOf(tile);
  if (!complete(c, h.melds.length)) return { ok: false, reason: "notComplete" };
  const men = h.melds.every((m) => m.type === "ankan"), tsumo = x.method === "tsumo";
  const dn = (l: TileFace[]) => l.reduce((s, f) => s + a[next(f)]!, 0);
  const ri = x.riichi !== "none", dora = { dora: dn(x.doraIndicators), red: all.filter(isRed).length, ura: ri ? dn(x.uraIndicators) : 0 };
  const ctxY: { id: YakuId; han: number }[] = []; const cy = (b: boolean, id: YakuId, han: number) => { if (b) ctxY.push({ id, han }); };
  cy(x.riichi === "riichi", "riichi", 1); cy(x.riichi === "double", "doubleRiichi", 2); cy(ri && x.ippatsu, "ippatsu", 1); cy(men && tsumo, "menzenTsumo", 1);
  cy(x.rinshan, "rinshan", 1); cy(x.chankan, "chankan", 1); cy(x.lastTile && tsumo && !x.rinshan, "haitei", 1); cy(x.lastTile && !tsumo && !x.chankan, "houtei", 1);
  const kinds = a.map((n, i) => (n ? i : -1)).filter((i) => i >= 0), suits = new Set(kinds.filter((k) => k < 27).map((k) => Math.floor(k / 9))), hon = kinds.some((k) => k >= 27);
  const flush: typeof ctxY = suits.size === 1 ? [hon ? { id: "honitsu", han: men ? 3 : 2 } : { id: "chinitsu", han: men ? 6 : 5 }] : [];
  const ym0: YakuId[] = []; if (x.firstTurn && tsumo) ym0.push(x.seatWind === 0 ? "tenhou" : "chiihou");
  if (kinds.every((k) => k >= 27)) ym0.push("tsuuiisou"); if (kinds.every((k) => k < 27 && yao(k))) ym0.push("chinroutou"); if (kinds.every((k) => [19, 20, 21, 23, 25, 32].includes(k))) ym0.push("ryuuiisou");
  const out: WinValue[] = []; const add = (y: typeof ctxY, fi: FuItem[], ym: YakuId[], ct = false) => { const r = finish(y, fi, ym, dora, x, ct); if (r) out.push(r); };
  if (!h.melds.length) { const pre = countKinds(h.concealed);
    if (c.every((n, i) => (yao(i) ? n >= 1 : !n))) add([], [], [...ym0, pre.every((n) => n < 2) ? "kokushi13" : "kokushi"]);
    if (c.filter((n) => n === 2).length === 7) add([...ctxY, ...flush, { id: "chiitoitsu", han: 2 }, ...(kinds.every(yao) ? [{ id: "honroutou" as const, han: 2 }] : []), ...(!kinds.some(yao) ? [{ id: "tanyao" as const, han: 1 }] : [])], [{ id: "chiitoi", fu: 25, kind: null }], ym0, true); }
  for (const d of decs(c, h.melds, win)) {
    const y = [...ctxY, ...flush], ym = [...ym0]; const py = (b: boolean, id: YakuId, han: number) => { if (b) y.push({ id, han }); };
    const chi = d.sets.filter((s) => s.t === "chi"), tri = d.sets.filter((s) => s.t !== "chi"), hid = tri.filter((s) => !s.open && !(s.win && !tsumo)), quad = d.sets.filter((s) => s.t === "quad");
    const has = (k: number) => tri.some((s) => s.k === k), seat = 27 + x.seatWind, rd = 27 + x.roundWind;
    const pf = (d.pair >= 31 ? 2 : 0) + (d.pair === seat ? 2 : 0) + (d.pair === rd ? (M.has("renpuu2") && seat === rd ? 0 : 2) : 0);
    const w = d.sets.find((s) => s.win); const wf = d.pairWin || (w?.t === "chi" && (win === w.k + 1 || (win === w.k + 2 && w.k % 9 === 0) || (win === w.k && w.k % 9 === 6))) ? 2 : 0;
    const pin = men && chi.length === 4 && !pf && !wf;
    const fi: FuItem[] = [{ id: "base", fu: 20, kind: null }]; const pi = (id: FuItem["id"], fu: number, kind: number | null) => { if (fu) fi.push({ id, fu, kind }); };
    pi("pair", pf, d.pair); pi("wait", wf, null);
    for (const s of tri) { const hidden = hid.includes(s), q = s.t === "quad"; pi(q ? (hidden ? "ankan" : "minkan") : hidden ? "anko" : "minko", 2 * (yao(s.k) ? 2 : 1) * (hidden ? 2 : 1) * (q ? 4 : 1), s.k); }
    if (men && !tsumo) pi("menzenRon", 10, null); if (tsumo && !pin) pi("tsumo", 2, null); if (!men && !tsumo && fi.length === 1) pi("openPinfuRon", 10, null);
    py(pin, "pinfu", 1); py(!kinds.some(yao), "tanyao", 1); py(has(seat), "yakuhaiSeat", 1); py(has(rd), "yakuhaiRound", 1); py(has(31), "yakuhaiHaku", 1); py(has(32), "yakuhaiHatsu", 1); py(has(33), "yakuhaiChun", 1);
    const dup = [...new Set(chi.map((s) => s.k))].reduce((n, k) => n + Math.floor(chi.filter((s) => s.k === k).length / 2), 0); py(men && dup === 1, "iipeikou", 1); py(men && dup === 2, "ryanpeikou", 3);
    const cs = (k: number) => chi.some((s) => s.k === k), nine = [...Array(9).keys()];
    py(nine.some((n) => cs(n) && cs(n + 9) && cs(n + 18)), "sanshokuDoujun", men ? 2 : 1); py(nine.some((n) => has(n) && has(n + 9) && has(n + 18)), "sanshokuDoukou", 2); py([0, 9, 18].some((o) => cs(o) && cs(o + 3) && cs(o + 6)), "ittsuu", men ? 2 : 1);
    const ends = yao(d.pair) && d.sets.every((s) => (s.t === "chi" ? s.k % 9 === 0 || s.k % 9 === 6 : yao(s.k)));
    py(ends && chi.length > 0 && hon, "chanta", men ? 2 : 1); py(ends && chi.length > 0 && !hon, "junchan", men ? 3 : 2); py(ends && !chi.length, "honroutou", 2);
    py(tri.length === 4, "toitoi", 2); py(hid.length === 3, "sanankou", 2); py(quad.length === 3, "sankantsu", 2);
    const dr = [31, 32, 33].filter(has).length, wd = [27, 28, 29, 30].filter(has).length; py(dr === 2 && d.pair >= 31, "shousangen", 2);
    if (hid.length === 4) ym.push(d.pairWin ? "suuankouTanki" : "suuankou"); if (dr === 3) ym.push("daisangen"); if (wd === 4) ym.push("daisuushi"); if (wd === 3 && d.pair >= 27 && d.pair <= 30) ym.push("shousuushi"); if (quad.length === 4) ym.push("suukantsu");
    if (!h.melds.length && suits.size === 1 && !hon) { const o = [...suits][0]! * 9; if (nine.every((n) => c[o + n]! >= (n % 8 ? 1 : 3))) { const p = countKinds(h.concealed); ym.push(nine.every((n) => p[o + n] === (n % 8 ? 1 : 3)) ? "chuuren9" : "chuuren"); } }
    add(y, fi, ym);
  }
  if (!out.length) return { ok: false, reason: "noYaku" };
  const pt = (v: WinValue) => ("ron" in v.points ? v.points.ron : (v.points.fromDealer ?? v.points.fromNonDealer) + 2 * v.points.fromNonDealer);
  if (ALL) ALL.push(...out);
  return out.sort((p, q) => pt(q) - pt(p) || (M.has("kazoeTie") ? 0 : q.yakuman - p.yakuman) || q.han - p.han || q.fu - p.fu)[0]!;
}
function finish(y: { id: YakuId; han: number }[], fi: FuItem[], ym: YakuId[], dora: WinValue["dora"], x: WinContext, ct: boolean): WinValue | null {
  if (!y.length && !ym.length) return null;
  const Y = ym.length, han = Y ? 0 : y.reduce((s, v) => s + v.han, 0) + dora.dora + dora.red + dora.ura, raw = fi.reduce((s, f) => s + f.fu, 0), fu = Y ? 0 : ct ? 25 : Math.ceil(raw / 10) * 10;
  let base = fu * 2 ** (2 + han), limit: Limit | null = null;
  if (Y) { base = 8000 * Y; limit = "yakuman"; } else if (han >= 13) { base = 8000; limit = "yakuman"; } else if (han >= 11) { base = 6000; limit = "sanbaiman"; } else if (han >= 8) { base = 4000; limit = "baiman"; } else if (han >= 6) { base = 3000; limit = "haneman"; } else if (han >= 5 || base >= 2000 || (M.has("kiriage") && base === 1920)) { base = 2000; limit = "mangan"; }
  const up = (n: number) => Math.ceil(n / 100) * 100, dl = x.seatWind === 0;
  return { ok: true, yaku: Y ? ym.map((id) => ({ id, han: 0 })) : y, dora: Y ? { dora: 0, red: 0, ura: 0 } : dora, han, yakuman: Y, fu, fuItems: Y ? [] : fi, limit, points: x.method === "ron" ? { ron: up(base * (dl ? 6 : 4)) } : { fromDealer: dl ? null : up(base * 2), fromNonDealer: up(dl ? base * 2 : base) } };
}
export function waitValues(h: Hand, vis: TileFace[], x: WinContext): WaitValue[] {
  const seen = [...h.concealed, ...h.melds.flatMap((m) => m.tiles), ...vis], n = countKinds(seen);
  return waits(h).flatMap((k) => { const f = faceOf(k), left = 4 - n[k]!, red = k < 27 && k % 9 === 4 && !seen.includes(`0${f[1]}`) ? 1 : 0;
    return ([[`0${f[1]}`, red], [f, left - red]] as const).filter(([, q]) => q > 0).map(([tile, count]) => ({ tile, count, ron: evaluateWin(h, tile, { ...x, method: "ron" }), tsumo: evaluateWin(h, tile, { ...x, method: "tsumo" }) })); });
}

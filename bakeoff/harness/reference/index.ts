import type { Action, CoreApi, Hand, Meld, PendingDecision, PlayerIndex, PlayerView, RiverTile, RoundResult, RoundSetup, TileFace, Wind, WinContext, WinRecord } from "./bakeoff/contract/types.ts";
import { faceOf, FULL_SET, isRed, kindOf, sortFaces } from "./bakeoff/harness/tiles.ts";
import { evaluateWin, M, shanten, ukeire, waits, waitValues } from "./calc.ts";
for (const m of (process.env.MUTANT ?? "").split(",")) if (m) M.add(m);
type S = { setup: RoundSetup; hands: TileFace[][]; melds: Meld[][]; rivers: RiverTile[][]; drawn: PlayerView["drawn"]; turn: PlayerIndex; draws: number; kans: number; dora: number; pendingDora: number; seq: number;
  riichi: { status: "none" | "declared" | "accepted"; double: boolean; ippatsu: boolean }[]; temp: boolean[]; rfuri: boolean[]; called: boolean; ban: number[]; afterCall: boolean; decisions: number[]; kanBy: number[]; pao: { daisangen: PlayerIndex | null; daisuushi: PlayerIndex | null }[];
  resp: { from: PlayerIndex; tile: TileFace; kind: "discard" | "kakan"; seq: number; list: { p: PlayerIndex; legal: Action[]; chosen: Action | null }[] } | null; sticks: number[]; result: RoundResult | null };
type E = { t: "start"; setup: RoundSetup } | { t: "act"; p: PlayerIndex; a: Action } | { t: "draw"; tile: TileFace };
const P = [0, 1, 2, 3] as PlayerIndex[], dealer = (s: S) => (s.setup.roundNumber - 1) as PlayerIndex, wind = (s: S, p: number) => ((p - dealer(s) + 4) % 4) as Wind;
const left = (s: S) => 70 - s.draws - s.kans, after = (p: number, n: number) => ((p + n) % 4) as PlayerIndex, eq = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
const hand = (s: S, p: number): Hand => ({ concealed: sortFaces(s.hands[p]!), melds: s.melds[p]! });
const dep = (s: S) => s.setup.deposits + s.sticks.reduce((a, b) => a + b, 0);
const ctx = (s: S, p: number, o: Partial<WinContext>): WinContext => ({ method: "ron", seatWind: wind(s, p), roundWind: s.setup.roundWind, riichi: s.riichi[p]!.status === "accepted" ? (s.riichi[p]!.double ? "double" : "riichi") : "none", ippatsu: s.riichi[p]!.ippatsu, rinshan: false, chankan: false, lastTile: false, firstTurn: false, doraIndicators: s.setup.wall.slice(126, 126 + s.dora), uraIndicators: s.setup.wall.slice(131, 131 + s.dora), ...o });
const first = (s: S, p: number) => !s.called && s.rivers[p]!.length === 0;
const tsumoCtx = (s: S, p: number) => ctx(s, p, { method: "tsumo", rinshan: s.drawn!.from === "rinshan", lastTile: left(s) === 0, firstTurn: first(s, p), ippatsu: s.riichi[p]!.ippatsu && s.drawn!.from === "wall" });
const drop = (l: TileFace[], f: TileFace) => { const i = l.indexOf(f); if (i < 0) throw Error("存在しない牌 " + f); return l.filter((_, j) => j !== i); };
const menzen = (s: S, p: number) => s.melds[p]!.every((m) => m.type === "ankan");
function turnLegal(s: S): Action[] {
  const p = s.turn, h = s.hands[p]!, d = s.drawn, ri = s.riichi[p]!.status === "accepted", out: Action[] = [];
  const canR = !ri && d && menzen(s, p) && s.setup.scores[p]! - s.sticks[p]! * 1000 >= 1000 && left(s) >= 4;
  const disc = (tile: TileFace, tsumogiri: boolean) => { if (s.ban.includes(kindOf(tile))) return; out.push({ type: "discard", tile, tsumogiri, riichi: false }); if (canR) { const all = tsumogiri ? h : drop([...h, d.tile], tile); if (waits({ concealed: all, melds: s.melds[p]! }).length) out.push({ type: "discard", tile, tsumogiri, riichi: true }); } };
  if (d) disc(d.tile, true); if (!ri) for (const f of new Set(h)) disc(f, false);
  if (d) { if (evaluateWin(hand(s, p), d.tile, tsumoCtx(s, p)).ok) out.push({ type: "tsumo" });
    const all = [...h, d.tile];
    if (left(s) > 0 && s.kans < 4) { for (const k of new Set(all.map(kindOf))) if (all.filter((f) => kindOf(f) === k).length === 4 && (!ri || riKan(s, p, k))) out.push({ type: "ankan", kind: k });
      for (const m of s.melds[p]!) if (m.type === "pon") for (const f of new Set(all)) if (kindOf(f) === kindOf(m.tiles[0]!)) out.push({ type: "kakan", tile: f }); }
    if (first(s, p) && new Set(all.map(kindOf).filter((k) => k >= 27 || k % 9 === 0 || k % 9 === 8)).size >= 9) out.push({ type: "kyuushu" }); }
  return out;
}
function riKan(s: S, p: number, k: number) { if (M.has("okurikan") ? false : kindOf(s.drawn!.tile) !== k) return false; const f = faceOf(k); const b = waits(hand(s, p)); const a = waits({ concealed: (M.has("okurikan") ? [...s.hands[p]!, s.drawn!.tile] : s.hands[p]!).filter((x) => kindOf(x) !== k), melds: [...s.melds[p]!, { type: "ankan", tiles: [f, f, f, f], calledTile: null, from: null, seq: null }] }); return (M.has("okurikan") && kindOf(s.drawn!.tile) === k ? true : false) || M.has("riichiKanAny") || eq(a, b); }
function banOf(call: number, use: number[]) { if (M.has("kuikae")) return []; const [a, b] = use as [number, number]; if (a === b) return [call]; const r = [call]; if (M.has("sujiKuikae")) return r; if (call < a && b % 9 < 8) r.push(b + 1); if (call > b && a % 9 > 0) r.push(a - 1); return r; }
function furi(s: S, p: number) { return waits(hand(s, p)).some((k) => s.rivers[p]!.some((r) => kindOf(r.tile) === k && !(M.has("calledFuriten") && r.calledBy !== null))); }
function openResp(s: S, from: PlayerIndex, tile: TileFace, kind: "discard" | "kakan", seq: number) {
  const k = kindOf(tile), list: NonNullable<S["resp"]>["list"] = [];
  for (let n = 1; n <= 3; n++) { const p = after(from, n), h = s.hands[p]!, legal: Action[] = [];
    if (evaluateWin(hand(s, p), tile, ctx(s, p, { chankan: kind === "kakan", lastTile: kind === "discard" && left(s) === 0 })).ok && !s.temp[p] && !s.rfuri[p] && !furi(s, p)) legal.push({ type: "ron" });
    if (kind === "discard" && left(s) > 0 && s.riichi[p]!.status === "none" && !(s.kans === 4 && new Set(s.kanBy).size > 1)) { const same = h.filter((f) => kindOf(f) === k);
      const use = (u: TileFace[], t: "pon" | "chi") => { const rest = u.reduce(drop, h), ban = banOf(k, u.map(kindOf)); if (rest.some((f) => !ban.includes(kindOf(f)))) { const a = { type: t, use: sortFaces(u) as [TileFace, TileFace] }; if (!legal.some((l) => eq(l, a))) legal.push(a); } };
      for (let i = 0; i < same.length; i++) for (let j = i + 1; j < same.length; j++) use([same[i]!, same[j]!], "pon");
      if (same.length === 3 && s.kans < 4) legal.push({ type: "minkan" });
      if (n === 1 && k < 27) for (const [a, b] of [[-2, -1], [-1, 1], [1, 2]] as const) if (k % 9 + a >= 0 && k % 9 + b <= 8) for (const x of new Set(h.filter((f) => kindOf(f) === k + a))) for (const y of new Set(h.filter((f) => kindOf(f) === k + b))) use([x, y], "chi"); }
    if (legal.length) { legal.push({ type: "pass" }); list.push({ p, legal, chosen: null }); s.decisions[p]!++; } }
  s.resp = { from, tile, kind, seq, list }; if (!list.length) resolve(s);
}
function end(s: S, outcome: RoundResult["outcome"], pay: number[], deposits: number, cont: boolean, honba: number) { const deltas = P.map((p) => pay[p]! - s.sticks[p]! * 1000) as RoundResult["deltas"]; s.result = { outcome, deltas, scores: P.map((p) => s.setup.scores[p]! + deltas[p]!) as RoundResult["scores"], deposits, dealerContinues: cont, nextHonba: honba }; s.resp = null; s.drawn = null; }
const abort = (s: S, reason: "kyuushu" | "suuchaRiichi" | "sanchahou" | "suukansanra" | "suufonrenda") => end(s, { type: "abort", reason }, [0, 0, 0, 0], dep(s), true, s.setup.honba + 1);
function wins(s: S, ws: { p: PlayerIndex; from: PlayerIndex | null; tile: TileFace; c: WinContext }[]) {
  const YM = (o: number) => o; void YM; const total = [0, 0, 0, 0], recs: WinRecord[] = ws.map(({ p, from, tile, c }, i) => { const v = evaluateWin(hand(s, p), tile, c); if (!v.ok) throw Error("和了ではない"); const hb = i ? 0 : s.setup.honba, pay = [0, 0, 0, 0]; const give = (q: number, n: number) => { pay[q]! -= n; pay[p]! += n; };
    const pp = v.yaku.map((y) => (y.id === "daisangen" || y.id === "daisuushi" ? s.pao[p]![y.id] : null)).find((q) => q !== null) ?? null;
    if (from !== null) { const n = (v.points as { ron: number }).ron; if (pp !== null) { const u = n / v.yakuman; give(from, n - u / 2); give(pp, u / 2 + hb * 300); } else give(from, n + hb * 300); }
    else { const t = v.points as { fromDealer: number | null; fromNonDealer: number }; for (const q of P) if (q !== p) { const n = (q === dealer(s) ? t.fromDealer! : t.fromNonDealer) + hb * 100; if (pp !== null) { const u = (n - hb * 100) / v.yakuman; give(q, n - hb * 100 - u); give(pp, u + hb * 100); } else give(q, n); } }
    if (!i) pay[p]! += dep(s) * 1000; P.forEach((q) => { total[q]! += pay[q]!; });
    return { winner: p, from, tile, hand: hand(s, p), value: v, uraIndicators: c.riichi === "none" ? [] : c.uraIndicators, pao: pp, payments: pay as WinRecord["payments"] }; });
  const d = ws.some((w) => w.p === dealer(s)); end(s, { type: "win", wins: recs }, total, 0, d, d ? s.setup.honba + 1 : 0);
}
function resolve(s: S) {
  const r = s.resp!, ron = r.list.filter((l) => l.chosen?.type === "ron");
  if (ron.length === 3 && !M.has("tripleRon")) return abort(s, "sanchahou");
  if (ron.length) return wins(s, ron.map((l) => ({ p: l.p, from: r.from, tile: r.tile, c: ctx(s, l.p, { chankan: r.kind === "kakan", lastTile: r.kind === "discard" && left(s) === 0 }) })));
  for (const p of P) if (p !== r.from && waits(hand(s, p)).includes(kindOf(r.tile))) { if (s.riichi[p]!.status === "accepted") s.rfuri[p] = true; if (!M.has("noTemp") && !(M.has("noYakuFuriten") && !r.list.some((l) => l.p === p && l.legal.some((a) => a.type === "ron")))) s.temp[p] = true; }
  s.resp = null;
  if (r.kind === "kakan") { s.pendingDora++; kanDone(s, r.from); return; }
  const rr = s.riichi[r.from]!; if (rr.status === "declared") { rr.status = "accepted"; rr.ippatsu = true; s.sticks[r.from] = 1; if (P.every((p) => s.riichi[p]!.status === "accepted")) return abort(s, "suuchaRiichi"); }
  if (!s.called && P.every((p) => s.rivers[p]!.length === 1)) { const w = s.rivers.map((l) => kindOf(l[0]!.tile)); if (w[0]! >= 27 && w[0]! <= 30 && w.every((k) => k === w[0])) return abort(s, "suufonrenda"); }
  if (s.kans === 4 && new Set(s.kanBy).size > 1) return abort(s, "suukansanra");
  const call = r.list.find((l) => l.chosen!.type === "pon" || l.chosen!.type === "minkan") ?? r.list.find((l) => l.chosen!.type === "chi");
  if (call) { const a = call.chosen!, p = call.p, k = kindOf(r.tile), use = a.type === "minkan" ? s.hands[p]!.filter((f) => kindOf(f) === k) : (a as { use: TileFace[] }).use;
    s.hands[p] = use.reduce(drop, s.hands[p]!); s.rivers[r.from]!.at(-1)!.calledBy = p; s.melds[p]!.push({ type: a.type as "pon", tiles: sortFaces([...use, r.tile]), calledTile: r.tile, from: r.from, seq: null });
    const has = (l: number[]) => l.filter((q) => s.melds[p]!.some((m) => m.type !== "chi" && kindOf(m.tiles[0]!) === q)).length; if (k >= 31 && has([31, 32, 33]) === 3) s.pao[p]!.daisangen = r.from; if (k >= 27 && k <= 30 && has([27, 28, 29, 30]) === 4) s.pao[p]!.daisuushi = r.from;
    s.called = true; clearIp(s); s.turn = p; if (a.type === "minkan") { s.pendingDora++; kanDone(s, p, false); return; } s.drawn = null; s.afterCall = true; s.ban = banOf(k, use.map(kindOf)); s.decisions[p]!++; return; }
  if (left(s) === 0) return exhaustive(s);
  draw(s, after(r.from, 1));
}
const clearIp = (s: S) => { for (const r of s.riichi) r.ippatsu = false; };
function kanDone(s: S, p: PlayerIndex, flipFirst = true) { s.called = true; clearIp(s); void flipFirst;
  s.kans++; s.kanBy.push(p); s.drawn = { tile: s.setup.wall[122 + s.kans - 1]!, from: "rinshan" }; s.turn = p; s.ban = []; s.afterCall = false; s.decisions[p]!++; }
function flip(s: S) { s.dora += s.pendingDora; s.pendingDora = 0; }
function draw(s: S, p: PlayerIndex) { if (M.has("lateDora")) flip(s); s.turn = p; s.drawn = { tile: s.setup.wall[52 + s.draws]!, from: "wall" }; s.draws++; s.ban = []; s.afterCall = false; s.decisions[p]!++; }
function exhaustive(s: S) {
  const tenpai = P.map((p) => waits(hand(s, p)).length > 0), nagashi = P.filter((p) => s.rivers[p]!.length > 0 && s.rivers[p]!.every((r) => r.calledBy === null && (kindOf(r.tile) >= 27 || kindOf(r.tile) % 9 % 8 === 0)));
  const pay = [0, 0, 0, 0], n = tenpai.filter(Boolean).length;
  if (nagashi.length) for (const p of nagashi) for (const q of P) { if (q === p) continue; const v = p === dealer(s) || q === dealer(s) ? 4000 : 2000; pay[p]! += v; pay[q]! -= v; }
  else if (n && n < 4) for (const p of P) pay[p] = tenpai[p] ? 3000 / n : -3000 / (4 - n);
  end(s, { type: "exhaustive", tenpai, nagashi }, pay, dep(s), tenpai[dealer(s)]!, s.setup.honba + 1);
}
function act(s: S, player: PlayerIndex, a: Action) {
  if (s.result) throw Error("終了した局");
  if (s.resp) { const l = s.resp.list.find((x) => x.p === player && !x.chosen); if (!l || !l.legal.some((x) => eq(x, a))) throw Error("非合法な応答"); l.chosen = a; if (s.resp.list.every((x) => x.chosen)) resolve(s); return; }
  if (player !== s.turn || !turnLegal(s).some((x) => eq(x, a))) throw Error("非合法な行動 " + JSON.stringify(a));
  const p = s.turn, all = s.drawn ? [...s.hands[p]!, s.drawn.tile] : s.hands[p]!;
  switch (a.type) {
    case "tsumo": return wins(s, [{ p, from: null, tile: s.drawn!.tile, c: tsumoCtx(s, p) }]);
    case "kyuushu": return abort(s, "kyuushu");
    case "ankan": flip(s); s.hands[p] = all.filter((f) => kindOf(f) !== a.kind); s.melds[p]!.push({ type: "ankan", tiles: sortFaces(all.filter((f) => kindOf(f) === a.kind)), calledTile: null, from: null, seq: null }); s.dora++; return kanDone(s, p);
    case "kakan": { flip(s); s.hands[p] = drop(all, a.tile); s.drawn = null; const ms = s.melds[p]!, i = ms.findIndex((m) => m.type === "pon" && kindOf(m.tiles[0]!) === kindOf(a.tile)); ms[i] = { ...ms[i]!, type: "kakan", tiles: sortFaces([...ms[i]!.tiles, a.tile]), seq: s.seq }; } return openResp(s, p, a.tile, "kakan", s.seq++);
    case "discard": { if (!M.has("lateDora")) flip(s); s.hands[p] = a.tsumogiri ? s.hands[p]! : drop(all, a.tile); if (s.drawn || M.has("callClears")) s.temp[p] = false; const r = s.riichi[p]!; r.ippatsu = false; if (a.riichi) { r.status = "declared"; r.double = first(s, p); } const seq = s.seq++; s.rivers[p]!.push({ tile: a.tile, seq, tsumogiri: a.tsumogiri, riichi: a.riichi, calledBy: null }); s.drawn = null; s.ban = []; s.afterCall = false; openResp(s, p, a.tile, "discard", seq); return; }
    default: throw Error("手番の行動ではない");
  }
}
function create(setup: RoundSetup): S {
  if (!eq(sortFaces(setup.wall), sortFaces(FULL_SET)) || setup.scores.reduce((x, y) => x + y, 0) + setup.deposits * 1000 !== 100000) throw Error("不正な setup");
  const d = setup.roundNumber - 1; const s: S = { setup: structuredClone(setup), hands: P.map((p) => setup.wall.slice(((p - d + 4) % 4) * 13, ((p - d + 4) % 4) * 13 + 13)), melds: [[], [], [], []], rivers: [[], [], [], []], drawn: null, turn: d as PlayerIndex, draws: 0, kans: 0, dora: 1, pendingDora: 0, seq: 0, riichi: P.map(() => ({ status: "none", double: false, ippatsu: false })), temp: [false, false, false, false], rfuri: [false, false, false, false], called: false, ban: [], afterCall: false, decisions: [0, 0, 0, 0], kanBy: [], pao: P.map(() => ({ daisangen: null, daisuushi: null })), resp: null, sticks: [0, 0, 0, 0], result: null };
  draw(s, d as PlayerIndex); return s;
}
const cp = (s: S): S => { const { setup, ...r } = s; return { setup, ...structuredClone(r) }; };
const pend = (s: S): PendingDecision[] => s.result ? [] : s.resp ? s.resp.list.filter((l) => !l.chosen).map((l) => ({ player: l.p, legal: l.legal })) : [{ player: s.turn, legal: turnLegal(s) }];
export const core: CoreApi<S, E> = {
  createRound: (setup) => { const s = create(setup); return { state: s, events: [{ t: "start", setup: s.setup }, { t: "draw", tile: s.drawn!.tile }] }; },
  pendingDecisions: pend,
  applyAction: (o, player, a) => { const s = cp(o); act(s, player, a); return { state: s, events: [{ t: "act", p: player, a }, ...(s.drawn ? [{ t: "draw" as const, tile: s.drawn.tile }] : [])] }; },
  replay: (ev) => { let s: S | null = null; for (const e of ev) { if (e.t === "start") s = create(e.setup); else if (e.t === "act") act(s!, e.p, e.a); } return s!; },
  resultOf: (s) => s.result,
  viewFor: (s, me, styles) => { const legal = pend(s).find((d) => d.player === me)?.legal ?? [], can = s.hands[me]!.length + 3 * s.melds[me]!.length === 13;
    return { ruleset: "tenhou-dan-east", decisionId: legal.length ? s.decisions[me]! - 1 : null, me, roundWind: s.setup.roundWind, roundNumber: s.setup.roundNumber, dealer: dealer(s), honba: s.setup.honba, deposits: s.result ? s.result.deposits : dep(s), scores: (s.result ? s.result.scores : P.map((p) => s.setup.scores[p]! - s.sticks[p]! * 1000)) as PlayerView["scores"], wallCount: left(s), doraIndicators: s.setup.wall.slice(126, 126 + s.dora), hand: hand(s, me), drawn: s.turn === me && !s.resp ? s.drawn : null,
      players: P.map((p) => ({ river: s.rivers[p]!, melds: s.melds[p]!, riichi: s.riichi[p]! })) as PlayerView["players"], furiten: { discard: can && furi(s, me), temporary: s.temp[me]!, riichi: s.rfuri[me]! }, respondingTo: s.resp && legal.length ? { from: s.resp.from, tile: s.resp.tile, kind: s.resp.kind, seq: s.resp.seq } : null, legalActions: legal, opponentStyles: styles ?? P.map((p) => (p === me ? null : "hidden")) }; },
  auditTiles: (s) => [...s.hands.flat(), ...(s.drawn ? [s.drawn.tile] : []), ...s.melds.flat().flatMap((m) => m.tiles), ...s.rivers.flat().filter((r) => r.calledBy === null).map((r) => r.tile), ...(s.result?.outcome.type === "win" && s.result.outcome.wins[0]!.from === null ? [s.result.outcome.wins[0]!.tile] : []), ...s.setup.wall.slice(52 + s.draws, 122), ...s.setup.wall.slice(122 + s.kans)],
  shanten, ukeire, waits, evaluateWin, waitValues,
  simpleCpu: (v) => { const l = v.legalActions, w = l.find((a) => a.type === "tsumo" || a.type === "ron") ?? l.find((a) => a.type === "discard" && a.riichi) ?? l.find((a) => a.type === "pass"); if (w) return w;
    const all = [...v.hand.concealed, ...(v.drawn ? [v.drawn.tile] : [])]; let best: Action | null = null, bs = 99, bk = -1; for (const a of l) if (a.type === "discard") { const h = { concealed: drop(all, a.tile), melds: v.hand.melds }, x = shanten(h).min; if (x < bs) { bs = x; best = a; bk = -1; } if (x === bs) { const u = ukeire(h, Array(34).fill(0)).total; if (u > bk) { bk = u; best = a; } } } return best!; },
};
void isRed;

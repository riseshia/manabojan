import type {
  Action,
  Hand,
  Meld,
  PendingDecision,
  PlayerIndex as Seat,
  PlayerView,
  PublicPlayer,
  RoundResult,
  RoundSetup,
  WinRecord,
  WinContext,
} from "../contract/types";
import { counts, kind, outside, sort, waits, WALL } from "./hand";
import { evaluateWin, total } from "./score";
export const SEATS: Seat[] = [0, 1, 2, 3];
const SORTED_WALL = [...WALL].sort();
const rotate = (p: Seat, n = 1) => ((p + n + 4) % 4) as Seat;
type Scores = RoundSetup["scores"];
type Response = NonNullable<PlayerView["respondingTo"]>;
type Outcome = RoundResult["outcome"];
export type Event =
  | { type: "start"; setup: RoundSetup }
  | { type: "action"; player: Seat; action: Action }
  | { type: "draw"; player: Seat; drawn: NonNullable<PlayerView["drawn"]> }
  | { type: "indicator"; tile: string };
export type State = {
  setup: RoundSetup;
  dealer: Seat;
  scores: Scores;
  deposits: number;
  players: PlayerView["players"];
  hands: string[][];
  furiten: PlayerView["furiten"][];
  waiting: number[][];
  turn: Seat;
  drawn: PlayerView["drawn"];
  response: Response | null;
  seq: number;
  pending: PendingDecision[];
  ids: number[];
  answers: Partial<Record<Seat, Action>>;
  cursor: number;
  kans: number;
  dora: string[];
  result: RoundResult | null;
};
export const remaining = (s: State) => 122 - s.cursor - s.kans;
export const hand = (s: State, p: Seat): Hand => ({
  concealed: s.hands[p]!,
  melds: s.players[p].melds,
});
const first = (s: State, p: Seat) =>
  !s.players[p].river.length && s.players.every((v) => !v.melds.length);
function updateWaits(s: State, p: Seat) {
  const w = waits(hand(s, p));
  s.waiting[p] = w;
  s.furiten[p]!.discard = s.players[p].river.some((r) => w.includes(kind(r.tile)));
}
function value(s: State, p: Seat, tile: string) {
  const r = s.players[p].riichi;
  const riichi = r.status !== "accepted" ? "none" : r.double ? "double" : "riichi";
  const uraIndicators = riichi === "none" ? [] : s.setup.wall.slice(131, 131 + s.dora.length);
  const rinshan = s.drawn?.from === "rinshan",
    chankan = s.response?.kind === "kakan";
  const ctx: WinContext = {
    riichi,
    ippatsu: r.ippatsu,
    uraIndicators,
    doraIndicators: s.dora,
    seatWind: rotate(p, -s.dealer),
    roundWind: s.setup.roundWind,
    method: s.response ? "ron" : "tsumo",
    firstTurn: first(s, p),
    rinshan,
    chankan,
    lastTile: !remaining(s) && !rinshan,
  };
  return { value: evaluateWin(hand(s, p), tile, ctx), uraIndicators };
}
function end(s: State, outcome: Outcome) {
  const dealerContinues =
    outcome.type === "abort" ||
    (outcome.type === "win"
      ? outcome.wins.some((w) => w.winner === s.dealer)
      : outcome.tenpai[s.dealer]!);
  const deltas = SEATS.map((p) => s.scores[p] - s.setup.scores[p]) as Scores;
  s.result = {
    outcome,
    dealerContinues,
    deltas,
    scores: s.scores,
    deposits: s.deposits,
    nextHonba: outcome.type === "win" && !dealerContinues ? 0 : s.setup.honba + 1,
  };
  s.pending = [];
}
function exhaustive(s: State) {
  const tenpai = s.waiting.map((w) => w.length > 0),
    n = tenpai.filter(Boolean).length;
  const nagashi = SEATS.filter(
    (p) =>
      s.players[p].river.length &&
      s.players[p].river.every((r) => outside(kind(r.tile)) && r.calledBy === null),
  );
  for (const w of nagashi)
    for (const p of SEATS)
      if (p !== w) {
        const amount = p === s.dealer || w === s.dealer ? 4000 : 2000;
        s.scores[p] -= amount;
        s.scores[w] += amount;
      }
  if (!nagashi.length && n && n < 4)
    for (const p of SEATS) s.scores[p] += tenpai[p] ? 3000 / n : -3000 / (4 - n);
  end(s, { type: "exhaustive", tenpai, nagashi });
}
function responsibility(h: Hand) {
  let dragons = 0,
    winds = 0;
  for (const m of h.melds) {
    const k = kind(m.tiles[0]!);
    if (k >= 31 ? ++dragons === 3 : k >= 27 && ++winds === 4) return m.from;
  }
  return null;
}
function win(s: State, winners: Seat[]) {
  const from = s.response?.from ?? null,
    tile = s.response?.tile ?? s.drawn!.tile;
  const wins: WinRecord[] = [];
  for (const winner of winners) {
    const { value: v, uraIndicators } = value(s, winner, tile);
    if (!v.ok) throw Error("Invalid win");
    const h = hand(s, winner),
      pao = responsibility(h);
    const payments: Scores = [0, 0, 0, 0],
      honba = wins.length ? 0 : s.setup.honba;
    const liable = pao === null ? 0 : total(v) / v.yakuman;
    if (pao !== null) payments[pao] -= honba * 300 + (from === null ? liable : liable / 2);
    if ("ron" in v.points)
      payments[from!] -= v.points.ron - liable / 2 + (pao === null ? honba * 300 : 0);
    else
      for (const p of SEATS)
        if (p !== winner) {
          const amount = p === s.dealer ? v.points.fromDealer! : v.points.fromNonDealer;
          payments[p] -=
            amount - (liable ? amount / v.yakuman : 0) + (pao === null ? honba * 100 : 0);
        }
    payments[winner] = 1000 * s.deposits - payments.reduce((a, b) => a + b, 0);
    s.deposits = 0;
    for (const p of SEATS) s.scores[p] += payments[p];
    wins.push({ winner, from, tile, hand: h, value: v, uraIndicators, pao, payments });
  }
  end(s, { type: "win", wins });
}
function offer(s: State, player: Seat, legal: Action[]) {
  s.pending.push({ player, legal });
  s.ids[player]!++;
}
function reveal(s: State, events: Event[]) {
  const tile = s.setup.wall[126 + s.dora.length]!;
  s.dora.push(tile);
  events.push({ type: "indicator", tile });
}
function interrupt(s: State) {
  for (const v of s.players) v.riichi.ippatsu = false;
}
function remove(ts: string[], tile: string) {
  const result = ts.slice();
  result.splice(result.indexOf(tile), 1);
  return result;
}
function draw(s: State, p: Seat, events: Event[], kan?: Meld["type"]) {
  s.turn = p;
  if (kan) {
    interrupt(s);
    while (s.dora.length <= s.kans + Number(kan === "ankan")) reveal(s, events);
    updateWaits(s, p);
  }
  const tile = s.setup.wall[kan ? 122 + s.kans++ : s.cursor++]!;
  s.drawn = { tile, from: kan ? "rinshan" : "wall" };
  events.push({ type: "draw", player: p, drawn: s.drawn });
  const h = hand(s, p),
    tiles = h.concealed.concat(tile),
    c = counts(tiles);
  const locked = s.players[p].riichi.status === "accepted";
  const legal: Action[] = [];
  if (s.waiting[p]!.includes(kind(tile)) && value(s, p, tile).value.ok)
    legal.push({ type: "tsumo" });
  if (first(s, p) && c.filter((n, k) => n && outside(k)).length >= 9)
    legal.push({ type: "kyuushu" });
  if (remaining(s) && s.kans < 4) {
    for (const [k, n] of c.entries())
      if (n === 4) {
        if (locked) {
          if (kind(tile) !== k) continue;
          const after = waits({
            concealed: tiles.filter((t) => kind(t) !== k),
            melds: [...h.melds, ankan(tiles, k)],
          });
          if (after.join() !== s.waiting[p]!.join()) continue;
        }
        legal.push({ type: "ankan", kind: k });
      }
    if (!locked)
      for (const t of new Set(tiles))
        if (h.melds.some((m) => m.type === "pon" && kind(m.tiles[0]!) === kind(t)))
          legal.push({ type: "kakan", tile: t });
  }
  const canDeclare =
    !locked && remaining(s) >= 4 && s.scores[p] >= 1000 && h.melds.every((m) => m.type === "ankan");
  function discard(t: string, tsumogiri: boolean) {
    legal.push({ type: "discard", tile: t, tsumogiri, riichi: false });
    if (
      canDeclare &&
      (tsumogiri ? s.waiting[p]! : waits({ ...h, concealed: remove(tiles, t) })).length
    )
      legal.push({ type: "discard", tile: t, tsumogiri, riichi: true });
  }
  discard(tile, true);
  if (!locked) for (const t of new Set(h.concealed)) discard(t, false);
  offer(s, p, legal);
}
function ankan(tiles: string[], k: number): Meld {
  return {
    type: "ankan",
    tiles: sort(tiles.filter((t) => kind(t) === k)),
    calledTile: null,
    from: null,
    seq: null,
  };
}
type Call = Extract<Action, { type: "chi" | "pon" }>;
function afterCall(ts: string[], tile: string, a: Call) {
  const [l, r] = a.use.map(kind) as [number, number],
    k = kind(tile);
  const forbidden = [k];
  if (a.type === "chi" && r - l === 1) {
    const other = l > k ? r + 1 : l - 1;
    if (Math.floor(other / 9) === Math.floor(k / 9)) forbidden.push(other);
  }
  const rest = remove(remove(ts, a.use[0]), a.use[1]);
  const legal: Action[] = [];
  for (const t of new Set(rest))
    if (!forbidden.includes(kind(t)))
      legal.push({ type: "discard", tile: t, tsumogiri: false, riichi: false });
  return { rest, legal };
}
function responses(s: State, p: Seat, r: Response) {
  const k = kind(r.tile),
    legal: Action[] = [];
  if (
    s.waiting[p]!.includes(k) &&
    !Object.values(s.furiten[p]!).some(Boolean) &&
    value(s, p, r.tile).value.ok
  )
    legal.push({ type: "ron" });
  if (r.kind === "discard" && remaining(s) && s.players[p].riichi.status === "none") {
    const ts = s.hands[p]!,
      same = ts.filter((t) => kind(t) === k);
    if (same.length === 3 && s.kans < 4) legal.push({ type: "minkan" });
    const chi = p === rotate(r.from) && k < 27;
    if (same.length >= 2 || chi) {
      const options = chi
        ? ts.filter(
            (t) => Math.floor(kind(t) / 9) === Math.floor(k / 9) && Math.abs(kind(t) - k) <= 2,
          )
        : same;
      for (const [i, t] of options.entries()) {
        if (t === options[i - 1]) continue;
        for (let j = i + 1; j < options.length; j++) {
          const u = options[j]!;
          if (j > i + 1 && u === options[j - 1]) continue;
          const a = kind(t),
            b = kind(u);
          const pon = a === k && b === k;
          if (
            !pon &&
            (!chi || a === b || a === k || b === k || Math.max(k, b) - Math.min(k, a) !== 2)
          )
            continue;
          const call: Call = { type: pon ? "pon" : "chi", use: [t, u] };
          if (afterCall(ts, r.tile, call).legal.length) legal.push(call);
        }
      }
    }
  }
  if (legal.length) offer(s, p, [...legal, { type: "pass" }]);
}
function resolve(s: State, events: Event[]) {
  const r = s.response!,
    { from, tile } = r,
    k = kind(tile);
  const order = [rotate(from), rotate(from, 2), rotate(from, 3)];
  const answers = s.answers;
  s.answers = {};
  const winners = order.filter((p) => answers[p]?.type === "ron");
  for (const p of order)
    if (!winners.includes(p) && s.waiting[p]!.includes(k)) {
      if (s.players[p].riichi.status === "accepted") s.furiten[p]!.riichi = true;
      else s.furiten[p]!.temporary = true;
    }
  if (winners.length === 3) return end(s, { type: "abort", reason: "sanchahou" });
  if (winners.length) return win(s, winners);
  s.response = null;
  const v = s.players[from];
  if (r.kind === "kakan") {
    const m = v.melds.find((m) => m.type === "pon" && kind(m.tiles[0]!) === k)!;
    m.type = "kakan";
    m.seq = r.seq;
    m.tiles = sort(m.tiles.concat(tile));
    return draw(s, from, events, "kakan");
  }
  if (v.riichi.status === "declared") {
    v.riichi.status = "accepted";
    v.riichi.ippatsu = true;
    s.scores[from] -= 1000;
    s.deposits++;
    if (s.players.every((v) => v.riichi.status === "accepted"))
      return end(s, { type: "abort", reason: "suuchaRiichi" });
  }
  if (s.kans === 4 && s.players.filter((v) => v.melds.some((m) => m.tiles.length === 4)).length > 1)
    return end(s, { type: "abort", reason: "suukansanra" });
  const caller =
    order.find((p) => answers[p]?.type === "pon" || answers[p]?.type === "minkan") ??
    order.find((p) => answers[p]?.type === "chi");
  if (caller !== undefined) {
    const a = answers[caller]!;
    if (a.type !== "minkan" && a.type !== "pon" && a.type !== "chi") throw Error("Invalid call");
    interrupt(s);
    s.turn = caller;
    v.river[v.river.length - 1] = { ...v.river.at(-1)!, calledBy: caller };
    const ts = s.hands[caller]!;
    const use = a.type === "minkan" ? ts.filter((t) => kind(t) === k) : a.use;
    s.players[caller].melds.push({
      type: a.type,
      from,
      calledTile: tile,
      tiles: sort(use.concat(tile)),
      seq: null,
    });
    if (a.type === "minkan") {
      s.hands[caller] = ts.filter((t) => kind(t) !== k);
      return draw(s, caller, events, a.type);
    }
    const { rest, legal } = afterCall(ts, tile, a);
    s.hands[caller] = rest;
    offer(s, caller, legal);
    return;
  }
  if (
    k >= 27 &&
    k < 31 &&
    s.players.every((v) => !v.melds.length && v.river.length === 1 && v.river[0]!.tile === tile)
  )
    return end(s, { type: "abort", reason: "suufonrenda" });
  if (!remaining(s)) return exhaustive(s);
  draw(s, rotate(from), events);
}
function act(s: State, p: Seat, a: Action, events: Event[]) {
  s.pending = s.pending.filter((d) => d.player !== p);
  if (s.response) {
    s.answers[p] = a;
    if (!s.pending.length) resolve(s, events);
    return;
  }
  if (a.type === "tsumo") return win(s, [p]);
  if (a.type === "kyuushu") return end(s, { type: "abort", reason: "kyuushu" });
  const v = s.players[p],
    ts = s.hands[p]!;
  if (s.drawn) ts.push(s.drawn.tile);
  if (a.type === "ankan") {
    v.melds.push(ankan(ts, a.kind));
    s.hands[p] = sort(ts.filter((t) => kind(t) !== a.kind));
    return draw(s, p, events, "ankan");
  }
  if (a.type !== "discard" && a.type !== "kakan") throw Error("Invalid turn");
  const tile = a.tile,
    seq = s.seq++;
  s.hands[p] = sort(remove(ts, tile));
  if (a.type === "discard") {
    if (s.drawn) s.furiten[p]!.temporary = false;
    if (s.dora.length <= s.kans) reveal(s, events);
    v.riichi.ippatsu = false;
    if (a.riichi) v.riichi = { status: "declared", double: first(s, p), ippatsu: false };
    v.river.push({ tile, seq, tsumogiri: a.tsumogiri, riichi: a.riichi, calledBy: null });
    updateWaits(s, p);
  }
  s.drawn = null;
  s.response = { from: p, kind: a.type, tile, seq };
  for (let i = 1; i <= 3; i++) responses(s, rotate(p, i), s.response);
  if (!s.pending.length) resolve(s, events);
}
export function createRound(input: RoundSetup) {
  const setup = structuredClone(input),
    { wall, scores, deposits } = setup;
  if (
    wall.length !== 136 ||
    [...wall].sort().some((tile, i) => tile !== SORTED_WALL[i]) ||
    scores.length !== 4 ||
    scores.reduce((a, b) => a + b, 1000 * deposits) !== 100000
  )
    throw Error("Invalid setup");
  const dealer = (setup.roundNumber - 1) as Seat;
  const hands = SEATS.map((p) => {
    const start = 13 * rotate(p, -dealer);
    return sort(wall.slice(start, start + 13));
  });
  const players = SEATS.map(
    (): PublicPlayer => ({
      river: [],
      melds: [],
      riichi: { status: "none", double: false, ippatsu: false },
    }),
  ) as State["players"];
  const state: State = {
    setup,
    dealer,
    hands,
    players,
    scores: [...scores],
    deposits,
    turn: dealer,
    drawn: null,
    response: null,
    seq: 0,
    pending: [],
    answers: {},
    ids: [-1, -1, -1, -1],
    cursor: 52,
    kans: 0,
    dora: [],
    result: null,
    waiting: [],
    furiten: SEATS.map(() => ({ discard: false, temporary: false, riichi: false })),
  };
  for (const p of SEATS) updateWaits(state, p);
  const events: Event[] = [{ type: "start", setup: input }];
  reveal(state, events);
  draw(state, dealer, events);
  return { state, events };
}
function same(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (
    !a ||
    !b ||
    typeof a !== "object" ||
    typeof b !== "object" ||
    Array.isArray(a) !== Array.isArray(b)
  )
    return false;
  return (
    Object.keys(a).length === Object.keys(b).length &&
    Object.entries(a).every(([k, v]) => Object.hasOwn(b, k) && same(v, Reflect.get(b, k)))
  );
}
function submit(state: State, player: Seat, input: Action, events: Event[]) {
  const action = state.pending.find((d) => d.player === player)?.legal.find((a) => same(a, input));
  if (!action) throw Error("Illegal action");
  events.push({ type: "action", player, action });
  act(state, player, action, events);
}
export function applyAction(previous: State, p: Seat, a: Action) {
  // Wall, past discards and legal actions are immutable across decisions.
  const state: State = {
    ...previous,
    players: previous.players.map((v) => ({
      riichi: { ...v.riichi },
      river: v.river.slice(),
      melds: v.melds.map((m) => ({ ...m })),
    })) as State["players"],
    hands: previous.hands.map((ts) => ts.slice()),
    scores: [...previous.scores],
    furiten: previous.furiten.map((f) => ({ ...f })),
    waiting: previous.waiting.slice(),
    ids: previous.ids.slice(),
    answers: { ...previous.answers },
    dora: previous.dora.slice(),
  };
  const events: Event[] = [];
  submit(state, p, a, events);
  return { state, events };
}
export function replay(events: Event[]) {
  const start = events[0];
  if (start?.type !== "start") throw Error("Missing setup");
  const { state } = createRound(start.setup);
  for (const e of events) if (e.type === "action") submit(state, e.player, e.action, []);
  return state;
}

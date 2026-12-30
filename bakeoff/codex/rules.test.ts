import { test, expect } from "vitest";
import type { Action, Hand, PlayerIndex as Seat, RoundSetup, WinContext } from "../contract/types";
import { core } from "./index";
import { ctx, hand, setup, tiles } from "./fixtures";
import { SEATS } from "./round";
import { kind, counts, WALL } from "./hand";
function game(fixed: Record<number, string>, extra: Partial<RoundSetup> = {}) {
  let { state, events } = core.createRound({ ...setup(fixed), ...extra });
  function view(p: Seat) {
    return core.viewFor(state, p);
  }
  function play(p: Seat, type: Action["type"], tile?: string, riichi = false) {
    const a = view(p).legalActions.find(
      (a) =>
        a.type === type &&
        (a.type !== "discard" || a.riichi === riichi) &&
        (!tile ||
          ("tile" in a && a.tile === tile) ||
          (a.type === "ankan" && a.kind === kind(tile))),
    );
    if (!a) throw Error(JSON.stringify({ p, type, tile, view: view(p) }));
    const step = core.applyAction(state, p, a);
    events.push(...step.events);
    state = step.state;
    expect(core.auditTiles(state).sort()).toEqual([...WALL].sort());
  }
  function pass() {
    while (state.response && state.pending.length) play(state.pending[0]!.player, "pass");
  }
  function drop(p: Seat, tile?: string, riichi = false) {
    play(p, "discard", tile, riichi);
    pass();
  }
  return {
    view,
    play,
    pass,
    drop,
    legal: (p: Seat) => view(p).legalActions.map((a) => a.type),
    result: () => state.result,
    verify: () => expect(core.replay(JSON.parse(JSON.stringify(events)))).toEqual(state),
  };
}
const READY = "123m789m123p55z23s";
const OTHER = "456m456p789p66z23s";
const THIRD = "789m123p456p77z23s";
test("wait values, visible faces and furiten-independent estimates", () => {
  const h = hand(READY);
  expect(core.waits(h)).toEqual([18, 21]);
  const values = core.waitValues(h, [], { ...ctx, riichi: "riichi" });
  expect(values).toMatchObject([
    { tile: "1s", count: 4, ron: { han: 5, fu: 40, points: { ron: 8000 } } },
    { tile: "4s", ron: { han: 1, fu: 40, points: { ron: 1300 } } },
  ]);
  expect(core.waitValues(h, [], ctx)).toMatchObject([
    { ron: { points: { ron: 8000 } } },
    { ron: { ok: false, reason: "noYaku" } },
  ]);
  const f = hand("123m789m123p55z34s");
  expect(core.waitValues(f, tiles("555s"), ctx).map((v) => v.tile)).toEqual(["2s", "0s"]);
  expect(core.ukeire(f, counts(tiles("555s")))).toEqual({
    shanten: 0,
    total: 5,
    tiles: [
      { kind: 19, count: 4 },
      { kind: 22, count: 1 },
    ],
  });
  const dead = hand("1111z234m789s123p");
  expect(core.shanten(dead).min).toBe(0);
  expect(core.waits(dead)).toEqual([]);
});
function score(
  str: string,
  tile: string,
  overrides: Partial<WinContext> = {},
  melds: Hand["melds"] = [],
) {
  const v = core.evaluateWin({ ...hand(str), melds }, tile, { ...ctx, ...overrides });
  if (!v.ok) throw Error(JSON.stringify(v));
  return v;
}
test("fu and limit boundaries", () => {
  const pin = "123m456m789p22p23s";
  expect(score(pin, "1s", { method: "tsumo" })).toMatchObject({
    fu: 20,
    fuItems: [{ id: "base", fu: 20 }],
  });
  expect(score(pin, "1s", { riichi: "riichi", doraIndicators: ["1p"] })).toMatchObject({
    han: 4,
    fu: 30,
    points: { ron: 7700 },
  });
  expect(score("1122m3344p5566s7z", "7z")).toMatchObject({
    fu: 25,
    fuItems: [{ id: "chiitoi", fu: 25 }],
  });
  expect(
    score("234m456p22s34s", "5s", {}, [
      { type: "chi", tiles: tiles("678m"), from: 0, calledTile: "6m", seq: null },
    ]),
  ).toMatchObject({ fu: 30, fuItems: [{ id: "base" }, { id: "openPinfuRon", fu: 10 }] });
  expect(score("123m456m789p11z33s", "3s", { seatWind: 0, riichi: "riichi" }).fuItems).toEqual(
    expect.arrayContaining([
      expect.objectContaining({ id: "pair", fu: 4 }),
      expect.objectContaining({ id: "minko", fu: 2 }),
    ]),
  );
  expect(score("1112223334445z", "5z")).toMatchObject({
    yakuman: 3,
    fu: 0,
    points: { ron: 96000 },
  });
  expect(
    score("1122334455667m", "7m", { riichi: "riichi", doraIndicators: ["1m", "1m"] }),
  ).toMatchObject({ limit: "yakuman", yakuman: 0 });
  expect(
    score("123m456m789p22p34s", "0s", { doraIndicators: ["4s"], uraIndicators: ["4s"] }).dora,
  ).toEqual({ red: 1, dora: 1, ura: 0 });
});
test("ron beats pon and chi even when submitted last", () => {
  const g = game({ 13: "23s", 26: "11s", 39: READY, 52: "1s" });
  g.play(0, "discard", "1s");
  g.play(1, "chi");
  g.play(2, "pon");
  g.play(3, "ron");
  expect(g.result()?.outcome).toMatchObject({ type: "win", wins: [{ winner: 3, from: 0 }] });
  g.verify();
});
test("double ron awards deposits and honba only to the nearer winner", () => {
  const g = game(
    { 13: READY, 26: "123m789m123p66z23s", 52: "1s", 126: "3z" },
    { honba: 2, deposits: 1, scores: [24000, 25000, 25000, 25000] },
  );
  g.play(0, "discard", "1s");
  g.play(2, "ron");
  g.play(1, "ron");
  g.pass();
  expect(g.result()).toMatchObject({ deltas: [-16600, 9600, 8000, 0], deposits: 0, nextHonba: 0 });
});
test("triple ron cancels declaration", () => {
  const g = game({
    0: "123m456m789s11z45s",
    13: READY,
    26: "123m789m123p66z23s",
    39: "123m789m123p77z23s",
    52: "1s",
  });
  g.play(0, "discard", "1s", true);
  for (const p of [1, 2, 3] as const) g.play(p, "ron");
  expect(g.result()).toMatchObject({
    outcome: { reason: "sanchahou" },
    deposits: 0,
    deltas: [0, 0, 0, 0],
  });
});
test("unpaid declaration, low score, accepted double riichi and permanent furiten", () => {
  const f = { 0: OTHER, 13: READY, 52: "1s" };
  const g = game(f);
  g.play(0, "discard", "1s", true);
  g.play(1, "ron");
  g.pass();
  expect(g.result()?.deposits).toBe(0);
  expect(
    game(f, { scores: [900, 49100, 25000, 25000] })
      .view(0)
      .legalActions.some((a) => a.type === "discard" && a.riichi),
  ).toBe(false);
  const r = game({ 0: READY, 52: "2z1s3z4z6z" });
  r.drop(0, "2z", true);
  expect(r.view(1).players[0].riichi).toEqual({ status: "accepted", double: true, ippatsu: true });
  r.drop(1, "1s");
  expect(r.view(0).furiten.riichi).toBe(true);
  r.drop(2);
  r.drop(3);
  r.drop(0);
  expect(r.view(0).furiten.riichi).toBe(true);
});
test("a missed no-yaku tile blocks ron through the next draw", () => {
  const g = game({ 13: READY, 52: "4s2z" });
  g.drop(0);
  expect(g.view(1).furiten.temporary).toBe(true);
  g.drop(1);
  expect(g.view(1).furiten.temporary).toBe(false);
});
test("called discards count for furiten and kuikae forbids both ends", () => {
  const g = game({ 0: READY, 13: "1234s", 52: "1s" });
  g.play(0, "discard", "1s");
  g.play(1, "chi");
  g.pass();
  expect(g.view(0).furiten.discard).toBe(true);
  expect(g.view(0).players[0].river[0]?.calledBy).toBe(1);
  expect(
    g.view(1).legalActions.some((a) => a.type === "discard" && ["1s", "4s"].includes(a.tile)),
  ).toBe(false);
});
test("red pon variants and delayed minkan indicator", () => {
  const g = game({ 13: "055p", 52: "5p", 122: "9m", 126: "12z" });
  g.play(0, "discard");
  expect(g.legal(1).filter((t) => t === "pon")).toHaveLength(2);
  g.play(1, "minkan");
  g.pass();
  expect(g.view(1)).toMatchObject({
    drawn: { tile: "9m", from: "rinshan" },
    wallCount: 68,
    doraIndicators: ["1z"],
  });
  g.drop(1);
  expect(g.view(1).doraIndicators).toEqual(["1z", "2z"]);
});
test("no robbing ankan for kokushi, consecutive kans reveal immediately", () => {
  const g = game({ 0: "111m8888s", 13: "99m19p19s1234567z", 52: "1m", 122: "23p", 126: "123z" });
  g.play(0, "ankan", "1m");
  g.play(0, "ankan", "8s");
  expect(g.view(0)).toMatchObject({ doraIndicators: ["1z", "2z", "3z"], wallCount: 67 });
});
test("nine terminals and four winds", () => {
  const g = game({ 0: "19m19p19s1234567z" });
  g.play(0, "kyuushu");
  expect(g.result()?.outcome).toEqual({ type: "abort", reason: "kyuushu" });
  const r = game({ 52: "1111z" });
  for (const p of SEATS) r.drop(p);
  expect(r.result()?.outcome).toEqual({ type: "abort", reason: "suufonrenda" });
});
test("added kan can be robbed during ippatsu, or pass and delay the indicator", () => {
  function prepare() {
    const g = game({
      13: "05m",
      26: "34m123p789p456s11z",
      52: "5m2z3z4z5m",
      122: "8p",
      126: "67z",
    });
    g.play(0, "discard");
    g.play(1, "pon");
    g.pass();
    const drop = g.view(1).hand.concealed.find((t) => !["5m", "2m"].includes(t))!;
    g.drop(1, drop);
    g.drop(2, "2z", true);
    g.drop(3);
    g.drop(0);
    g.play(1, "kakan", "5m");
    expect(g.view(2).respondingTo).toMatchObject({ kind: "kakan", seq: 5 });
    return g;
  }
  const g = prepare();
  g.play(2, "ron");
  g.pass();
  const out = g.result()?.outcome;
  if (out?.type !== "win") throw Error("missing ron");
  expect(out.wins[0]!.value.yaku.map((y) => y.id)).toEqual(
    expect.arrayContaining(["ippatsu", "chankan"]),
  );
  const r = prepare();
  r.pass();
  expect(r.view(1).doraIndicators).toEqual(["6z"]);
  expect(r.view(1).players[2].riichi.ippatsu).toBe(false);
  expect(r.view(2).furiten.riichi).toBe(true);
  r.drop(1);
  expect(r.view(1).doraIndicators).toEqual(["6z", "7z"]);
});
test("riichi permits only the drawn fourth copy with identical waits", () => {
  function kans(str: string, tile: string) {
    const g = game({ 0: str, 52: "1z2z3z4z" + tile });
    g.drop(0, "1z", true);
    for (const p of [1, 2, 3] as const) g.drop(p);
    return g.view(0).legalActions.filter((a) => a.type === "ankan");
  }
  expect(kans("111222333m456p7s", "1m")).toEqual([{ type: "ankan", kind: 0 }]);
  expect(kans("111m456p789s11p45s", "1m")).toEqual([{ type: "ankan", kind: 0 }]);
  expect(kans("1112345678999m", "1m")).toEqual([]);
  expect(kans("111123m456p789s1p", "8m")).toEqual([]);
});
test("four kans by two players abort after discard", () => {
  const g = game({ 0: "1111m2222m", 13: "3333p4444p", 52: "12z", 122: "3456z" });
  for (const p of [0, 1] as const) {
    g.play(p, "ankan");
    g.play(p, "ankan");
    expect(g.result()).toBeNull();
    g.drop(p);
  }
  expect(g.result()?.outcome).toEqual({ type: "abort", reason: "suukansanra" });
});
test("four accepted riichi carry all four sticks", () => {
  const g = game({ 0: READY, 13: OTHER, 26: THIRD, 39: "123m456m789s11z45s", 52: "2341z" });
  for (const p of SEATS) g.drop(p, undefined, true);
  expect(g.result()).toMatchObject({
    outcome: { reason: "suuchaRiichi" },
    deposits: 4,
    deltas: [-1000, -1000, -1000, -1000],
  });
});
for (const winds of [false, true])
  for (const ron of [false, true]) {
    test("responsibility " + (winds ? "winds" : "dragons") + (ron ? " ron" : " tsumo"), () => {
      const draws = winds ? "1234z" : "567z",
        n = winds ? 4 : 3;
      const fixed: Record<number, string> = {
        0: winds ? "11223344z56p789m" : "556677z123m45s22p",
        52: "9p",
      };
      for (const [i, t] of tiles(draws).entries()) fixed[55 + 3 * i] = t;
      fixed[53 + 3 * n + (ron ? 0 : 3)] = winds ? "5p" : "3s";
      const g = game(fixed, { honba: 1 });
      g.drop(0);
      for (let i = 0; i < n; i++) {
        g.drop(1);
        g.drop(2);
        g.play(3, "discard");
        g.play(0, "pon");
        g.pass();
        g.drop(0, tiles(winds ? "789m6p" : "123m")[i]!);
      }
      if (ron) {
        g.play(1, "discard");
        g.play(0, "ron");
        g.pass();
      } else {
        g.drop(1);
        g.drop(2);
        g.drop(3);
        g.play(0, "tsumo");
      }
      expect(g.result()).toMatchObject({
        outcome: {
          wins: [{ pao: 3, payments: ron ? [48300, -24000, 0, -24300] : [48300, 0, 0, -48300] }],
        },
      });
    });
  }
test("formal tenpai and all five noten distributions", () => {
  const ready = ["123m789p456s22z34p", READY, OTHER, THIRD];
  const noten = [
    "147m268p369s1347z",
    "147m268p369s1347z",
    "147m268p369s1347z",
    "147m268p369s1347z",
  ];
  const deltas = [
    [0, 0, 0, 0],
    [3000, -1000, -1000, -1000],
    [1500, 1500, -1500, -1500],
    [1000, 1000, 1000, -3000],
    [0, 0, 0, 0],
  ];
  for (let n = 0; n <= 4; n++) {
    const fixed: Record<number, string> = {};
    for (const p of SEATS) fixed[13 * p] = (p < n ? ready : noten)[p]!;
    const g = game(fixed);
    for (let i = 0; i < 70; i++) g.drop(SEATS[i % 4]!);
    expect(g.result()).toMatchObject({
      outcome: { type: "exhaustive", tenpai: SEATS.map((p) => p < n), nagashi: [] },
      deltas: deltas[n],
      dealerContinues: n > 0,
    });
  }
});
test("nagashi replaces the noten transfer and leaves deposits", () => {
  const fixed: Record<number, string> = { 0: READY };
  tiles("111999m111999p111999s").forEach((t, i) => (fixed[52 + i * 4] = t));
  const g = game(fixed, { honba: 3, deposits: 1, scores: [24000, 25000, 25000, 25000] });
  for (let i = 0; i < 70; i++) g.drop(SEATS[i % 4]!);
  expect(g.result()).toMatchObject({
    outcome: { nagashi: [0] },
    deltas: [12000, -4000, -4000, -4000],
    deposits: 1,
    nextHonba: 4,
  });
});
test("final draw forbids riichi and kan, final discard permits only ron", () => {
  const g = game({ 13: "111s", 26: READY, 121: "1s", 0: OTHER, 39: "4444s", 120: "2z" });
  for (let i = 0; i < 68; i++) g.drop(SEATS[i % 4]!);
  expect(g.view(0).wallCount).toBe(1);
  expect(g.view(0).legalActions.some((a) => a.type === "discard" && a.riichi)).toBe(false);
  g.drop(0);
  expect(g.legal(1)).not.toContain("ankan");
  g.play(1, "discard");
  expect(g.legal(2)).toContain("ron");
  for (const p of SEATS) expect(g.legal(p).every((t) => t === "ron" || t === "pass")).toBe(true);
});
test("a call discard does not reset temporary furiten", () => {
  const g = game({ 13: READY, 52: "1s" });
  g.play(0, "discard");
  g.play(1, "chi");
  g.pass();
  expect(g.view(1).furiten.temporary).toBe(true);
  g.drop(1);
  expect(g.view(1).furiten.temporary).toBe(true);
});
test("minkan followed by ankan exposes both indicators before the second rinshan", () => {
  const g = game({ 13: "111m2222p", 52: "1m", 122: "34s", 126: "123z" });
  g.play(0, "discard");
  g.play(1, "minkan");
  g.pass();
  g.play(1, "ankan", "2p");
  expect(g.view(1)).toMatchObject({
    drawn: { tile: "4s", from: "rinshan" },
    doraIndicators: ["1z", "2z", "3z"],
  });
});
test("a delayed indicator stays hidden on a rinshan win", () => {
  const g = game({ 13: "111m456p789s22z34s", 52: "1m", 122: "2s", 126: "31s" });
  g.play(0, "discard");
  g.play(1, "minkan");
  g.pass();
  g.play(1, "tsumo");
  expect(g.result()?.outcome).toMatchObject({
    wins: [{ value: { dora: { dora: 1 }, yaku: [{ id: "rinshan" }] } }],
  });
});

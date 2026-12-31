import { core } from "@core";
import type { Hand, Meld, PlayerIndex, RoundResult, RoundSetup, TileFace, WinContext, WinRecord } from "@contract";
import { describe, expect, it } from "vitest";
import { countKinds, isMenzen, isYaochu, kindOf } from "../advisor/tiles";
import {
  CLOSED_HAN, LIMITS, changeOf, doraTilesOf, fuItemOf, fuStepsOf, handPoints, incomeOf, nagashiChanges, notenSharesOf, payersOf, pointStepsOf,
  type FuLine, type Seating,
} from "./settlement";

const TILES = Array.from({ length: 136 }, (_, i) => {
  const number = (Math.floor(i / 4) % 9) + 1;
  return (number === 5 && i % 4 === 0 && i < 108 ? 0 : number) + "mpsz"[Math.floor(i / 36)]!;
});

function randomOf(seed: number) {
  let value = seed;
  return () => (value = (Math.imul(value, 1664525) + 1013904223) >>> 0) / 2 ** 32;
}

function shuffled(tiles: TileFace[], next: () => number): TileFace[] {
  const wall = [...tiles];
  for (let i = wall.length - 1; i > 0; i--) {
    const j = Math.floor(next() * (i + 1));
    [wall[i], wall[j]] = [wall[j]!, wall[i]!];
  }
  return wall;
}

function play(seed: number, stakes: Omit<RoundSetup, "wall">) {
  const wall = shuffled(TILES, randomOf(seed));
  let { state } = core.createRound({ wall, ...stakes });
  let result: RoundResult | null = null;
  while (!(result = core.resultOf(state))) {
    const { player } = core.pendingDecisions(state)[0]!;
    state = core.applyAction(state, player, core.simpleCpu(core.viewFor(state, player))).state;
  }
  return { result, view: core.viewFor(state, 0) };
}

type ContextInput = { method: WinContext["method"]; winner: PlayerIndex; seating: Seating; indicators?: TileFace[]; isRiichi?: boolean };

function contextOf({ method, winner, seating, indicators = [], isRiichi = false }: ContextInput): WinContext {
  return {
    method, seatWind: ((winner - seating.dealer + 4) % 4) as WinContext["seatWind"], roundWind: seating.roundWind,
    riichi: isRiichi ? "riichi" : "none", ippatsu: false, rinshan: false, chankan: false, lastTile: false, firstTurn: false,
    doraIndicators: indicators, uraIndicators: isRiichi ? indicators : [],
  };
}

/** 完成形から逆に作る。役のない手や、同じ牌を5枚使う手はnull */
function randomWin(next: () => number): { win: WinRecord; seating: Seating } | null {
  const pick = (size: number) => Math.floor(next() * size);
  const pool = shuffled(TILES, next);
  const take = (kinds: number[]) => kinds.map((kind) => pool.splice(pool.findIndex((face) => kindOf(face) === kind), 1)[0]!);
  const isAvailable = (kinds: number[]) => countKinds(pool).every((left, kind) => left >= kinds.filter((used) => used === kind).length);
  // 染め手や字牌の多い手も出るように、使う牌の範囲を手ごとに変える
  const start = next() < 0.5 ? 0 : 9 * pick(4);
  const span = start === 0 && next() < 0.7 ? 34 : 34 - start;
  const anyKind = () => start + pick(span);
  const concealed: TileFace[] = [];
  const melds: Meld[] = [];
  const openRate = next() < 0.5 ? 0 : 0.5;
  const isPairs = next() < 0.05;
  const runRate = next();
  for (let i = 0; i < (isPairs ? 7 : 4); i++) {
    const kind = anyKind();
    const isRun = !isPairs && next() < runRate && kind < 27 && kind % 9 < 7;
    const isQuad = !isPairs && !isRun && next() < 0.2;
    const kinds = isRun ? [kind, kind + 1, kind + 2] : new Array<number>(isPairs ? 2 : isQuad ? 4 : 3).fill(kind);
    if (!isAvailable(kinds)) return null;
    const tiles = take(kinds);
    if (isQuad && next() < 0.5) melds.push({ type: "ankan", tiles, calledTile: null, from: null, seq: null });
    else if (isQuad || (!isPairs && next() < openRate)) melds.push({ type: isRun ? "chi" : isQuad ? "minkan" : "pon", tiles, calledTile: tiles[0]!, from: 0, seq: null });
    else concealed.push(...tiles);
  }
  if (!isPairs) {
    const kind = anyKind();
    if (!isAvailable([kind, kind])) return null;
    concealed.push(...take([kind, kind]));
  }
  const [tile] = concealed.splice(pick(concealed.length), 1);
  const hand: Hand = { concealed, melds };
  const winner = pick(4) as PlayerIndex;
  const seating: Seating = { dealer: pick(4) as PlayerIndex, roundWind: next() < 0.5 ? 0 : 1 };
  const method = next() < 0.5 ? "ron" : "tsumo";
  const isRiichi = isMenzen(hand) && next() < 0.5;
  const value = core.evaluateWin(hand, tile!, contextOf({ method, winner, seating, indicators: pool.slice(0, 1 + pick(3)), isRiichi }));
  if (!value.ok) return null;
  const from = method === "ron" ? (((winner + 1) % 4) as PlayerIndex) : null;
  return { win: { winner, from, tile: tile!, hand, value, uraIndicators: [], pao: null, payments: [0, 0, 0, 0] }, seating };
}

const ROUNDS = 60;
const HANDS = 4000;
const seen: Record<string, number> = {};
const count = (name: string) => (seen[name] = (seen[name] ?? 0) + 1);

/** 刻子の行の文は「基本2符→槓子で4倍→么九牌で2倍→暗で2倍」 */
function checkLine(line: FuLine, win: WinRecord, { dealer, roundWind }: Seating) {
  const winKind = kindOf(win.tile);
  if (line.type === "set") {
    const kinds = line.tiles.map(kindOf);
    expect(new Set(kinds).size).toBe(1);
    expect(line.tiles.length).toBe(line.isQuad ? 4 : 3);
    expect(line.isYaochu).toBe(isYaochu(kinds[0]!));
    const factors = [line.isQuad ? 4 : 1, line.isYaochu ? 2 : 1, line.isClosed ? 2 : 1];
    expect(factors.reduce((a, b) => a * b, 2)).toBe(line.fu);
    const meld = win.hand.melds.find(({ tiles, type }) => type !== "chi" && kindOf(tiles[0]!) === kinds[0]);
    if (line.isRonFinish) expect([kinds[0], win.from !== null, line.isClosed, meld]).toEqual([winKind, true, false, undefined]);
    else expect(line.isClosed).toBe(meld ? meld.type === "ankan" : true);
  }
  if (line.type === "pair") {
    const kind = kindOf(line.tiles[0]!);
    expect(kindOf(line.tiles[1]!)).toBe(kind);
    expect(line.fu).toBe(line.roles.length * 2);
    expect(line.roles.includes("dragon")).toBe(kind >= 31);
    expect(line.roles.includes("round")).toBe(kind === 27 + roundWind);
    expect(line.roles.includes("seat")).toBe(kind === 27 + ((win.winner - dealer + 4) % 4));
  }
  if (line.type === "wait") {
    const [a, b] = line.tiles.map(kindOf);
    if (line.wait === "tanki") expect([a, b]).toEqual([winKind, undefined]);
    else if (line.wait === "shanpon") expect([a, b]).toEqual([winKind, winKind]);
    else if (line.wait === "kanchan") expect([a, b]).toEqual([winKind - 1, winKind + 1]);
    else {
      expect(b).toBe(a! + 1);
      const isEdge = a! % 9 === 0 || b! % 9 === 8;
      expect(line.wait).toBe(isEdge ? "penchan" : "ryanmen");
      expect([a! - 1, b! + 1]).toContain(winKind);
    }
    count(line.wait);
  }
  if (line.type === "runs") for (const run of line.runs) expect(run.map((face) => kindOf(face) - kindOf(run[0]!))).toEqual([0, 1, 2]);
  if (line.type === "pinfuTsumo") expect(win.value.yaku.map(({ id }) => id)).toEqual(expect.arrayContaining(["pinfu", "menzenTsumo"]));
  count(line.type);
}

/** 解説の文と式のもとになる値を、結果の値と突き合わせる */
function checkWin(win: WinRecord, seating: Seating) {
  const { value, hand, tile } = win;
  const dora = value.dora.dora + value.dora.red + value.dora.ura;
  if (value.yakuman === 0) expect(value.yaku.reduce((sum, { han }) => sum + han, dora)).toBe(value.han);
  else expect(value.yaku.length).toBe(value.yakuman);
  for (const { id, han } of value.yaku) {
    const closed = CLOSED_HAN[id];
    if (closed) expect(han).toBe(closed - (isMenzen(hand) ? 0 : 1));
    count(id);
  }

  const steps = fuStepsOf(win, seating);
  expect(steps === null).toBe(value.yakuman > 0);
  if (steps) {
    expect(steps.fu).toBe(value.fu);
    expect(steps.sum).toBe(value.fuItems.reduce((sum, { fu }) => sum + fu, 0));
    expect(steps.lines.flatMap((line) => fuItemOf(line)?.id ?? []).sort()).toEqual(value.fuItems.map(({ id }) => id).sort());
    for (const line of steps.lines) checkLine(line, win, seating);
    if (steps.lines[0]!.type !== "chiitoi") {
      const faces = steps.lines.flatMap((line) => line.type === "runs" ? line.runs.flat() : line.type === "set" || line.type === "pair" ? line.tiles : []);
      expect(faces.sort()).toEqual([...hand.concealed, tile, ...hand.melds.flatMap(({ tiles }) => tiles)].sort());
    }
  }

  const points = pointStepsOf(win, seating);
  expect(points.limit).toBe(value.limit);
  expect(points.total).toBe(handPoints(value.points));
  const [first, second] = points.shares;
  if (win.from !== null) expect(value.points).toEqual({ ron: first!.points });
  else expect(value.points).toEqual({ fromNonDealer: first!.points, fromDealer: second?.points ?? null });
  // 「ロンではその合計を一人で払う」という説明
  if (win.from !== null) expect(first!.times).toBe(win.winner === seating.dealer ? 2 + 2 + 2 : 1 + 1 + 2);
  if (points.product === null) {
    const tier = LIMITS.find(({ id }) => id === value.limit)!;
    if (value.yakuman === 0) expect(value.han >= tier.minHan && value.han <= (tier.maxHan ?? Infinity)).toBe(true);
    expect(points.base).toBe(tier.base * (value.yakuman || 1));
  }
  count(value.limit ?? "満貫未満");
  if (points.product === 1920) count("基本点1920");
}

it("点数の行に並べるドラの牌は、手の中の実物で、数え方はエンジンと合う", () => {
  let checked = 0;
  for (let seed = 1; seed <= ROUNDS; seed++) {
    const { result: { outcome }, view: { doraIndicators } } = play(seed, { honba: 0, deposits: 0, scores: [25000, 25000, 25000, 25000], roundWind: 0, roundNumber: 1 });
    if (outcome.type !== "win") continue;
    for (const win of outcome.wins) {
      const tiles = doraTilesOf(win, doraIndicators);
      const isUnique = (faces: TileFace[]) => new Set(faces.map(kindOf)).size === faces.length;
      expect(tiles.red.length).toBe(win.value.dora.red);
      if (isUnique(doraIndicators)) expect(tiles.dora.length).toBe(win.value.dora.dora);
      if (isUnique(win.uraIndicators)) expect(tiles.ura.length).toBe(win.value.dora.ura);
      checked += tiles.dora.length + tiles.ura.length + tiles.red.length;
    }
  }
  expect(checked).toBeGreaterThan(0);
});

describe("点数の解説", () => {
  it("実際に打った局の点数移動を過不足なく説明できる", () => {
    let winCount = 0;
    for (let seed = 1; seed <= ROUNDS; seed++) {
      const roundWind = seed % 5 === 0 ? 1 : 0;
      const roundNumber = ((seed % 4) + 1) as RoundSetup["roundNumber"];
      const { result, view } = play(seed, { honba: 2, deposits: 3, scores: [22000, 25000, 25000, 25000], roundWind, roundNumber });
      const sticks = view.players.map<number>(({ riichi }) => (riichi.status === "accepted" ? 1000 : 0));
      const seating = { dealer: view.dealer, roundWind } as const;
      const { outcome } = result;
      if (outcome.type === "exhaustive") {
        const shares = notenSharesOf(outcome.tenpai);
        const changes = outcome.nagashi.length > 0
          ? nagashiChanges(outcome.nagashi, view.dealer)
          : outcome.tenpai.map((isTenpai) => (shares ? (isTenpai ? shares.income : 0 - shares.payment) : 0));
        expect(result.deltas).toEqual(changes.map((change, i) => change - sticks[i]!));
        count("流局");
      }
      if (outcome.type !== "win") continue;
      const { wins } = outcome;
      if (wins.length > 1) count("ダブロン");
      const incomes = wins.map(incomeOf);
      expect(incomes.map(({ honba }) => honba)).toEqual(wins.map((_, i) => (i === 0 ? 600 : 0)));
      expect(incomes.reduce((sum, { deposits }) => sum + deposits, 0)).toBe(3000 + sticks.reduce((a, b) => a + b, 0));
      expect(result.deltas).toEqual(sticks.map((stick, i) => wins.reduce((sum, { payments }) => sum + payments[i]!, 0) - stick));
      for (const win of wins) {
        winCount++;
        checkWin(win, seating);
        const paid = [0, 0, 0, 0];
        for (const { player, hand, honba } of payersOf(win, seating)) paid[player] = hand + honba;
        expect(paid).toEqual(win.payments.map((payment, i) => (i === win.winner ? 0 : 0 - payment)));
        expect(changeOf(win, wins, sticks[win.winner]! > 0).delta).toBe(result.deltas[win.winner]);
      }
    }
    expect(winCount).toBeGreaterThan(ROUNDS / 3);
  }, 60_000);

  it("CPUがあまり作らない形も、符と点数を説明できる", () => {
    const next = randomOf(20261230);
    let winCount = 0;
    while (winCount < HANDS) {
      const made = randomWin(next);
      if (!made) continue;
      winCount++;
      checkWin(made.win, made.seating);
    }
    for (const name of ["ryanmen", "kanchan", "penchan", "tanki", "shanpon", "chiitoi", "openPinfuRon", "pinfuTsumo", "基本点1920", ...LIMITS.map(({ id }) => id)]) {
      expect(seen[name], name).toBeGreaterThan(0);
    }
  }, 60_000);

  it.each([
    // 子の2倍役満64000点のうち、パオが負うのは大三元の32000点。ロンでは放銃者と半分ずつ
    { method: "ron", from: 0, payments: [-48000, 64600, -16600, 0] },
    { method: "tsumo", from: null, payments: [-16000, 64600, -40600, -8000] },
  ] as const)("パオは大三元の分だけを負う（$method）", ({ method, from, payments }) => {
    const melds = ["5z", "6z", "7z"].map((face): Meld => ({ type: "pon", tiles: [face, face, face], calledTile: face, from: 2, seq: null }));
    const hand: Hand = { concealed: ["2z", "2z", "3z", "3z"], melds };
    const seating = { dealer: 0, roundWind: 0 } as const;
    const value = core.evaluateWin(hand, "3z", contextOf({ method, winner: 1, seating }));
    if (!value.ok) throw new Error(value.reason);
    const win: WinRecord = { winner: 1, from, tile: "3z", hand, value, uraIndicators: [], pao: 2, payments: [...payments] };
    const paid = [0, 64600, 0, 0];
    for (const { player, hand, honba } of payersOf(win, seating)) paid[player] = 0 - hand - honba;
    expect(paid).toEqual(payments);
  });
});

import type { PlayerIndex, RoundResult, WinRecord, WinValue } from "../contract/types.ts";
import { YAKUMAN_BASE, type Points, pointsOf } from "./points.ts";
import { waits } from "./shape.ts";
import {
  type PerPlayer, RIICHI_STICK, type RoundState, handOf, perPlayer, playerAfter, uraIndicatorsOf, winContextOf,
} from "./state.ts";
import { PLAYERS, isDragon, isWind, isYaochu, kindOf } from "./tiles.ts";
import { evaluateWin } from "./win.ts";

type AbortReason = Extract<RoundResult["outcome"], { type: "abort" }>["reason"];

const HONBA_PER_PLAYER = 100;
const HONBA_TOTAL = 300;
const NOTEN_TOTAL = 3000;
const MANGAN_BASE = 2000;

function add(a: PerPlayer<number>, b: PerPlayer<number>): PerPlayer<number> {
  return perPlayer((p) => a[p] + b[p]);
}

/** 대삼원·대사희를 확정시킨 후로를 내준 사람. 마지막 조각이 안깡이면 책임은 없다. */
function paoOf(state: RoundState, winner: PlayerIndex, value: WinValue): PlayerIndex | null {
  const { melds } = state.players[winner];
  const lastFrom = (isTarget: (kind: number) => boolean, size: number) =>
    melds.filter((meld) => meld.type !== "chi" && isTarget(kindOf(meld.tiles[0]!)))[size - 1]?.from ?? null;
  if (value.yaku.some(({ id }) => id === "daisangen")) return lastFrom(isDragon, 3);
  if (value.yaku.some(({ id }) => id === "daisuushi")) return lastFrom(isWind, 4);
  return null;
}

/** 각자 낼 점수. 화료한 사람은 0 */
function charges(points: Points, winner: PlayerIndex, from: PlayerIndex | null, dealer: PlayerIndex): PerPlayer<number> {
  return perPlayer((p) => {
    if (p === winner) return 0;
    if ("ron" in points) return p === from ? points.ron : 0;
    return p === dealer && points.fromDealer !== null ? points.fromDealer : points.fromNonDealer;
  });
}

function paoCharges(
  value: WinValue, winner: PlayerIndex, from: PlayerIndex | null, pao: PlayerIndex, dealer: PlayerIndex,
): PerPlayer<number> {
  const isDealer = winner === dealer;
  const others = pointsOf(YAKUMAN_BASE * (value.yakuman - 1), isDealer, from === null ? "tsumo" : "ron");
  const full = (pointsOf(YAKUMAN_BASE, isDealer, "ron") as { ron: number }).ron;
  const liable = perPlayer((p) => {
    if (from === null) return p === pao ? full : 0;
    return (p === pao ? full / 2 : 0) + (p === from ? full / 2 : 0);
  });
  return add(charges(others, winner, from, dealer), liable);
}

function winRecord(state: RoundState, winner: PlayerIndex, isFirst: boolean): WinRecord {
  const { phase, dealer } = state;
  const from = phase.type === "response" ? phase.from : null;
  const tile = phase.type === "response" ? phase.tile : state.players[winner].drawn!.tile;
  const hand = handOf(state, winner);
  const value = evaluateWin(hand, tile, winContextOf(state, winner, from === null ? "tsumo" : "ron"));
  if (!value.ok) throw new Error(`화료할 수 없는 손이다: ${value.reason}`);

  const pao = paoOf(state, winner, value);
  const honba = isFirst ? state.setup.honba : 0;
  const base =
    pao === null ? charges(value.points, winner, from, dealer) : paoCharges(value, winner, from, pao, dealer);
  const honbaPayer = pao ?? from;
  const paid = perPlayer((p) => {
    if (p === winner) return 0;
    if (honbaPayer === null) return base[p] + honba * HONBA_PER_PLAYER;
    return base[p] + (p === honbaPayer ? honba * HONBA_TOTAL : 0);
  });
  const income = paid.reduce((sum, points) => sum + points, isFirst ? state.deposits * RIICHI_STICK : 0);
  return {
    winner,
    from,
    tile,
    hand,
    value,
    uraIndicators: state.players[winner].riichi.status === "accepted" ? uraIndicatorsOf(state) : [],
    pao,
    payments: perPlayer((p) => (p === winner ? income : 0 - paid[p])),
  };
}

function resultFor(
  state: RoundState,
  outcome: RoundResult["outcome"],
  payments: PerPlayer<number>,
  { deposits, dealerContinues, nextHonba }: Pick<RoundResult, "deposits" | "dealerContinues" | "nextHonba">,
): RoundResult {
  const scores = add(state.scores, payments);
  const deltas = perPlayer((p) => scores[p] - state.setup.scores[p]);
  return { outcome, deltas, scores, deposits, dealerContinues, nextHonba };
}

export function winResult(state: RoundState, winners: PlayerIndex[]): RoundResult {
  const wins = winners.map((winner, index) => winRecord(state, winner, index === 0));
  const payments = wins.map((win) => win.payments).reduce(add);
  const dealerContinues = winners.includes(state.dealer);
  const nextHonba = dealerContinues ? state.setup.honba + 1 : 0;
  return resultFor(state, { type: "win", wins }, payments, { deposits: 0, dealerContinues, nextHonba });
}

export function abortResult(state: RoundState, reason: AbortReason): RoundResult {
  return resultFor(state, { type: "abort", reason }, [0, 0, 0, 0], {
    deposits: state.deposits,
    dealerContinues: true,
    nextHonba: state.setup.honba + 1,
  });
}

function notenPayments(tenpai: PerPlayer<boolean>): PerPlayer<number> {
  const count = tenpai.filter(Boolean).length;
  if (count === 0 || count === 4) return [0, 0, 0, 0];
  return perPlayer((p) => (tenpai[p] ? NOTEN_TOTAL / count : -NOTEN_TOTAL / (4 - count)));
}

function nagashiPayments(winner: PlayerIndex, dealer: PlayerIndex): PerPlayer<number> {
  const paid = charges(pointsOf(MANGAN_BASE, winner === dealer, "tsumo"), winner, null, dealer);
  const income = paid.reduce((sum, points) => sum + points, 0);
  return perPlayer((p) => (p === winner ? income : -paid[p]));
}

export function exhaustiveResult(state: RoundState): RoundResult {
  const tenpai = perPlayer((p) => waits(handOf(state, p)).length > 0);
  const nagashi = PLAYERS.filter((p) =>
    state.players[p].river.every(({ tile, calledBy }) => calledBy === null && isYaochu(kindOf(tile))),
  );
  const payments =
    nagashi.length > 0
      ? nagashi.map((winner) => nagashiPayments(winner, state.dealer)).reduce(add)
      : notenPayments(tenpai);
  return resultFor(state, { type: "exhaustive", tenpai, nagashi }, payments, {
    deposits: state.deposits,
    dealerContinues: tenpai[state.dealer],
    nextHonba: state.setup.honba + 1,
  });
}

export function ronWinners(from: PlayerIndex, isRon: (player: PlayerIndex) => boolean): PlayerIndex[] {
  return [1, 2, 3].map((steps) => playerAfter(from, steps)).filter(isRon);
}

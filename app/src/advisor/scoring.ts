import type { PlayerIndex, PlayerView, WinValue } from "@contract";
import { CURRENT_ROUND_WEIGHT, FINAL_PLACE_VALUES, FIRST_PLACE_DRIVE, PLACE_VALUES, SCORE_SPREAD } from "./constants";
import { PLAYERS } from "./tiles";
import type { Place, Style } from "./types";

export type Scores = PlayerView["scores"];
export type Points = WinValue["points"];

const RIICHI_STICK = 1000;
const RETURN_SCORE = 30000;

/** 局の点数状況。PlayerViewから必要なものだけを取り出し、条件を変えて評価し直しやすくする */
export type Standing = Pick<PlayerView, "scores" | "dealer" | "honba" | "deposits" | "roundWind" | "roundNumber" | "me">;

export type Settlement = { scores: Scores; endsGame: boolean; roundsLeft: number; isFinal: boolean };

export function tupleOf<T>(create: (player: PlayerIndex) => T): [T, T, T, T] {
  return [create(0), create(1), create(2), create(3)];
}

export function isFinalRound({ roundWind, roundNumber }: Pick<Standing, "roundWind" | "roundNumber">): boolean {
  return roundWind === 1 || roundNumber === 4;
}

export function placeOf(scores: Scores, player: PlayerIndex): Place {
  const above = PLAYERS.filter(
    (p) => scores[p] > scores[player] || (scores[p] === scores[player] && p < player),
  );
  return (above.length + 1) as Place;
}

export function afterRiichi(standing: Standing): Standing {
  const { scores, me, deposits } = standing;
  return {
    ...standing,
    scores: tupleOf((p) => scores[p] - (p === me ? RIICHI_STICK : 0)),
    deposits: deposits + 1,
  };
}

function roundsAfter({ roundWind, roundNumber }: Standing): number {
  return roundWind === 1 ? 0 : 4 - roundNumber;
}

function settle(standing: Standing, scores: Scores, dealerContinues: boolean): Settlement {
  const { dealer, roundWind, roundNumber } = standing;
  const isOver = scores.some((score) => score < 0);
  if (!isFinalRound(standing)) {
    const roundsLeft = roundsAfter(standing) + (dealerContinues ? CURRENT_ROUND_WEIGHT : 0);
    return { scores, endsGame: isOver, roundsLeft, isFinal: false };
  }
  const isLast = roundWind === 1 && roundNumber === 4;
  const hasReturn = scores.some((score) => score >= RETURN_SCORE);
  const endsGame = dealerContinues
    ? scores[dealer] >= RETURN_SCORE && placeOf(scores, dealer) === 1
    : hasReturn || isLast;
  return { scores, endsGame: isOver || endsGame, roundsLeft: 1, isFinal: true };
}

/** 流局。相手三人のうち何人がテンパイかは分からないので、ノーテン罰符は平均で動かす */
export function settleDraw(standing: Standing, { change, isDealerTenpai }: { change: number; isDealerTenpai: boolean }): Settlement {
  return settle(standing, tupleOf((p) => standing.scores[p] + (p === standing.me ? change : -change / 3)), isDealerTenpai);
}

export function settleWin(
  standing: Standing, winner: PlayerIndex, from: PlayerIndex | null, points: Points,
): Settlement {
  const { scores, honba, deposits, dealer } = standing;
  const paid = tupleOf((p) => {
    if (p === winner) return 0;
    if ("ron" in points) return p === from ? points.ron + honba * 300 : 0;
    return (p === dealer && points.fromDealer !== null ? points.fromDealer : points.fromNonDealer) + honba * 100;
  });
  const income = paid.reduce((sum, amount) => sum + amount, deposits * RIICHI_STICK);
  return settle(standing, tupleOf((p) => scores[p] + (p === winner ? income : -paid[p])), winner === dealer);
}

export function totalPoints(points: Points): number {
  if ("ron" in points) return points.ron;
  if (points.fromDealer === null) return points.fromNonDealer * 3;
  return points.fromDealer + points.fromNonDealer * 2;
}

/**
 * 翻と符から点数を求める。CoreApiにはこの表だけを引く関数がなく、
 * 逆転の条件や見積もった翻数の点数は、実際の手がないまま表だけで計算する必要がある。
 */
export function pointsFor(han: number, fu: number, isDealer: boolean, method: "ron" | "tsumo", yakuman = 0): Points {
  const up = (value: number) => Math.ceil(value / 100) * 100;
  const limit = han >= 13 ? 8000 : han >= 11 ? 6000 : han >= 8 ? 4000 : han >= 6 ? 3000 : 2000;
  const base = yakuman > 0 ? 8000 * yakuman : han >= 5 ? limit : Math.min(2000, fu * 2 ** (han + 2));
  if (method === "ron") return { ron: up(base * (isDealer ? 6 : 4)) };
  if (isDealer) return { fromDealer: null, fromNonDealer: up(base * 2) };
  return { fromDealer: up(base * 2), fromNonDealer: up(base) };
}

const FU_STEPS = [25, 30, 40, 50, 60, 70, 80, 90, 100, 110];

/** 実際にありうる点数のすべて。安い順 */
export function pointSteps(isDealer: boolean, method: "ron" | "tsumo"): Points[] {
  const steps = new Map<string, Points>();
  const add = (points: Points) => steps.set(JSON.stringify(points), points);
  for (let han = 1; han <= 4; han++) {
    for (const fu of method === "tsumo" ? [20, ...FU_STEPS] : FU_STEPS) {
      if (fu === 25 && han < (method === "tsumo" ? 3 : 2)) continue;
      if (fu === 20 && han < 2) continue;
      add(pointsFor(han, fu, isDealer, method));
    }
  }
  for (const han of [5, 6, 8, 11, 13]) add(pointsFor(han, 30, isDealer, method));
  return [...steps.values()].sort((a, b) => totalPoints(a) - totalPoints(b));
}

function placeValues(style: Style, isFinal: boolean): readonly number[] {
  const [first, second, third, fourth] = isFinal ? FINAL_PLACE_VALUES : PLACE_VALUES;
  return [second + (first - second) * FIRST_PLACE_DRIVE[style.firstPlaceDrive], second, third, fourth];
}

/** トップから4着までのそれぞれで終わる確率。終わった対局は実際の着順、続く対局は点差から見積もる */
export function placeChances(scores: Scores, me: PlayerIndex, roundsLeft: number): number[] {
  if (roundsLeft === 0) return [1, 2, 3, 4].map((place) => (place === placeOf(scores, me) ? 1 : 0));
  // 点数が高いほど当たりやすいくじを、トップから順に引く。4人が同点なら、どの着順も25%になる。
  const spread = SCORE_SPREAD * Math.sqrt(roundsLeft);
  const highest = Math.max(...scores);
  const weights = scores.map((score) => Math.exp((score - highest) / spread));
  const mine = weights[me]!;
  const chances = [0, 0, 0, 0];
  const pick = (place: number, reached: number, rest: PlayerIndex[]) => {
    const total = rest.reduce<number>((sum, player) => sum + weights[player]!, mine);
    chances[place]! += (reached * mine) / total;
    for (const player of rest) pick(place + 1, (reached * weights[player]!) / total, rest.filter((other) => other !== player));
  };
  pick(0, 1, PLAYERS.filter((player) => player !== me));
  return chances;
}

export function standingValue(scores: Scores, me: PlayerIndex, roundsLeft: number, style: Style, isFinal: boolean): number {
  const values = placeValues(style, isFinal);
  return placeChances(scores, me, roundsLeft).reduce((sum, p, i) => sum + p * values[i]!, 0);
}

export function settledValue({ scores, endsGame, roundsLeft, isFinal }: Settlement, me: PlayerIndex, style: Style): number {
  return standingValue(scores, me, endsGame ? 0 : roundsLeft, style, isFinal);
}

export const settledPlaces = ({ scores, endsGame, roundsLeft }: Settlement, me: PlayerIndex): number[] => placeChances(scores, me, endsGame ? 0 : roundsLeft);
export const settledTopChance = (settlement: Settlement, me: PlayerIndex): number => settledPlaces(settlement, me)[0]!;

/** この局がまだ終わっていない、今の状況の価値 */
export function currentValue(standing: Standing, style: Style): number {
  return standingValue(standing.scores, standing.me, roundsAfter(standing) + CURRENT_ROUND_WEIGHT, style, isFinalRound(standing));
}

export function currentTopChance(standing: Standing): number {
  return placeChances(standing.scores, standing.me, roundsAfter(standing) + CURRENT_ROUND_WEIGHT)[0]!;
}

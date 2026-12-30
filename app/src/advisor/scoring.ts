import type { PlayerIndex, PlayerView, WinValue } from "@contract";
import { CURRENT_ROUND_WEIGHT, FIRST_PLACE_DRIVE, PLACE_VALUES, SCORE_SPREAD } from "./constants";
import { PLAYERS } from "./tiles";
import type { Place, Style } from "./types";

export type Scores = PlayerView["scores"];
export type Points = WinValue["points"];

const RIICHI_STICK = 1000;
const RETURN_SCORE = 30000;

/** 국의 점수 상황. PlayerView에서 필요한 것만 뽑아, 조건을 바꿔 다시 평가하기 쉽게 한다 */
export type Standing = Pick<PlayerView, "scores" | "dealer" | "honba" | "deposits" | "roundWind" | "roundNumber" | "me">;

export type Settlement = { scores: Scores; endsGame: boolean; roundsLeft: number };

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

/** 리치봉을 낸 뒤의 상황 */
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

function settle(standing: Standing, scores: Scores, winner: PlayerIndex): Settlement {
  const { dealer, roundWind, roundNumber } = standing;
  const dealerContinues = winner === dealer;
  const isOver = scores.some((score) => score < 0);
  if (!isFinalRound(standing)) {
    const roundsLeft = roundsAfter(standing) + (dealerContinues ? CURRENT_ROUND_WEIGHT : 0);
    return { scores, endsGame: isOver, roundsLeft };
  }
  const isLast = roundWind === 1 && roundNumber === 4;
  const hasReturn = scores.some((score) => score >= RETURN_SCORE);
  const endsGame = dealerContinues
    ? scores[dealer] >= RETURN_SCORE && placeOf(scores, dealer) === 1
    : hasReturn || isLast;
  return { scores, endsGame: isOver || endsGame, roundsLeft: 1 };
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
  return settle(standing, tupleOf((p) => scores[p] + (p === winner ? income : -paid[p])), winner);
}

export function totalPoints(points: Points): number {
  if ("ron" in points) return points.ron;
  if (points.fromDealer === null) return points.fromNonDealer * 3;
  return points.fromDealer + points.fromNonDealer * 2;
}

/**
 * 판과 부에서 점수를 구한다. CoreApi에는 이 표만 따로 묻는 함수가 없고,
 * 역전 조건과 "1판 더 붙으면"은 실제 손 없이 표만으로 계산해야 한다.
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

/** 실제로 나올 수 있는 점수 전부. 싼 것부터 */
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

function placeValues(style: Style): number[] {
  const [first, second, third, fourth] = PLACE_VALUES;
  return [second + (first - second) * FIRST_PLACE_DRIVE[style.firstPlaceDrive], second, third, fourth];
}

/** 1등부터 4등까지로 끝날 확률. 끝난 대국은 실제 순위, 아니면 점수 차로 어림한다 */
export function placeChances(scores: Scores, me: PlayerIndex, roundsLeft: number): number[] {
  if (roundsLeft === 0) return [1, 2, 3, 4].map((place) => (place === placeOf(scores, me) ? 1 : 0));
  // 점수가 높을수록 앞서기 쉬운 제비뽑기를 1등부터 차례로 한다. 넷이 동점이면 어느 등수든 25%다.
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

export function standingValue(scores: Scores, me: PlayerIndex, roundsLeft: number, style: Style): number {
  const values = placeValues(style);
  return placeChances(scores, me, roundsLeft).reduce((sum, p, i) => sum + p * values[i]!, 0);
}

export function settledValue({ scores, endsGame, roundsLeft }: Settlement, me: PlayerIndex, style: Style): number {
  return standingValue(scores, me, endsGame ? 0 : roundsLeft, style);
}

export function settledTopChance({ scores, endsGame, roundsLeft }: Settlement, me: PlayerIndex): number {
  return placeChances(scores, me, endsGame ? 0 : roundsLeft)[0]!;
}

/** 이번 국이 아직 끝나지 않은 지금 상황의 가치 */
export function currentValue(standing: Standing, style: Style): number {
  return standingValue(standing.scores, standing.me, roundsAfter(standing) + CURRENT_ROUND_WEIGHT, style);
}

export function currentTopChance(standing: Standing): number {
  return placeChances(standing.scores, standing.me, roundsAfter(standing) + CURRENT_ROUND_WEIGHT)[0]!;
}

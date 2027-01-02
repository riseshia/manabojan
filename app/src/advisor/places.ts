import type { PlayerIndex, PlayerView } from "@contract";
import { FINAL_PLACE_VALUES, LOSS_POINTS, REACH, RON_CHANCE, TENPAI_HOLD } from "./constants";
import { currentTurn, drawsLeft, othersEndAt, winsOf } from "./evaluate";
import { pointsToPass, requirementsFor } from "./goal";
import { afterRiichi, type Points, placeOf, pointSteps, settleDraw, settledPlaces, settleWin, type Settlement, totalPoints } from "./scoring";
import type { Sight } from "./sight";
import { PLAYERS } from "./tiles";
import type { Candidate, Forecast, Place, PlaceNeed, Reach, Spread } from "./types";

type Hand = Pick<Forecast, "win" | "dealIn" | "points" | "spread"> & { /** 一度でもテンパイする割合 */ tenpai: number; isRiichi: boolean; /** 役がなく、ツモでしかアガれない */ isTsumoOnly: boolean };

/** 合計がいちばん近い、実際にある点数 */
const nearest = (steps: Points[], total: number): Points => steps.reduce((a, b) => (Math.abs(totalPoints(b) - total) < Math.abs(totalPoints(a) - total) ? b : a));

/**
 * 最後の局を、自分のアガリ、放銃、ほかの人どうしの決着、流局に分け、局のあとの着順の確率を出す。
 * ロンされる人は三人とも同じ割合と見る。だれが出すかまでは、見えている情報から分からない
 */
export function createPlaces({ view, threats }: Sight) {
  const { me, dealer } = view;
  const opponents = PLAYERS.filter((player) => player !== me);
  const rivals = threats.length > 0 ? threats : opponents;
  const steps = { ron: pointSteps(me === dealer, "ron"), tsumo: pointSteps(me === dealer, "tsumo") };
  const turn = currentTurn(view);
  const draws = drawsLeft(view, false);
  const runs = Array.from({ length: draws }, (_, passed) => 1 - othersEndAt(threats.length, turn + passed)).reduce((rest, each) => rest * each, 1);

  return function placesOf({ win, dealIn, points, spread, tenpai, isRiichi, isTsumoOnly }: Hand): number[] {
    const chances = [0, 0, 0, 0];
    const add = (weight: number, settled: Settlement) => settledPlaces(settled, me).forEach((chance, place) => { chances[place]! += weight * chance; });
    const standing = isRiichi ? afterRiichi(view) : view;
    const ronShare = isTsumoOnly ? 0 : RON_CHANCE / (RON_CHANCE + 1);
    for (const [total, share] of spread?.scores ?? [[points ?? 0, 1]]) {
      for (const from of opponents) add(win * share * ronShare / opponents.length, settleWin(standing, me, from, nearest(steps.ron, total)));
      add(win * share * (1 - ronShare), settleWin(standing, me, null, nearest(steps.tsumo, total)));
    }
    for (const player of rivals) for (const [ron, share] of LOSS_POINTS.riichi[player === dealer ? "dealer" : "nonDealer"]) {
      add((dealIn * share) / rivals.length, settleWin(standing, player, me, { ron }));
    }
    const rest = Math.max(0, 1 - win - dealIn);
    for (const winner of rivals) for (const { share, settled } of winsOf(standing, winner)) add((rest * (1 - runs) * share) / rivals.length, settled);
    const mine = Math.min(1, tenpai) * (isRiichi ? 1 : TENPAI_HOLD);
    for (const [isTenpai, held] of [[true, mine], [false, 1 - mine]] as const) {
      for (const [isDealerTenpai, share] of me === dealer ? [[isTenpai, 1] as const] : [[true, TENPAI_HOLD] as const, [false, 1 - TENPAI_HOLD] as const]) {
        add(rest * runs * held * share, settleDraw(standing, { change: isTenpai ? 1500 : -1000, isDealerTenpai }));
      }
    }
    return chances;
  };
}

/** 着順の確率を、順位の単位の値にする */
export const worthOf = (chances: number[]): number => chances.reduce((sum, chance, place) => sum + chance * FINAL_PLACE_VALUES[place]!, 0);

/** アガったとき、この点数以上になる割合 */
export const shareFrom = (spread: Spread, points: number): number => spread.scores.reduce((sum, [each, share]) => sum + (each >= points ? share : 0), 0);

export function reachOf(spread: Spread | null, points: number | null): Reach | null {
  if (!spread) return null;
  const share = points === null ? 0 : shareFrom(spread, points);
  return share >= REACH.sure ? "sure" : share >= REACH.often ? "often" : share >= REACH.rare ? "rare" : "never";
}

/** その着順以上で対局を終えるのに要る点数。今その着順にいる人からのロンだけを分ける */
export function needFor(view: PlayerView, place: Place): PlaceNeed {
  const holder = PLAYERS.find((player) => placeOf(view.scores, player) === place)!;
  const routes = requirementsFor(view, place);
  const pointsOf = (from: PlayerIndex | null) => routes.find((route) => route.from === from)!.points;
  const others = PLAYERS.filter((player) => player !== view.me && player !== holder);
  // 届かないことはInfinityで表し、そのまま大小を比べる
  const among = (points: (number | null)[]) => points.map((each) => each ?? Infinity);
  const [ending, passing] = [among(others.map(pointsOf)), among(others.map((from) => pointsToPass(view, place, from)))];
  const shown = (points: number) => (points === Infinity ? null : points);
  return {
    place, ron: shown(Math.max(Math.min(...ending), ...passing)), anyRon: shown(Math.max(...ending)),
    direct: holder === view.me ? null : pointsOf(holder), tsumo: pointsOf(null),
  };
}

/** この手のどのアガリでも、必要な点数に届くか。ロンとツモは、いちばん安い点が違う */
export function isAnyEnough({ me, dealer }: PlayerView, { anyRon, tsumo }: PlaceNeed, spread: Spread | null): boolean {
  const cheapest = spread?.scores[0]![0] ?? 0;
  return anyRon !== null && tsumo !== null && anyRon <= cheapest && tsumo <= Math.max(cheapest, totalPoints(pointSteps(me === dealer, "tsumo")[0]!));
}

/** 候補のどれかで現実に届く、いちばん上の着順。どれでも届かなければ、一つ上の着順 */
export function aimedNeed(view: PlayerView, candidates: Candidate[]): PlaceNeed | null {
  const current = placeOf(view.scores, view.me);
  if (current === 1) return null;
  const needs = ([1, 2, 3] as const).filter((place) => place < current).map((place) => needFor(view, place));
  const isReal = ({ ron, tsumo }: PlaceNeed) => candidates.some(({ forecast: { spread } }) => spread
    && Math.max(ron === null ? 0 : shareFrom(spread, ron), tsumo === null ? 0 : shareFrom(spread, tsumo) / (RON_CHANCE + 1)) >= REACH.rare);
  return needs.find(isReal) ?? needs.at(-1)!;
}

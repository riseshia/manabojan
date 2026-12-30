import type { PlayerView } from "@contract";
import { isFinalRound, placeOf, pointSteps, settleWin, totalPoints, type Points } from "./scoring";
import { PLAYERS } from "./tiles";
import type { Draft } from "./candidates";
import type { Goal, Place, PlaceRequirement, PlaceRoute } from "./types";

/** 그 등수로 대국을 끝내는 가장 싼 화료 */
function cheapest(view: PlayerView, place: Place, method: PlaceRoute["method"], from: PlaceRoute["from"]): PlaceRoute {
  const isDealer = view.me === view.dealer;
  const isEnough = (points: Points) => {
    const { scores, endsGame } = settleWin(view, view.me, from, points);
    // 친의 연장이나 30000점 미달로 대국이 이어지면 그 등수로 끝난 것이 아니다.
    return endsGame && placeOf(scores, view.me) <= place;
  };
  const points = pointSteps(isDealer, method).find(isEnough);
  if (!points) return { method, from, points: null, payment: null };
  return { method, from, points: totalPoints(points), payment: "ron" in points ? null : points };
}

export function requirementsFor(view: PlayerView, place: Place): PlaceRoute[] {
  const opponents = PLAYERS.filter((player) => player !== view.me);
  return [...opponents.map((from) => cheapest(view, place, "ron", from)), cheapest(view, place, "tsumo", null)];
}

/** 지금 손에서 닿는 점수로 노릴 수 있는 가장 높은 등수 */
export function goalOf(view: PlayerView, drafts: Pick<Draft, "reach">[]): Goal {
  const { scores, me } = view;
  const currentPlace = placeOf(scores, me);
  if (!isFinalRound(view)) {
    const sorted = [...scores].sort((a, b) => b - a);
    const bestOther = Math.max(...PLAYERS.filter((p) => p !== me).map((p) => scores[p]));
    const worstOther = Math.min(...PLAYERS.filter((p) => p !== me).map((p) => scores[p]));
    return {
      kind: "early", currentPlace,
      toFirst: currentPlace === 1 ? scores[me] - sorted[1]! : bestOther - scores[me],
      toFourth: scores[me] - worstOther,
    };
  }
  const reach = {
    ron: Math.max(0, ...drafts.map(({ reach: { ron } }) => ron)),
    tsumo: Math.max(0, ...drafts.map(({ reach: { tsumo } }) => tsumo)),
  };
  const requirements: PlaceRequirement[] = [];
  for (let place = 1; place <= Math.max(1, currentPlace - 1); place++) {
    const routes = requirementsFor(view, place as Place);
    const isRealistic = routes.some(({ method, points }) => points !== null && points <= reach[method]);
    requirements.push({ place: place as Place, routes, isRealistic });
  }
  const realistic = requirements.find(({ isRealistic }) => isRealistic);
  // 닿기 어려우면 한 등수 위를 목표로 말한다. 친은 1위가 아니면 화료해도 대국이 끝나지 않는다.
  const target = realistic ?? (me === view.dealer ? requirements[0]! : requirements.at(-1)!);
  const cheapWins = [...PLAYERS.filter((player) => player !== me), null].map((from) =>
    settleWin(view, me, from, pointSteps(me === view.dealer, from === null ? "tsumo" : "ron")[0]!));
  const isAny = cheapWins.every(({ scores: after, endsGame }) => endsGame && placeOf(after, me) <= target.place);
  const cheapWin = cheapWins.every(({ endsGame }) => !endsGame) ? "continues"
    : cheapWins.every(({ scores: after, endsGame }) => endsGame && placeOf(after, me) === currentPlace) ? "stays" : null;
  return {
    kind: "final", currentPlace, target: target.place, reach: isAny ? "any" : realistic ? "realistic" : "far", cheapWin, requirements,
  };
}

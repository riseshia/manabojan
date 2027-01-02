import type { PlayerIndex, PlayerView } from "@contract";
import { isFinalRound, placeOf, pointSteps, settleWin, totalPoints, type Points } from "./scoring";
import { PLAYERS } from "./tiles";
import type { Draft } from "./candidates";
import type { Goal, Place, PlaceRequirement, PlaceRoute } from "./types";

/** その着順で対局を終える、最も安いアガリ。mustEndがなければ、対局が続いても、その着順に上がればよい */
function cheapest(view: PlayerView, place: Place, method: PlaceRoute["method"], from: PlaceRoute["from"], mustEnd = true): PlaceRoute {
  const isDealer = view.me === view.dealer;
  const isEnough = (points: Points) => {
    const { scores, endsGame } = settleWin(view, view.me, from, points);
    // 親の連荘や30000点に届かないことで対局が続くなら、その着順で終わったことにはならない。
    return (endsGame || !mustEnd) && placeOf(scores, view.me) <= place;
  };
  const points = pointSteps(isDealer, method).find(isEnough);
  if (!points) return { method, from, points: null, payment: null };
  return { method, from, points: totalPoints(points), payment: "ron" in points ? null : points };
}

/** この人からのロンで、その着順に上がるのに要る点数。対局が終わるかは問わない */
export const pointsToPass = (view: PlayerView, place: Place, from: PlayerIndex): number | null => cheapest(view, place, "ron", from, false).points;

export function requirementsFor(view: PlayerView, place: Place): PlaceRoute[] {
  const opponents = PLAYERS.filter((player) => player !== view.me);
  return [...opponents.map((from) => cheapest(view, place, "ron", from)), cheapest(view, place, "tsumo", null)];
}

/** 今の手で届く点数で狙える、最も高い着順 */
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
  // 届きにくければ、一つ上の着順を目標として伝える。親は、トップでなければアガっても対局が終わらない。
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

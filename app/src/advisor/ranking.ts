import type { Level, PlayerView } from "@contract";
import { BASE_WOBBLE, CLOSE_GAP, DANGER_GAP, NOTABLE_POINTS, NOTABLE_POINT_RATIO, NOTABLE_WIN, SAFER_GAP, SAME_HAND_GAP, SAME_POINTS_GAP, SAME_WIN_GAP, TIE_GAP, WOBBLES } from "./constants";
import type { Draft } from "./candidates";
import { type Evaluation, type Scenario, createEvaluator } from "./evaluate";
import { type Sight, sightOf } from "./sight";
import { PLAYERS } from "./tiles";
import { type Confidence, type FlipCondition, type Forecast, type Lead, type Limit, NORMAL_STYLE, type Style } from "./types";

type Evaluator = ReturnType<typeof createEvaluator>;

export type Judgement = {
  evaluations: Evaluation[]; // 좋은 순
  /** 후보 id → 예측. 순위를 매긴 것과 같은 조건에서 구한다 */
  forecasts: Map<string, Forecast>;
  /** 후보 id → 순위 */
  ranks: Map<string, number>;
  /** 가중치를 흔들면 1위가 되는 후보. 갈리지 않으면 1위 하나뿐 */
  isSplit: boolean;
  discardConfidence: Confidence;
  lead: Lead | null;
  planConfidence: Confidence;
};

const LEVELS: readonly Level[] = ["low", "mid", "high"];
const WAIT_SHIFT = 2;

/**
 * 좋은 순. 다만 샹텐을 되돌리는 후보가 오차 안에서만 앞서면 나아가는 후보를 1위로 올린다.
 * 그 차이로는 되돌리는 이유를 말할 수 없기 때문이다.
 * 同じように、誤差の範囲で上にいるだけの牌がずっと危なく、代わりに得るものもないなら、安全な牌を1位にする
 */
export function evaluateAll(evaluator: Evaluator, drafts: Draft[], scenario: Scenario): Evaluation[] {
  const evaluations = drafts
    .map(({ input }) => evaluator.evaluate(input, scenario))
    .sort((a, b) => b.total - a.total || (a.id < b.id ? -1 : 1));
  const [best] = evaluations;
  const forward = best!.isBackward ? evaluations.find(({ isBackward }) => !isBackward) : undefined;
  const top = forward && best!.total - forward.total <= TIE_GAP ? forward : best!;
  const inputOf = new Map(drafts.map(({ input }) => [input.id, input]));
  const forecastOf = ({ id }: Evaluation) => evaluator.evaluate(inputOf.get(id)!, scenario, true).forecast!;
  const safer = evaluations.filter((each) => best!.total - each.total <= TIE_GAP && each.isBackward === top.isBackward && top.dealInNow - each.dealInNow >= DANGER_GAP)
    .filter((each, _, all) => isNeedlessRisk(forecastOf(top), forecastOf(each)) && all.every((other) => other === each || !isNeedlessRisk(forecastOf(each), forecastOf(other))));
  const first = safer[0] ?? top;
  return first === best ? evaluations : [first, ...evaluations.filter((evaluation) => evaluation !== first)];
}

/** aのほうがずっと危ないのに、速さも打点もbより良くない */
export function isNeedlessRisk(a: Forecast, b: Forecast): boolean {
  if (a.dealInNow - b.dealInNow < DANGER_GAP) return false;
  const [winA, winB] = [a, b].map(({ win, dealInNow }) => win / (1 - dealInNow)) as [number, number];
  const [pointsA, pointsB] = [a.points ?? 0, b.points ?? 0];
  const isFaster = winA - winB >= NOTABLE_WIN;
  const isBigger = winA >= NOTABLE_WIN && pointsA - pointsB >= NOTABLE_POINTS && pointsA >= pointsB * NOTABLE_POINT_RATIO;
  return !isFaster && !isBigger;
}

/** 이 조건에서 지금의 1위를 분명히 앞지르는 후보. 없으면 null */
function overtaking(evaluations: Evaluation[], topId: string): string | null {
  const [best] = evaluations;
  const top = evaluations.find(({ id }) => id === topId)!;
  return best!.total - top.total > TIE_GAP ? best!.id : null;
}

/** 手の価値が同じで、この打牌の放銃率だけがaのほうが低い */
function isOnlySafer(a: Evaluation, b: Evaluation): boolean {
  // attackにはこの打牌で放銃しない確率が掛かっているので、外して比べる。
  const handOf = ({ attack, dealInNow }: Evaluation) => attack / (1 - dealInNow);
  return Math.abs(handOf(a) - handOf(b)) < SAME_HAND_GAP && Math.abs(a.keep - b.keep) < SAME_HAND_GAP
    && b.dealInNow - a.dealInNow >= SAFER_GAP;
}

/** 和了率と打点も同じか。順位が変わらない局面では、打点が違っても手の価値は同じになる */
export function isSameOutlook(a: Forecast, b: Forecast): boolean {
  const winOf = ({ win, dealInNow }: Forecast) => win / (1 - dealInNow);
  return Math.abs(winOf(a) - winOf(b)) < SAME_WIN_GAP && Math.abs((a.points ?? 0) - (b.points ?? 0)) < SAME_POINTS_GAP;
}

const isTied = (head: Evaluation, each: Evaluation): boolean => head.total - each.total <= TIE_GAP && !isOnlySafer(head, each);

function groupRanks(evaluations: Evaluation[], joint: Set<string>): Map<string, number> {
  const ranks = new Map<string, number>();
  let rank = 1;
  let head: Evaluation | null = null;
  for (const { id } of evaluations) if (joint.has(id)) ranks.set(id, 1);
  for (const evaluation of evaluations) {
    if (ranks.has(evaluation.id)) continue;
    if (head === null || !isTied(head, evaluation)) {
      rank += 1;
      head = evaluation;
    }
    ranks.set(evaluation.id, rank);
  }
  return ranks;
}

export function judge(evaluator: Evaluator, drafts: Draft[], view: PlayerView, style: Style): Judgement {
  const scenario: Scenario = { style, standing: view, wobble: BASE_WOBBLE, extraWaits: 0 };
  const evaluations = evaluateAll(evaluator, drafts, scenario);
  const top = evaluations[0]!;
  const firstLoser = evaluations.findIndex((each) => !isTied(top, each) && each.isBackward === top.isBackward);
  // 評価の高い候補を2位にしたら、それより低い候補は1位に残さない。
  const joint = new Set(evaluations.slice(0, firstLoser < 0 ? evaluations.length : firstLoser)
    .filter((each) => each.isBackward === top.isBackward).map(({ id }) => id));
  const plans = new Set([top.plan]);
  let isSplit = false;
  for (const wobble of WOBBLES.slice(1)) {
    const wobbled = evaluateAll(evaluator, drafts, { ...scenario, wobble });
    const winner = overtaking(wobbled, top.id);
    if (winner && !joint.has(winner)) {
      joint.add(winner);
      isSplit = true;
    }
    plans.add(wobbled.find(({ id }) => id === top.id)!.plan);
    if (winner) plans.add(wobbled[0]!.plan);
  }
  const forecasts = new Map(drafts.map(({ input }) => [input.id, evaluator.evaluate(input, scenario, true).forecast!]));
  for (const id of [...joint]) {
    if (id !== top.id && [...joint].some((other) => isNeedlessRisk(forecasts.get(id)!, forecasts.get(other)!))) joint.delete(id);
  }
  isSplit &&= joint.size > 1;
  const next = evaluations.find(({ id }) => !joint.has(id));
  const isClear = joint.size === 1 && (!next || top.total - next.total >= CLOSE_GAP);
  const rival = evaluations[1];
  const isLeadClear = rival !== undefined && !isSplit && top.total - rival.total >= CLOSE_GAP;
  return {
    evaluations,
    lead: rival
      ? { rivalId: rival.id, size: joint.has(rival.id) ? "same" : isLeadClear ? "clear" : "slight", onlySafety: isOnlySafer(top, rival) && isSameOutlook(forecasts.get(top.id)!, forecasts.get(rival.id)!) }
      : null,
    forecasts,
    ranks: groupRanks(evaluations, joint),
    isSplit,
    discardConfidence: isSplit ? "split" : isClear ? "clear" : "close",
    planConfidence: plans.size > 1 ? "split" : "clear",
  };
}

export function topUnder(evaluator: Evaluator, drafts: Draft[], view: PlayerView, style: Style): string {
  return evaluateAll(evaluator, drafts, { style, standing: view, wobble: BASE_WOBBLE, extraWaits: 0 })[0]!.id;
}

/** 他家の立直も副露も気にしないときの1位。推奨が守りのために変わったかどうかを、これと比べて知る */
export function calmTop({ view }: Sight, drafts: Draft[]): string {
  const players = view.players.map((player, index) =>
    index === view.me ? player : { ...player, riichi: { ...player.riichi, status: "none" as const } }) as PlayerView["players"];
  const calm = { ...view, players };
  const alone = drafts.map((draft) => ({ ...draft, input: { ...draft.input, danger: [], exposures: [] } }));
  return topUnder(createEvaluator(sightOf(calm)), alone, calm, NORMAL_STYLE);
}

export function flipsOf(
  evaluator: Evaluator, drafts: Draft[], sight: Sight, style: Style, topId: string,
): FlipCondition[] {
  const { view, threats } = sight;
  const base: Scenario = { style, standing: view, wobble: BASE_WOBBLE, extraWaits: 0 };
  const trials: { condition: FlipCondition["condition"]; scenario: Scenario }[] = [];
  for (const axis of ["firstPlaceDrive", "bigLossAversion"] as const) {
    for (const level of LEVELS) {
      if (level === style[axis]) continue;
      trials.push({ condition: { code: "STYLE", axis, level }, scenario: { ...base, style: { ...style, [axis]: level } } });
    }
  }
  if (drafts.some(({ candidate }) => candidate.shanten === 0)) {
    trials.push({ condition: { code: "MORE_WAITS", count: WAIT_SHIFT }, scenario: { ...base, extraWaits: WAIT_SHIFT } });
    trials.push({ condition: { code: "FEWER_WAITS", count: WAIT_SHIFT }, scenario: { ...base, extraWaits: -WAIT_SHIFT } });
  }
  const [threat] = threats;
  if (threats.length === 1 && threat !== undefined && view.dealer !== view.me) {
    const isDealer = threat === view.dealer;
    const dealer = isDealer ? PLAYERS.find((p) => p !== view.me && p !== threat)! : threat;
    const code = isDealer ? "RIICHI_BY_NON_DEALER" : "RIICHI_BY_DEALER";
    trials.push({ condition: { code, player: threat }, scenario: { ...base, standing: { ...view, dealer } } });
  }
  const isEven = new Set(view.scores).size === 1 && view.roundWind === 0 && view.roundNumber === 1;
  if (!isEven) {
    trials.push({
      condition: { code: "EVEN_SCORES_EAST_1" },
      scenario: { ...base, standing: { ...view, scores: [25000, 25000, 25000, 25000], roundWind: 0, roundNumber: 1 } },
    });
  }
  return trials.flatMap(({ condition, scenario }) => {
    const candidateId = overtaking(evaluateAll(evaluator, drafts, scenario), topId);
    return candidateId ? [{ condition, candidateId }] : [];
  });
}

export function limitsOf({ view }: Sight, drafts: Draft[]): Limit[] {
  const limits: Limit[] = [];
  if (drafts.some(({ candidate }) => candidate.value.basis === "outline")) limits.push({ code: "OUTLINE_VALUE" });
  if (view.legalActions.some(({ type }) => type === "pon" || type === "chi")) limits.push({ code: "CALL_RANKING_PROVISIONAL" });
  return limits;
}

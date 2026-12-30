import type { Level, PlayerView } from "@contract";
import { BASE_WOBBLE, CLOSE_GAP, TIE_GAP, WOBBLES } from "./constants";
import type { Draft } from "./candidates";
import type { Evaluation, Scenario, createEvaluator } from "./evaluate";
import type { Sight } from "./sight";
import { PLAYERS } from "./tiles";
import type { Confidence, FlipCondition, Forecast, Limit, Style } from "./types";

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
  planConfidence: Confidence;
};

const LEVELS: readonly Level[] = ["low", "mid", "high"];
const WAIT_SHIFT = 2;

/**
 * 좋은 순. 다만 샹텐을 되돌리는 후보가 오차 안에서만 앞서면 나아가는 후보를 1위로 올린다.
 * 그 차이로는 되돌리는 이유를 말할 수 없기 때문이다.
 */
export function evaluateAll(evaluator: Evaluator, drafts: Draft[], scenario: Scenario): Evaluation[] {
  const evaluations = drafts
    .map(({ input }) => evaluator.evaluate(input, scenario))
    .sort((a, b) => b.total - a.total || (a.id < b.id ? -1 : 1));
  const [best] = evaluations;
  if (!best!.isBackward) return evaluations;
  const forward = evaluations.find(({ isBackward }) => !isBackward);
  if (!forward || best!.total - forward.total > TIE_GAP) return evaluations;
  return [forward, ...evaluations.filter((evaluation) => evaluation !== forward)];
}

/** 이 조건에서 지금의 1위를 분명히 앞지르는 후보. 없으면 null */
function overtaking(evaluations: Evaluation[], topId: string): string | null {
  const [best] = evaluations;
  const top = evaluations.find(({ id }) => id === topId)!;
  return best!.total - top.total > TIE_GAP ? best!.id : null;
}

function groupRanks(evaluations: Evaluation[], joint: Set<string>): Map<string, number> {
  const ranks = new Map<string, number>();
  let rank = 1;
  let head: number | null = null;
  for (const { id } of evaluations) if (joint.has(id)) ranks.set(id, 1);
  for (const { id, total } of evaluations) {
    if (ranks.has(id)) continue;
    if (head === null || head - total > TIE_GAP) {
      rank += 1;
      head = total;
    }
    ranks.set(id, rank);
  }
  return ranks;
}

export function judge(evaluator: Evaluator, drafts: Draft[], view: PlayerView, style: Style, isOutOfScope: boolean): Judgement {
  const scenario: Scenario = { style, standing: view, wobble: BASE_WOBBLE, extraWaits: 0 };
  const evaluations = evaluateAll(evaluator, drafts, scenario);
  const top = evaluations[0]!;
  const joint = new Set(evaluations
    .filter(({ total, isBackward }) => top.total - total <= TIE_GAP && isBackward === top.isBackward).map(({ id }) => id));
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
  const next = evaluations.find(({ id }) => !joint.has(id));
  const isClear = joint.size === 1 && (!next || top.total - next.total >= CLOSE_GAP);
  return {
    evaluations,
    forecasts: new Map(drafts.map(({ input }) => [input.id, evaluator.evaluate(input, scenario, true).forecast!])),
    ranks: groupRanks(evaluations, joint),
    isSplit,
    discardConfidence: isOutOfScope ? "outOfScope" : isSplit ? "split" : isClear ? "clear" : "close",
    planConfidence: isOutOfScope ? "outOfScope" : plans.size > 1 ? "split" : "clear",
  };
}

export function topUnder(evaluator: Evaluator, drafts: Draft[], view: PlayerView, style: Style): string {
  return evaluateAll(evaluator, drafts, { style, standing: view, wobble: BASE_WOBBLE, extraWaits: 0 })[0]!.id;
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

const MANY_MELDS = 3;

export function limitsOf({ view, threats }: Sight, drafts: Draft[]): Limit[] {
  const limits: Limit[] = [];
  if (threats.length >= 2) limits.push({ code: "MULTIPLE_RIICHI", players: threats });
  for (const player of PLAYERS) {
    const opened = view.players[player].melds.filter(({ type }) => type !== "ankan").length;
    if (player !== view.me && opened >= MANY_MELDS) limits.push({ code: "OPEN_HAND_THREAT", player });
  }
  if (drafts.some(({ candidate }) => candidate.value.basis === "outline")) limits.push({ code: "OUTLINE_VALUE" });
  if (view.legalActions.some(({ type }) => type === "pon" || type === "chi")) limits.push({ code: "CALL_RANKING_PROVISIONAL" });
  return limits;
}

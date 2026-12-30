import type { PlayerView } from "@contract";
import { createDrafts } from "./candidates";
import { SOURCE } from "./constants";
import { createEvaluator } from "./evaluate";
import { goalOf } from "./goal";
import { createHandGraph } from "./handGraph";
import { flipsOf, judge, limitsOf, topUnder } from "./ranking";
import { explainReasons } from "./reasons";
import { sightOf } from "./sight";
import { type Advice, NORMAL_STYLE, type Style } from "./types";

export const MIN_WALL_FOR_RIICHI = 4;

/** 내가 결정할 차례가 아니면 null */
export function advise(view: PlayerView, style: Style = NORMAL_STYLE): Advice | null {
  if (view.decisionId === null) return null;
  const sight = sightOf(view);
  const canRiichi = view.scores[view.me] >= 1000 && view.wallCount >= MIN_WALL_FOR_RIICHI;
  const graph = createHandGraph(sight, canRiichi);
  const drafts = createDrafts(sight, graph);
  const evaluator = createEvaluator(sight);
  const limits = limitsOf(sight, drafts);
  const isOutOfScope = limits.some(({ code }) => code === "MULTIPLE_RIICHI" || code === "OPEN_HAND_THREAT");
  const judgement = judge(evaluator, drafts, view, style, isOutOfScope);
  const topId = judgement.evaluations[0]!.id;
  const standardTop = topUnder(evaluator, drafts, view, NORMAL_STYLE);
  const goal = goalOf(view, drafts.map(({ candidate }) => candidate));
  const { candidates, ranking } = explainReasons({ sight, graph, drafts, judgement });
  return {
    decisionId: view.decisionId,
    kind: view.respondingTo ? "call" : "turn",
    me: view.me,
    dealer: view.dealer,
    roundWind: view.roundWind,
    goal,
    candidates,
    ranking,
    forecast: candidates.find(({ id }) => id === ranking[0]!.candidateId)!.forecast,
    flips: flipsOf(evaluator, drafts, sight, style, topId),
    standardTop: standardTop === topId ? null : standardTop,
    discardConfidence: judgement.discardConfidence,
    planConfidence: judgement.planConfidence,
    limits,
    isProvisional: SOURCE === "provisional",
    unrated: view.legalActions.filter(({ type }) => ["ankan", "kakan", "minkan", "kyuushu"].includes(type)),
  };
}

export * from "./types";

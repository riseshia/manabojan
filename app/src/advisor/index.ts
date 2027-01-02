import type { PlayerView } from "@contract";
import { briefOf } from "./brief";
import { createDrafts } from "./candidates";
import { MIN_WALL_FOR_RIICHI, SOURCE } from "./constants";
import { createEvaluator } from "./evaluate";
import { goalOf } from "./goal";
import { createHandGraph } from "./handGraph";
import { kansOf } from "./kan";
import { opinionsOf } from "./opinion";
import { flipsOf, judge, limitsOf, topUnder } from "./ranking";
import { canRead, judgeByReading } from "./readJudgement";
import { explainReasons } from "./reasons";
import { riichiReadsOf } from "./ryanmen";
import { sightOf } from "./sight";
import { type Advice, NORMAL_STYLE, type Style } from "./types";

/** 本文で勧めた候補と、それと同じと書いた候補だけを1位にする。順位と文が別のことを言わないため */
function alignRanks(ranks: Map<string, number>, opinions: Advice["opinions"]): Map<string, number> {
  const isFirst = (id: string) => ["best", "same"].includes(opinions[id]!.grade);
  const levels = [...new Set([...ranks].filter(([id]) => !isFirst(id)).map(([, rank]) => rank))].sort((a, b) => a - b);
  return new Map([...ranks].map(([id, rank]) => [id, isFirst(id) ? 1 : levels.indexOf(rank) + 2]));
}

/** 自分が決める番でなければnull。isSingleは、一局だけで終わって着順を付けない対局 */
export function advise(view: PlayerView, style: Style = NORMAL_STYLE, { isSingle = false } = {}): Advice | null {
  if (view.decisionId === null) return null;
  const sight = sightOf(view);
  const canRiichi = view.scores[view.me] >= 1000 && view.wallCount >= MIN_WALL_FOR_RIICHI;
  const graph = createHandGraph(sight, canRiichi);
  const drafts = createDrafts(sight, graph);
  const evaluator = createEvaluator(sight);
  const judged = () => judge(evaluator, drafts, view, style);
  const judgement = canRead(view, drafts) ? judgeByReading({ sight, drafts, evaluator, judged, isSingle }) : judged();
  const topId = judgement.evaluations[0]!.id;
  const standardTop = judgement.isByStyle ? topUnder(evaluator, drafts, view, NORMAL_STYLE) : topId;
  const goal = goalOf(view, drafts);
  const { candidates, rankBy } = explainReasons({ sight, graph, drafts, judgement });
  const { opinions, compare } = opinionsOf({ sight, drafts, candidates, judgement });
  const ranking = rankBy(alignRanks(judgement.ranks, opinions));
  const ordered = ranking.map(({ candidateId }) => candidates.find(({ id }) => id === candidateId)!);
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
    flips: judgement.isByStyle ? flipsOf(evaluator, drafts, sight, style, topId) : [],
    standardTop: standardTop === topId ? null : standardTop,
    discardConfidence: judgement.discardConfidence,
    lead: judgement.lead,
    planConfidence: judgement.planConfidence,
    brief: briefOf({ sight, drafts, candidates: ordered, compare, judgement, isSingle }),
    opinions,
    limits: limitsOf(sight, drafts),
    isProvisional: SOURCE === "provisional",
    unrated: view.legalActions.filter(({ type }) => ["ankan", "kakan", "minkan", "kyuushu"].includes(type)),
    kans: kansOf(sight, candidates),
    riichiReads: riichiReadsOf(sight),
    wallCount: view.wallCount,
  };
}

export { aimsOf, isFar } from "./brief";
export { shownPoints, shownWin } from "./metrics";
export { rangeOf } from "./spread";
export * from "./types";

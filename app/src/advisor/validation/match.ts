import { core } from "@core";
import type { Action, PlayerIndex, PlayerView } from "@contract";
import { createDrafts } from "../candidates";
import { BASE_WOBBLE, MIN_WALL_FOR_RIICHI, type Wobble } from "../constants";
import { createEvaluator } from "../evaluate";
import { createHandGraph } from "../handGraph";
import { sightOf } from "../sight";
import { evaluateAll, judge } from "../ranking";
import { canRead, judgeByReading } from "../readJudgement";
import { NORMAL_STYLE, type Plan } from "../types";
import { randomFrom } from "./rollout";
import { shuffledWall } from "./walls";

/** リーチ者がいるか、誰かが多く鳴いた場面の打牌ごとの、エンジンが予測した放銃率と実際の結果 */
type Exposure = { plan: Plan; riichi: number; melds: number; predicted: number; actual: number };
export type RoundRecord = {
  player: string; seed: number; gain: number; won: number; dealtIn: number; winPoints: number; lostPoints: number;
  riichi: number; called: number; exposures: Exposure[];
};
type Decision = { action: Action; exposure: Omit<Exposure, "actual"> | null };

const MANY_MELDS = 3;

/** adviseの1位と同じ行動。理由と条件の計算を省くので速い(二つが同じかはmatch.testで見る) */
export function recommend(view: PlayerView, wobble: Wobble = BASE_WOBBLE): Decision {
  const [only, ...others] = view.legalActions;
  if (others.length === 0) return { action: only!, exposure: null };
  const sight = sightOf(view);
  const canRiichi = view.scores[view.me] >= 1000 && view.wallCount >= MIN_WALL_FOR_RIICHI;
  const drafts = createDrafts(sight, createHandGraph(sight, canRiichi));
  const scenario = { style: NORMAL_STYLE, standing: view, wobble, extraWaits: 0 };
  const evaluator = createEvaluator(sight);
  // 放銃の恐れ方を変える比べは、先を読まない予測のうえでしかできない
  const isRead = wobble === BASE_WOBBLE && canRead(view, drafts);
  const judged = () => judge(evaluator, drafts, view, NORMAL_STYLE);
  const evaluation = (isRead ? judgeByReading({ sight, isSingle: false, drafts, evaluator, judged }).evaluations : evaluateAll(evaluator, drafts, scenario))[0]!;
  const { candidate } = drafts.find(({ input }) => input.id === evaluation.id)!;
  const riichi = sight.threats.length;
  const melds = Math.max(...view.players.map((player, index) =>
    index === view.me ? 0 : player.melds.filter(({ type }) => type !== "ankan").length));
  const isExposed = (riichi > 0 || melds >= MANY_MELDS) && candidate.steps.at(-1)!.type === "discard";
  return {
    action: candidate.steps[0]!,
    exposure: isExposed ? { plan: evaluation.plan, riichi, melds, predicted: evaluation.dealInNow } : null,
  };
}

/** 単純な推奨: シャンテン最小 → 受け入れ最多、できればリーチ、鳴かない。鳴きまでするのがsimpleCpu */
function playSimply(view: PlayerView): Action {
  const isCall = view.legalActions.some(({ type }) => type === "pon" || type === "chi");
  return core.simpleCpu(isCall ? { ...view, legalActions: view.legalActions.filter(({ type }) => type !== "pon" && type !== "chi") } : view);
}

const plain = (decide: (view: PlayerView) => Action) => (view: PlayerView): Decision => ({ action: decide(view), exposure: null });
const PLAYERS: Record<string, (view: PlayerView) => Decision> = {
  engine: recommend,
  simple: plain(playSimply),
  cpu: plain(core.simpleCpu),
  // 放銃をどれだけ恐れるのが正しいかを見るため、エンジンの放銃の予測だけを変えたもの
  bolder: (view) => recommend(view, { ...BASE_WOBBLE, dealIn: 0.5 }),
  timid: (view) => recommend(view, { ...BASE_WOBBLE, dealIn: 2 }),
};

/** 同じ山、同じ席で、1人だけを替えて打つ。残りの3人はsimpleCpu */
export function measureRound(seed: number, names: string[]): RoundRecord[] {
  const hero = (seed % 4) as PlayerIndex;
  return names.map((player): RoundRecord => {
    const decide = PLAYERS[player]!;
    let { state } = core.createRound({
      wall: shuffledWall(randomFrom(seed * 104729)), roundWind: 0, roundNumber: 1, honba: 0, deposits: 0,
      scores: [25000, 25000, 25000, 25000],
    });
    const exposures: Exposure[] = [];
    let pending: Omit<Exposure, "actual"> | null = null;
    while (!core.resultOf(state)) {
      const { player: turn } = core.pendingDecisions(state)[0]!;
      const view = core.viewFor(state, turn);
      if (turn !== hero) {
        state = core.applyAction(state, turn, core.simpleCpu(view)).state;
        continue;
      }
      // また自分の番が来たので、前の打牌は通った。
      if (pending && view.respondingTo === null) {
        exposures.push({ ...pending, actual: 0 });
        pending = null;
      }
      const { action, exposure } = decide(view);
      if (action.type === "discard") pending = exposure;
      state = core.applyAction(state, hero, action).state;
    }
    const { outcome, deltas } = core.resultOf(state)!;
    const wins = outcome.type === "win" ? outcome.wins : [];
    const gain = deltas[hero];
    const won = wins.some(({ winner }) => winner === hero);
    const dealtIn = wins.some(({ from }) => from === hero);
    if (pending) exposures.push({ ...pending, actual: dealtIn ? 1 : 0 });
    const me = core.viewFor(state, hero).players[hero];
    return {
      player, seed, gain, won: won ? 1 : 0, dealtIn: dealtIn ? 1 : 0, winPoints: won ? gain : 0, lostPoints: dealtIn ? -gain : 0,
      riichi: me.riichi.status !== "none" ? 1 : 0, called: me.melds.some(({ type }) => type !== "ankan") ? 1 : 0, exposures,
    };
  });
}

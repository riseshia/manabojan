import { core } from "@core";
import type { PlayerIndex, PlayerView, RoundResult } from "@contract";
import { FIRST_ROUND, type RoundStart, afterRound } from "../../match/match";
import { type Forecast, type Plan, advise } from "../index";
import { totalPoints } from "../scoring";
import { recommend } from "./match";
import { randomFrom } from "./rollout";
import { shuffledWall } from "./walls";

type State = ReturnType<typeof core.createRound>["state"];

export type ForecastRecord = {
  seed: number;
  /** 1位の行動を選んだか、無作為な行動を選んだか */
  isTop: boolean;
  isCall: boolean;
  plan: Plan;
  shanten: number;
  turn: number;
  predicted: Forecast;
  won: number;
  dealtIn: number;
  points: number | null;
  han: number | null;
  yaku: string[];
  topped: number;
};
/** 局が始まるときの点数と、対局が終わったときの着順に並べた席 */
export type PlaceRecord = { roundsLeft: number; scores: [number, number, number, number]; order: PlayerIndex[] }[];

function playRound(start: RoundStart, random: () => number, act?: (view: PlayerView, player: PlayerIndex) => ReturnType<typeof core.simpleCpu> | null) {
  let { state }: { state: State } = core.createRound({ ...start, wall: shuffledWall(random) });
  while (!core.resultOf(state)) {
    const { player } = core.pendingDecisions(state)[0]!;
    const view = core.viewFor(state, player);
    state = core.applyAction(state, player, act?.(view, player) ?? core.simpleCpu(view)).state;
  }
  return core.resultOf(state)!;
}

/** 残りの対局をCPU4人が最後まで打つ */
function finishMatch(start: RoundStart, result: RoundResult, random: () => number, seen?: (start: RoundStart) => void): PlayerIndex[] {
  let step = afterRound(start, result);
  while (step.kind === "next") {
    const { start: next } = step;
    seen?.(next);
    step = afterRound(next, playRound(next, random));
  }
  return step.standings.map(({ player }) => player);
}

export function measurePlace(seed: number): PlaceRecord {
  const random = randomFrom(seed);
  const starts: RoundStart[] = [FIRST_ROUND];
  const order = finishMatch(FIRST_ROUND, playRound(FIRST_ROUND, random), random, (start) => starts.push(start));
  return starts.map(({ roundWind, roundNumber, scores }) => ({ roundsLeft: roundWind === 1 ? 0 : 4 - roundNumber, scores, order }));
}

/** CPUの対局の無作為な時点で一度予測し、そのあとは推奨どおりに打って実際の結果を見る */
export function measureForecast(seed: number): ForecastRecord | null {
  const random = randomFrom(seed);
  const starts: RoundStart[] = [FIRST_ROUND];
  finishMatch(FIRST_ROUND, playRound(FIRST_ROUND, random), random, (start) => starts.push(start));
  const start = starts[Math.floor(random() * starts.length)]!;
  const hero = Math.floor(random() * 4) as PlayerIndex;
  const wallSeed = Math.floor(random() * 2 ** 31);
  const isMine = (view: PlayerView, player: PlayerIndex) =>
    player === hero && view.legalActions.length > 1 && view.legalActions.every(({ type }) => type !== "ron" && type !== "tsumo");

  let decisions = 0;
  playRound(start, randomFrom(wallSeed), (view, player) => {
    if (isMine(view, player)) decisions++;
    return null;
  });
  if (decisions === 0) return null;
  const probeAt = Math.floor(random() * decisions);
  const isTop = random() < 0.5;
  let passed = 0;
  let probe: Pick<ForecastRecord, "isCall" | "plan" | "shanten" | "turn" | "predicted"> | null = null;
  let forced: ReturnType<typeof core.simpleCpu> | null = null;
  const result = playRound(start, randomFrom(wallSeed), (view, player) => {
    if (player !== hero) return null;
    if (forced) {
      const next = forced;
      forced = null;
      // ほかの人のロンやポンが優先されて自分の鳴きが無効になれば、続く打牌もない。
      const isLegal = view.legalActions.some((action) =>
        action.type === next.type && (action.type !== "discard" || next.type !== "discard" || action.tile === next.tile));
      return isLegal && view.respondingTo === null ? next : recommend(view).action;
    }
    if (probe) return recommend(view).action;
    if (!isMine(view, player) || passed++ < probeAt) return null;
    const { candidates, ranking, kind } = advise(view)!;
    const chosen = isTop ? candidates.find(({ id }) => id === ranking[0]!.candidateId)! : candidates[Math.floor(random() * candidates.length)]!;
    probe = {
      isCall: kind === "call", plan: chosen.plan, shanten: chosen.shanten,
      turn: view.players[hero].river.length + 1, predicted: chosen.forecast,
    };
    forced = chosen.steps[1] ?? null;
    return chosen.steps[0];
  });
  if (!probe) return null;
  const wins = result.outcome.type === "win" ? result.outcome.wins : [];
  const mine = wins.find(({ winner }) => winner === hero);
  const [first] = finishMatch(start, result, random);
  return {
    seed, isTop, ...(probe as Pick<ForecastRecord, "isCall" | "plan" | "shanten" | "turn" | "predicted">),
    won: mine ? 1 : 0,
    dealtIn: wins.some(({ from }) => from === hero) ? 1 : 0,
    points: mine ? totalPoints(mine.value.points) : null,
    han: mine ? mine.value.han : null,
    yaku: mine ? mine.value.yaku.map(({ id }) => id) : [],
    topped: first === hero ? 1 : 0,
  };
}

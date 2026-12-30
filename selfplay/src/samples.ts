import { type RoundState, core } from "../../bakeoff/claude/index.ts";
import type { Action, PlayerIndex, PlayerView, RoundResult, WinValue, YakuId } from "../../bakeoff/contract/types.ts";
import { decisionsOf, resultOf } from "./decisions.ts";
import type { MatchRecord } from "./record.ts";

/** 常に同じ値(ルール、隠したスタイル)と決定番号だけ除いた視点 */
export type SampleInput = Omit<PlayerView, "ruleset" | "decisionId" | "opponentStyles">;
export type SampleLabel = {
  action: Action;
  win: {
    /** 本場と供託を除いた手の点数 */
    points: number;
    /** 本場と供託まで受け取った点数 */
    received: number;
    han: number; yakuman: number; fu: number;
    yaku: YakuId[];
    dora: WinValue["dora"];
  } | null;
  /** ロンされて払った点数。放銃でなければnull */
  dealIn: { lost: number } | null;
  /** 局開始時の点数との差。出したリーチ棒込み */
  roundDelta: number;
  finalRank: 1 | 2 | 3 | 4;
  finalScore: number;
};
export type Sample = { id: string; input: SampleInput; label: SampleLabel };
type Outcome = Omit<SampleLabel, "action">;

/** PlayerViewだけ受け取るので、相手の手牌、牌山、裏ドラには触れられない */
export function inputOf(view: PlayerView): SampleInput {
  const { ruleset, decisionId, opponentStyles, ...input } = view;
  return input;
}

function handPoints({ points }: WinValue): number {
  if ("ron" in points) return points.ron;
  const { fromDealer, fromNonDealer } = points;
  return fromDealer === null ? fromNonDealer * 3 : fromDealer + fromNonDealer * 2;
}

function outcomeFor(player: PlayerIndex, { outcome, deltas }: RoundResult, standings: MatchRecord["standings"]): Outcome {
  const wins = outcome.type === "win" ? outcome.wins : [];
  const own = wins.find(({ winner }) => winner === player);
  const against = wins.filter(({ from }) => from === player);
  const place = standings.findIndex((standing) => standing.player === player);
  return {
    win: own
      ? {
          points: handPoints(own.value), received: own.payments[player],
          han: own.value.han, yakuman: own.value.yakuman, fu: own.value.fu,
          yaku: own.value.yaku.map(({ id }) => id), dora: own.value.dora,
        }
      : null,
    dealIn: against.length > 0 ? { lost: against.reduce((sum, { payments }) => sum - payments[player], 0) } : null,
    roundDelta: deltas[player],
    finalRank: (place + 1) as Outcome["finalRank"],
    finalScore: standings[place]!.score,
  };
}

/** イベント位置をidにすると他人が応答を得たかが番号から漏れるので、その人が受けた決定だけ数えた番号を使う */
export function sampleIdOf(matchId: string, roundIndex: number, player: PlayerIndex, state: RoundState): string {
  return `${matchId}:${roundIndex}:${player}:${state.players[player].decisionCount - 1}`;
}

export function* samplesOf({ id, rounds, standings }: MatchRecord): Generator<Sample> {
  for (const [index, round] of rounds.entries()) {
    const outcomes = ([0, 1, 2, 3] as const).map((player) => outcomeFor(player, resultOf(round), standings));
    const unobserved = new Set(round.unobserved);
    for (const { eventIndex, player, action, state } of decisionsOf(round)) {
      if (unobserved.has(eventIndex)) continue;
      const view = core.viewFor(state, player);
      yield { id: sampleIdOf(id, index, player, state), input: inputOf(view), label: { action, ...outcomes[player]! } };
    }
  }
}

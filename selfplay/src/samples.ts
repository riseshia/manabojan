import { type RoundState, core } from "../../bakeoff/claude/index.ts";
import type { Action, PlayerIndex, PlayerView, RoundResult, WinValue, YakuId } from "../../bakeoff/contract/types.ts";
import { decisionsOf, resultOf } from "./decisions.ts";
import type { MatchRecord } from "./record.ts";

/** 늘 같은 값(룰, 숨긴 성향)과 결정 번호만 뺀 시야 */
export type SampleInput = Omit<PlayerView, "ruleset" | "decisionId" | "opponentStyles">;
export type SampleLabel = {
  action: Action;
  win: {
    /** 본장과 공탁을 뺀 손의 점수 */
    points: number;
    /** 본장과 공탁까지 받은 점수 */
    received: number;
    han: number; yakuman: number; fu: number;
    yaku: YakuId[];
    dora: WinValue["dora"];
  } | null;
  /** 론당해 낸 점수. 방총이 아니면 null */
  dealIn: { lost: number } | null;
  /** 국 시작 점수와의 차. 낸 리치봉 포함 */
  roundDelta: number;
  finalRank: 1 | 2 | 3 | 4;
  finalScore: number;
};
export type Sample = { id: string; input: SampleInput; label: SampleLabel };
type Outcome = Omit<SampleLabel, "action">;

/** PlayerView만 받으므로 상대 손패, 패산, 뒷도라에 손댈 수 없다 */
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

/** 이벤트 위치를 id로 쓰면 남이 응답을 받았는지가 번호로 새어 나가므로, 그 사람이 받은 결정만 센 번호를 쓴다 */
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

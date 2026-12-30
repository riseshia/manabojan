import { type RoundState, core } from "../../bakeoff/claude/index.ts";
import { waits } from "../../bakeoff/claude/shape.ts";
import { furitenOf, handOf, playerAfter, winContextOf } from "../../bakeoff/claude/state.ts";
import { faceOf, isHonor } from "../../bakeoff/claude/tiles.ts";
import type { PlayerIndex, TileFace, TileKind } from "../../bakeoff/contract/types.ts";
import type { Counts } from "./checks.ts";
import { type Decision, decisionsOf, resultOf } from "./decisions.ts";
import type { MatchRecord, RoundRecord } from "./record.ts";
import { sampleIdOf } from "./samples.ts";

export type OpponentDanger = {
  player: PlayerIndex;
  tenpai: boolean;
  /** 지금 버리면 론할 수 있는 패와, 본장과 공탁을 뺀 손의 점수. 없는 패는 론할 수 없다 */
  rons: Record<TileFace, number>;
};
/** opponents는 하가, 대면, 상가 순서 */
export type DangerRow = { id: string; opponents: OpponentDanger[] };

type WaitOutcome = { tile: TileFace; points: number | null; blockedBy: "furiten" | "noYaku" | null };

function facesOf(kind: TileKind): TileFace[] {
  const face = faceOf(kind);
  return !isHonor(kind) && face[0] === "5" ? [face, `0${face[1]}`] : [face];
}

/** 깡을 하고 버리는 패는 새 도라가 열린 뒤에 나가므로, 그 도라까지 넣어 점수를 센다 */
function withDiscardDora(state: RoundState): RoundState {
  return { ...state, doraCount: state.kanCount + 1 };
}

function waitOutcomes(state: RoundState, opponent: PlayerIndex): WaitOutcome[] {
  const hand = handOf(state, opponent);
  const { discard, temporary, riichi } = furitenOf(state, opponent);
  const context = winContextOf(withDiscardDora(state), opponent, "ron");
  return waits(hand).flatMap(facesOf).map((tile) => {
    const value = core.evaluateWin(hand, tile, context);
    if (!value.ok) return { tile, points: null, blockedBy: "noYaku" };
    if (discard || temporary || riichi) return { tile, points: null, blockedBy: "furiten" };
    return { tile, points: (value.points as { ron: number }).ron, blockedBy: null };
  });
}

/** 상대의 실제 손으로 만든 정답이다. 학습 입력에 넣지 않는다 */
export function dangersOf({ state, player }: Pick<Decision, "state" | "player">): OpponentDanger[] {
  return [1, 2, 3].map((steps) => {
    const opponent = playerAfter(player, steps);
    const outcomes = waitOutcomes(state, opponent);
    return {
      player: opponent,
      tenpai: outcomes.length > 0,
      rons: Object.fromEntries(outcomes.flatMap(({ tile, points }) => (points === null ? [] : [[tile, points]]))),
    };
  });
}

export function* dangerRowsOf({ id, rounds }: Pick<MatchRecord, "id" | "rounds">): Generator<DangerRow> {
  for (const [index, round] of rounds.entries()) {
    for (const { player, action, state } of decisionsOf(round)) {
      if (action.type === "discard") yield { id: sampleIdOf(id, index, player, state), opponents: dangersOf({ state, player }) };
    }
  }
}

/** 실제로 버린 패의 정답을, 코어가 그 타패에 열어 준 론과 기보에 남은 론에 맞춰 본다 */
export function checkDanger(round: RoundRecord, counts: Counts): void {
  const add = (key: string, amount = 1) => { counts[key] = (counts[key] ?? 0) + amount; };
  const { outcome } = resultOf(round);
  for (const { eventIndex, player, action, state } of decisionsOf(round)) {
    if (action.type !== "discard") continue;
    const expected = new Map(dangersOf({ state, player }).flatMap(({ player: opponent, rons }) => (
      action.tile in rons ? [[opponent, rons[action.tile]!]] : []
    )));
    const fail = (reason: string) => { throw new Error(`${reason}: 이벤트 ${eventIndex}, ${player}번의 ${action.tile}`); };

    const offered = core.pendingDecisions(core.applyAction(state, player, action).state)
      .filter(({ player: opponent, legal }) => opponent !== player && legal.some(({ type }) => type === "ron"))
      .map((decision) => decision.player);
    if (offered.sort().join() !== [...expected.keys()].sort().join()) fail("코어가 허락한 론과 다르다");

    const isUnanswered = ({ type }: RoundRecord["events"][number]) => type !== "responded";
    const rest = round.events.slice(eventIndex + 1);
    const answers = rest.slice(0, rest.findIndex(isUnanswered));
    const declared = answers.flatMap((event) => (event.type === "responded" && event.action.type === "ron" ? [event.player] : []));
    if (!declared.every((opponent) => expected.has(opponent))) fail("정답에 없는 론이 기보에 있다");
    if (declared.length === 1 || declared.length === 2) {
      const wins = outcome.type === "win" ? outcome.wins : [];
      if (wins.map(({ winner }) => winner).sort().join() !== [...declared].sort().join()) fail("화료한 사람이 다르다");
      for (const { winner, value } of wins) {
        if ((value.points as { ron: number }).ron !== expected.get(winner)) fail("론 점수가 다르다");
      }
      add("matchedRons", wins.length);
    }
    if (declared.length === 3) add("tripleRons");

    add("discards");
    add(expected.size > 0 ? "ronnableDiscards" : "safeDiscards");
    add("passedRons", expected.size - declared.length);
    for (const steps of [1, 2, 3]) {
      const hit = waitOutcomes(state, playerAfter(player, steps)).find(({ tile }) => tile === action.tile);
      if (hit?.blockedBy) add(hit.blockedBy === "furiten" ? "blockedByFuriten" : "blockedByNoYaku");
    }
  }
  if (outcome.type === "win") {
    for (const { from, value } of outcome.wins) {
      if (from !== null) add(value.yaku.some(({ id }) => id === "chankan") ? "chankanRons" : "recordedRons");
    }
  }
}

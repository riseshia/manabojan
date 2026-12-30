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
  /** 今切ればロンできる牌と、本場と供託を除いた手の点数。ない牌はロンできない */
  rons: Record<TileFace, number>;
};
/** opponentsは下家、対面、上家の順 */
export type DangerRow = { id: string; opponents: OpponentDanger[] };

type WaitOutcome = { tile: TileFace; points: number | null; blockedBy: "furiten" | "noYaku" | null };

function facesOf(kind: TileKind): TileFace[] {
  const face = faceOf(kind);
  return !isHonor(kind) && face[0] === "5" ? [face, `0${face[1]}`] : [face];
}

/** カンして切る牌は新ドラがめくれた後に出るので、そのドラも入れて点数を数える */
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

/** 相手の実際の手から作った正解。学習の入力には入れない */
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

/** 実際に切った牌の正解を、コアがその打牌に開いたロンと牌譜に残るロンに照合する */
export function checkDanger(round: RoundRecord, counts: Counts): void {
  const add = (key: string, amount = 1) => { counts[key] = (counts[key] ?? 0) + amount; };
  const { outcome } = resultOf(round);
  for (const { eventIndex, player, action, state } of decisionsOf(round)) {
    if (action.type !== "discard") continue;
    const expected = new Map(dangersOf({ state, player }).flatMap(({ player: opponent, rons }) => (
      action.tile in rons ? [[opponent, rons[action.tile]!]] : []
    )));
    const fail = (reason: string) => { throw new Error(`${reason}: イベント ${eventIndex}、${player}番の${action.tile}`); };

    const offered = core.pendingDecisions(core.applyAction(state, player, action).state)
      .filter(({ player: opponent, legal }) => opponent !== player && legal.some(({ type }) => type === "ron"))
      .map((decision) => decision.player);
    if (offered.sort().join() !== [...expected.keys()].sort().join()) fail("コアが許したロンと違う");

    const isUnanswered = ({ type }: RoundRecord["events"][number]) => type !== "responded";
    const rest = round.events.slice(eventIndex + 1);
    const answers = rest.slice(0, rest.findIndex(isUnanswered));
    const declared = answers.flatMap((event) => (event.type === "responded" && event.action.type === "ron" ? [event.player] : []));
    if (!declared.every((opponent) => expected.has(opponent))) fail("正解にないロンが牌譜にある");
    if (declared.length === 1 || declared.length === 2) {
      const wins = outcome.type === "win" ? outcome.wins : [];
      if (wins.map(({ winner }) => winner).sort().join() !== [...declared].sort().join()) fail("和了した人が違う");
      for (const { winner, value } of wins) {
        if ((value.points as { ron: number }).ron !== expected.get(winner)) fail("ロンの点数が違う");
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

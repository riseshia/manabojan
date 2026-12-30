import { type CoreEvent, type RoundState, core } from "../../bakeoff/claude/index.ts";
import { emit } from "../../bakeoff/claude/events.ts";
import type { Action, PlayerIndex, RoundResult } from "../../bakeoff/contract/types.ts";
import type { RoundRecord } from "./record.ts";

export type Decision = { eventIndex: number; player: PlayerIndex; action: Action; state: RoundState };

export function stateAfter(state: RoundState | null, event: CoreEvent): RoundState {
  return state ? emit({ state, events: [] }, event).state : core.replay([event]);
}

function choiceOf(event: CoreEvent): { player: PlayerIndex; action: Action } | null {
  switch (event.type) {
    case "discarded": {
      const { player, tile, tsumogiri, riichi } = event;
      return { player, action: { type: "discard", tile, tsumogiri, riichi } };
    }
    case "responded":
      return { player: event.player, action: event.action };
    case "ankanDeclared":
      return { player: event.player, action: { type: "ankan", kind: event.kind } };
    case "kakanDeclared":
      return { player: event.player, action: { type: "kakan", tile: event.tile } };
    case "winDeclared":
      return { player: event.player, action: { type: "tsumo" } };
    case "kyuushuDeclared":
      return { player: event.player, action: { type: "kyuushu" } };
    default:
      return null;
  }
}

/** 決定した瞬間の状態と、そのとき選んだ行動 */
export function* decisionsOf({ events }: Pick<RoundRecord, "events">): Generator<Decision> {
  let state: RoundState | null = null;
  let asked: RoundState | null = null;
  for (const [eventIndex, event] of events.entries()) {
    const choice = choiceOf(event);
    if (choice) yield { eventIndex, ...choice, state: asked! };
    // 明槓・加槓のドラは打牌を選んだ後、打牌イベントの前にめくれる。選ぶ時点ではまだ見えていない。
    const isRevealedByDiscard = event.type === "doraRevealed" && state?.phase.type === "turn";
    state = stateAfter(state, event);
    if (!isRevealedByDiscard) asked = state;
  }
}

export function resultOf({ events }: Pick<RoundRecord, "events">): RoundResult {
  const last = events.at(-1);
  if (last?.type !== "roundEnded") throw new Error("終了していない局");
  return last.result;
}

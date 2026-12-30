import { isRed, kindOf } from "../../../claude/tiles.ts";
import type { Action } from "../../../contract/types.ts";
import type { SampleInput } from "../../../../selfplay/src/samples.ts";
import { boardOf } from "../board.ts";
import { type DangerModel, createCaseReader } from "../features.ts";
import { isYaochu } from "../hand.ts";
import { type Network, run } from "../network.ts";

type Candidate = { action: Action; features: Record<string, number> };

/** AkaFoxの選択を真似る材料。予測には使わず、分岐で予測を点検するときのみ使う */
export function candidatesOf(input: SampleInput, danger: DangerModel): Candidate[] {
  const read = createCaseReader(input, danger);
  const { doraCounts } = boardOf(input);
  return input.legalActions.flatMap((action) => {
    if (action.type === "tsumo" || action.type === "ron" || action.type === "kyuushu") return [];
    const face = action.type === "discard" ? action.tile : null;
    const kind = face === null ? null : kindOf(face);
    return [{
      action,
      features: {
        ...read(action).values,
        discardsRed: face !== null && isRed(face) ? 1 : 0,
        discardsDora: kind === null ? 0 : doraCounts[kind]!,
        discardsYaochu: kind !== null && isYaochu(kind) ? 1 : 0,
        discardsHonor: kind !== null && kind >= 27 ? 1 : 0,
        discardsDrawn: action.type === "discard" && action.tsumogiri ? 1 : 0,
        declaresRiichi: action.type === "discard" && action.riichi ? 1 : 0,
      },
    }];
  });
}

export function chooseLikeClone(input: SampleInput, danger: DangerModel, clone: Network): Action {
  const win = input.legalActions.find(({ type }) => type === "tsumo" || type === "ron");
  if (win) return win;
  if (input.legalActions.length === 1) return input.legalActions[0]!;
  let best: { action: Action; score: number } | null = null;
  for (const { action, features } of candidatesOf(input, danger)) {
    const score = run(clone, Object.values(features))[0]!;
    if (!best || score > best.score) best = { action, score };
  }
  return best!.action;
}

import { core } from "@core";
import type { PlayerView, TileFace } from "@contract";

/** 比べる基準: シャンテン最小 → 受け入れ最多だけを見る打牌。simpleCpuの打牌の規則がこれに当たる */
export function simpleDiscard(view: PlayerView): TileFace {
  const action = core.simpleCpu({ ...view, legalActions: view.legalActions.filter(({ type }) => type === "discard") });
  if (action.type !== "discard") throw new Error("타패 결정이 아니다");
  return action.tile;
}

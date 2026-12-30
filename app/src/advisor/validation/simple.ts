import { core } from "@core";
import type { PlayerView, TileFace } from "@contract";

/** 비교 기준: 샹텐 최소 → 유효패 최다만 보는 타패. simpleCpu의 타패 규칙이 바로 이것이다 */
export function simpleDiscard(view: PlayerView): TileFace {
  const action = core.simpleCpu({ ...view, legalActions: view.legalActions.filter(({ type }) => type === "discard") });
  if (action.type !== "discard") throw new Error("타패 결정이 아니다");
  return action.tile;
}

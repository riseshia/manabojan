import type { WinContext } from "../../contract/types.ts";
import type { AnyCore } from "../round.ts";

export type RuleCase = {
  title: string;
  /** plan.md 2장에서 †(미확인)로 표시한 항목에 기대면 그 내용. 실패하면 구현보다 규칙을 먼저 확인한다. */
  unverifiedRule?: string;
  run(core: AnyCore): void;
};

/** 5판 미만 계산에 도라가 끼지 않도록, 쓰지 않는 패를 가리키는 표시패 */
export const NEUTRAL_CONTEXT: WinContext = {
  method: "ron",
  seatWind: 1,
  roundWind: 0,
  riichi: "none",
  ippatsu: false,
  rinshan: false,
  chankan: false,
  lastTile: false,
  firstTurn: false,
  doraIndicators: ["6z"],
  uraIndicators: ["6z"],
};

/** 핑후·탕야오 3-6통 대기. 비친 론 2000점, 친 론 2900점 */
export const TANPIN_36P = "234567m234s88s45p";
export const TANPIN_36P_OTHER = "345678m678s22s45p";
/** 1삭이면 삼색·찬타, 4삭이면 다마에서 역 없음 */
export const CHANTA_14S = "123789m123p55z23s";

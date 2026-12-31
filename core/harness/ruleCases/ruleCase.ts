import type { WinContext } from "../../contract.ts";
import type { AnyCore } from "../round.ts";

export type RuleCase = {
  title: string;
  /** docs/core-contract.mdの0章で†(未確認)とした項目に頼る場合はその内容。失敗したら実装より先にルールを確認する。 */
  unverifiedRule?: string;
  run(core: AnyCore): void;
};

/** 5翻未満の計算にドラが絡まないよう、使わない牌を指す表示牌 */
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

/** ピンフ・タンヤオの3-6筒待ち。子のロン2000点、親のロン2900点 */
export const TANPIN_36P = "234567m234s88s45p";
export const TANPIN_36P_OTHER = "345678m678s22s45p";
/** 1索なら三色・チャンタ、4索ならダマで役なし */
export const CHANTA_14S = "123789m123p55z23s";

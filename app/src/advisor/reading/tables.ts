import type { TileKind } from "@contract";

/** 三元牌、自分の役の風、客風、1と9、2と8、3と7、4〜6 */
export const CLASSES = 7;
export const BANDS = 3;
/** 字牌、1と9、2と8、3と7、4〜6 */
export const WAIT_CLASSES = 5;

/**
 * 相手の捨て牌と動きの表。相手一人ずつの打ち方ではなく、対局の平均。
 * pon、chi、waitは、見えない牌が均等に切られるとしたときの割合に掛ける倍率。
 */
export type Tables = {
  /** callCellOfの順 */
  pon: number[];
  chi: number[];
  /** waitCellOfの順 */
  wait: number[];
  /** [自分のリーチの有無][巡目] 一巡のあいだに、初めて相手のリーチが掛かる割合 */
  riichiRates: number[][];
  /** [自分のリーチの有無 × 2 + 相手のリーチの有無][巡目] 自分の打牌以外で、ほかの人がアガる割合 */
  endRates: number[][];
  /** [相手のリーチの有無 × 2 + 自分が親か] そのとき払う点の平均(ほかの人どうしの放銃なら0) */
  endLoss: number[];
  /** [テンパイか × 2 + 相手のリーチの有無] 流局で払う点の平均。受け取るなら負 */
  drawLoss: number[];
};

const rankGroupOf = (kind: TileKind) => Math.min(kind % 9, 8 - (kind % 9), 3);
export function classOf(kind: TileKind, seatWind: number, roundWind: number): number {
  if (kind >= 31) return 0;
  if (kind >= 27) return kind === 27 + seatWind || kind === 27 + roundWind ? 1 : 2;
  return 3 + rankGroupOf(kind);
}
export const waitClassOf = (kind: TileKind) => (kind >= 27 ? 0 : 1 + rankGroupOf(kind));
export const bandOf = (turn: number) => (turn <= 5 ? 0 : turn <= 10 ? 1 : 2);
export const callCellOf = (calls: number, tileClass: number, band: number, isThreatened: boolean) =>
  ((Math.min(2, calls) * CLASSES + tileClass) * BANDS + band) * 2 + Number(isThreatened);
export const waitCellOf = (isRiichi: boolean, waitClass: number, isThreatened: boolean) => (Number(isRiichi) * WAIT_CLASSES + waitClass) * 2 + Number(isThreatened);

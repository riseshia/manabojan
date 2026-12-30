import type { ActionKind, SeatScene, Side, TableScene } from "../table/types.ts";
import { SIDES } from "./layout.ts";

export type Callout = { side: Side; kind: Exclude<ActionKind, "kyuushu" | "pass"> };

/** リーチは声を聞かせてから牌を切る。その間、牌の動きを待たせる */
export const RIICHI_HOLD_MS = 500;

function calloutOf(before: SeatScene, after: SeatScene): Callout["kind"] | null {
  if (before.riichi === "none" && after.riichi !== "none") return "riichi";
  const meld = after.melds.find((candidate, index) => candidate.tiles.length !== before.melds[index]?.tiles.length);
  if (!meld) return null;
  if (meld.tiles.length === 4) return "kan";
  // 赤5は0で表されるので、数字ではなく5として比べる
  const kinds = new Set(meld.tiles.map(({ face }) => face?.replace("0", "5")));
  return kinds.size === 1 ? "pon" : "chi";
}

/** 直前の場面との差から、いま宣言されたものを読み取る */
export function calloutsBetween(before: TableScene, after: TableScene): Callout[] {
  // 新しい局や、振り返りで離れた場面へ飛んだときの差は宣言ではない
  const drawnCount = before.wallCount - after.wallCount;
  if (before.roundWind !== after.roundWind || before.roundNumber !== after.roundNumber || before.honba !== after.honba || drawnCount < 0 || drawnCount > 1) return [];
  return SIDES.flatMap((side) => {
    const kind = calloutOf(before.seats[side], after.seats[side]);
    return kind ? [{ side, kind }] : [];
  });
}

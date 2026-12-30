import type { SeatScene, Side, TableScene } from "../table/types.ts";
import { SIDES } from "./layout.ts";

export type Callout = { side: Side; text: "リーチ" | "チー" | "ポン" | "カン" | "ロン" | "ツモ" };

function calloutOf(before: SeatScene, after: SeatScene): Callout["text"] | null {
  if (before.riichi === "none" && after.riichi !== "none") return "リーチ";
  const meld = after.melds.find((candidate, index) => candidate.tiles.length !== before.melds[index]?.tiles.length);
  if (!meld) return null;
  if (meld.tiles.length === 4) return "カン";
  // 赤5は0で表されるので、数字ではなく5として比べる
  const kinds = new Set(meld.tiles.map(({ face }) => face?.replace("0", "5")));
  return kinds.size === 1 ? "ポン" : "チー";
}

/** 直前の場面との差から、いま宣言されたものを読み取る */
export function calloutsBetween(before: TableScene, after: TableScene): Callout[] {
  // 新しい局や、振り返りで離れた場面へ飛んだときの差は宣言ではない
  const drawnCount = before.wallCount - after.wallCount;
  if (before.roundLabel !== after.roundLabel || before.honba !== after.honba || drawnCount < 0 || drawnCount > 1) return [];
  return SIDES.flatMap((side) => {
    const text = calloutOf(before.seats[side], after.seats[side]);
    return text ? [{ side, text }] : [];
  });
}

import type { TableScene, TableWin } from "../table/types";
import { calloutsBetween, RIICHI_HOLD_MS } from "../table3d/callouts";
import { SIDES } from "../table3d/layout";
import type { EffectName, VoiceName } from "./player";

/** atは場面が変わってからのミリ秒 */
export type Cues = { effects: { name: EffectName; at: number }[]; voices: { name: VoiceName; at: number }[] };

/** 上家の打牌と自分のツモは同時に起こるので、音をずらす */
const DRAW_GAP_MS = 110;
/** 声が重ならない間隔 */
const VOICE_GAP_MS = 550;
const AFTER_DISCARD_MS = 150;

/** 直前の場面との差から、鳴らす音を読み取る。landingは牌が動き始めてから卓に着くまで */
export function cuesBetween(before: TableScene, after: TableScene, wins: TableWin[], landing: number): Cues {
  if (before.roundWind !== after.roundWind || before.roundNumber !== after.roundNumber || before.honba !== after.honba) return { effects: [], voices: [] };
  const isDiscarded = SIDES.some((side) => after.seats[side].river.length > before.seats[side].river.length);
  const { drawn } = after.seats.me;
  const isDrawn = drawn !== null && drawn.key !== before.seats.me.drawn?.key;
  // ダブロンのように同じ宣言が重なっても、声は1回だけにする
  const declared = new Set<VoiceName>([...calloutsBetween(before, after), ...wins].map(({ kind }) => kind));
  const isRiichi = declared.delete("riichi");
  const landedAt = (isRiichi ? RIICHI_HOLD_MS : 0) + landing;
  const repliedAt = isRiichi ? landedAt + AFTER_DISCARD_MS : 0;
  return {
    effects: [
      ...(isDiscarded ? [{ name: "discard", at: landedAt } as const] : []),
      ...(isDrawn ? [{ name: "draw", at: landedAt + (isDiscarded ? DRAW_GAP_MS : 0) } as const] : []),
    ],
    voices: [
      ...(isRiichi ? [{ name: "riichi", at: 0 } as const] : []),
      ...[...declared].map((name, i) => ({ name, at: repliedAt + i * VOICE_GAP_MS })),
    ],
  };
}

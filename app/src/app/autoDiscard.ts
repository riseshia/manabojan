import type { PlayerView } from "@contract";
import { hasChoice } from "./choice";

/** 引いた牌を見る時間 */
export const AUTO_DISCARD_MS = 1000;

/** リーチのあとの、引いた牌を切るしかない番か */
export const isOnlyTsumogiri = ({ me, players, legalActions }: PlayerView) =>
  players[me].riichi.status === "accepted" && legalActions.some(({ type }) => type === "discard") && !hasChoice(legalActions);

/** 少し待って、引いた牌を切る。戻り値を呼ぶと取り消す */
export function waitToDiscard(view: PlayerView, onDiscard: () => void): (() => void) | undefined {
  if (!isOnlyTsumogiri(view)) return;
  const timer = setTimeout(onDiscard, AUTO_DISCARD_MS);
  return () => clearTimeout(timer);
}

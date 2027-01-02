import { core } from "@core";
import type { Hand, TileKind } from "@contract";
import { type Sight, heldTiles } from "./sight";
import { countKinds, isHonor, isMenzen, kindOf } from "./tiles";

/** 手の中に一枚だけあり、もう面子にも雀頭にもならない牌か。加槓できる牌は除く */
export function isDeadTile(kind: TileKind, { view, unseen }: Sight): boolean {
  const held = countKinds(heldTiles(view));
  if (held[kind] !== 1 || unseen[kind]! > 0) return false;
  if (view.hand.melds.some(({ tiles }) => tiles.every((tile) => kindOf(tile) === kind))) return false;
  if (isHonor(kind)) return true;
  const rank = kind % 9;
  const isLeft = (at: number) => at >= 0 && at < 9 && held[kind - rank + at]! + unseen[kind - rank + at]! > 0;
  return [rank - 2, rank - 1, rank].every((from) => [0, 1, 2].some((offset) => !isLeft(from + offset)));
}

/** 国士無双が、ほかの形とあまり変わらない近さにあるか */
export function isNearKokushi(hand: Hand): boolean {
  if (!isMenzen(hand)) return false;
  const { kokushi, standard, chiitoi } = core.shanten(hand);
  return kokushi !== null && kokushi <= Math.min(standard, chiitoi ?? standard) + 1;
}

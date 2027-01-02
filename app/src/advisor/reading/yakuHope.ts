import type { MeldSet } from "./melds";
import type { TileKind } from "@contract";

const KINDS = 34;
/** 役に合わない牌が手の中にこれより多ければ、その役は見込まない */
const MAX_MISFITS = 3;
/** 一気通貫と三色に要る9枚のうち、これだけそろっていれば見込む */
const MIN_RUN_TILES = 6;
const isYaochu = (kind: TileKind) => kind >= 27 || kind % 9 === 0 || kind % 9 === 8;

/**
 * 鳴いた手に、役が付く見込みがあるか。見込みのない鳴きはアガれず、手の数だけを何倍にもするので、作らない。
 * テンパイ料だけを取りに行く鳴きは、これで数えなくなる。
 */
export function hasYakuHope(concealed: Uint8Array, { melds, counts }: MeldSet, seatWind: number, roundWind: number): boolean {
  const isYakuhai = (kind: TileKind) => kind >= 31 || kind === 27 + seatWind || kind === 27 + roundWind;
  let [yaochu, middles, pairs, honors] = [0, 0, 0, 0];
  const bySuit = [0, 0, 0];
  for (let kind = 0; kind < KINDS; kind++) {
    const held = concealed[kind]!;
    if (held === 0) continue;
    if (held >= 2) {
      pairs++;
      if (isYakuhai(kind)) return true;
    }
    if (isYaochu(kind)) yaochu += held;
    if (kind >= 27) honors += held;
    else {
      bySuit[(kind / 9) | 0]! += held;
      if (kind % 9 >= 3 && kind % 9 <= 5) middles += held;
    }
  }
  const suits = new Set<number>();
  let [isSimple, isOutside, hasChi] = [true, true, false];
  for (const { type, kind } of melds) {
    const ends = type === "chi" ? kind % 9 === 0 || kind % 9 === 6 : isYaochu(kind);
    if (type !== "chi" && isYakuhai(kind)) return true;
    if (ends) isSimple = false;
    else isOutside = false;
    if (type === "chi") hasChi = true;
    if (kind < 27) suits.add((kind / 9) | 0);
  }
  if (isSimple && yaochu <= MAX_MISFITS) return true;
  if (isOutside && middles <= MAX_MISFITS - 1) return true;
  if (!hasChi && pairs >= 4 - melds.length) return true;
  const total = bySuit[0]! + bySuit[1]! + bySuit[2]!;
  for (let suit = 0; suit < 3; suit++) if ([...suits].every((each) => each === suit) && total - bySuit[suit]! <= MAX_MISFITS) return true;
  const owned = (kinds: TileKind[]) => kinds.reduce((sum, kind) => sum + Number(concealed[kind]! + counts[kind]! > 0), 0);
  for (let suit = 0; suit < 3; suit++) if (owned([0, 1, 2, 3, 4, 5, 6, 7, 8].map((rank) => suit * 9 + rank)) > MIN_RUN_TILES) return true;
  for (let rank = 0; rank < 7; rank++) if (owned([0, 9, 18].flatMap((start) => [start + rank, start + rank + 1, start + rank + 2])) > MIN_RUN_TILES) return true;
  return false;
}

import type { PlayerIndex, TileKind } from "@contract";
import { DANGER_RATES, MAX_DEAL_IN, OPEN_HAND_FACTORS, SHOWN_DORA_THREAT } from "./constants";
import { dangerOf } from "./danger";
import { type Sight, genbutsuOf, passedSinceChange } from "./sight";
import { doraKindOf, isDragon, isHonor, isRed, isYaochu, kindOf, shifted } from "./tiles";
import type { DangerByOpponent } from "./types";

/** 이 타패로 이 사람에게 쏘일 확률과, 그때 잃는 점수의 분포 */
export type Exposure = {
  player: PlayerIndex;
  rate: number;
  loss: "riichi" | "open" | "openDora";
  /** 울기만 한 사람일 때 위험을 키우는 까닭 */
  cause: "suit" | "dora" | null;
};

const LAST_TURN = 18;
const EDGE = 0;
const MANY_MELDS = 3;

/** 1·9, 2·8, 3·7, 4~6 */
const rankGroupOf = (kind: TileKind) => Math.min(kind % 9, 8 - (kind % 9), 3);
const suitOf = (kind: TileKind) => Math.floor(kind / 9);

/** 그 사람에게 아직 남아 있는 양면 대기의 수(많아야 18). 하나가 통과할 때마다 남은 것에 걸려 있을 확률이 오른다 */
function openRyanmenCount({ unseen }: Sight, safe: ReadonlyMap<TileKind, unknown>): number {
  let count = 0;
  for (let low = 0; low < 27; low++) {
    const high = shifted(low, 3);
    if (high !== null && !safe.has(low) && !safe.has(high) && unseen[low + 1]! > 0 && unseen[low + 2]! > 0) count++;
  }
  return count;
}

/** 상대 한 명에게 어떤 패가 쏘일 확률을 구하는 함수. 보이는 정보만 쓴다 */
export function exposureTo(sight: Sight, player: PlayerIndex, turn: number): (kind: TileKind, known?: DangerByOpponent) => Exposure {
  const { view, unseen } = sight;
  const { melds, riichi } = view.players[player];
  const open = melds.filter(({ type }) => type !== "ankan");
  const isRiichi = riichi.status !== "none";
  const rates = DANGER_RATES[isRiichi ? "riichi" : open.length > 0 ? "open" : "closed"];
  const passed = passedSinceChange(sight, player);
  const lines = openRyanmenCount(sight, genbutsuOf(sight, player));
  const elapsed = Math.min(LAST_TURN, turn) / 10;
  const doras = view.doraIndicators.map(doraKindOf);
  const openTiles = open.flatMap(({ tiles }) => tiles);
  const suits = new Set(openTiles.map(kindOf).filter((kind) => !isHonor(kind)).map(suitOf));
  /** 세 번 이상 울었는데 자패를 빼면 한 색뿐이다 */
  const isOneSuit = !isRiichi && open.length >= MANY_MELDS && suits.size === 1;
  const isYakuhai = (kind: TileKind) =>
    isDragon(kind) || kind === 27 + ((player - view.dealer + 4) % 4) || kind === 27 + view.roundWind;
  const hasYakuhai = open.some(({ tiles }) => isYakuhai(kindOf(tiles[0]!)));
  const isTanyao = open.length > 0 && openTiles.every((tile) => !isYaochu(kindOf(tile)));
  /** 見えている副露のドラの翻数。赤5がドラなら2翻、表示牌が重なればその分だけ増える */
  const shownDora = melds.flatMap(({ tiles }) => tiles)
    .reduce((han, tile) => han + (isRed(tile) ? 1 : 0) + doras.filter((dora) => dora === kindOf(tile)).length, 0);
  const loss = isRiichi || open.length === 0 ? "riichi" : shownDora >= SHOWN_DORA_THREAT ? "openDora" : "open";

  /** 울어 둔 몸통을 보고 짐작하는 몫 */
  function meldFactor(kind: TileKind): number {
    if (isRiichi || open.length === 0) return 1;
    const at = Math.min(open.length, MANY_MELDS) - 1;
    const { melds: byMelds, turn: slopes, yakuhai, tanyao, tanyaoYaochu, oneSuit, otherSuit } = OPEN_HAND_FACTORS;
    let factor = byMelds[at]! * elapsed ** slopes[at]!;
    // 역이 이미 있거나 탕야오로 보이면 텐파이하는 대로 론할 수 있다.
    if (hasYakuhai) factor *= yakuhai;
    if (isTanyao) factor *= isYaochu(kind) ? tanyao * tanyaoYaochu : tanyao;
    if (isOneSuit && !isHonor(kind)) factor *= suits.has(suitOf(kind)) ? oneSuit : otherSuit;
    return factor;
  }

  return (kind, known) => {
    const { label, shapes } = known ?? dangerOf(sight, player, kind);
    const isDora = doras.includes(kind);
    const cause = isOneSuit && suits.has(suitOf(kind)) ? "suit" : isDora ? "dora" : null;
    const exposed = (rate: number): Exposure => ({ player, rate: Math.min(MAX_DEAL_IN, rate), loss, cause });
    if (label === "genbutsu" || passed.has(kind)) return exposed(0);
    const left = Math.max(0, Math.min(3, unseen[kind]!));
    const group = rankGroupOf(kind);
    let rate = elapsed ** rates.turn * meldFactor(kind);
    if (label === "honor") return exposed(rate * rates.honor[left]! * (isDora ? rates.honorDora : 1));
    if (label === "suji" || label === "kabe") {
      rate *= rates[label][group]! * (group === EDGE ? rates.leftEdge : rates.leftInner)[left]!;
    } else {
      const ryanmen = shapes.reduce((sum, { shape, combinations }) => sum + (shape === "ryanmen" ? combinations : 0), 0);
      rate *= (label === "katasuji" ? rates.katasuji : rates.musuji[group]!) *
        rates.ryanmen ** (Math.min(32, ryanmen) / 16 - 1) * (Math.max(2, lines) / 10) ** rates.lines;
    }
    const isNearDora = doras.some((dora) => [-2, -1, 1, 2].some((offset) => shifted(kind, offset) === dora));
    return exposed(rate * (isDora ? rates.dora : isNearDora ? rates.nearDora : 1));
  };
}

import type { PlayerIndex, TileKind } from "@contract";
import { DANGER_RATES, MAX_DEAL_IN, OPEN_HAND_FACTORS, SHOWN_DORA_THREAT } from "./constants";
import { dangerOf } from "./danger";
import { type Sight, genbutsuOf, passedSinceChange } from "./sight";
import { doraKindOf, isDragon, isHonor, isRed, isYaochu, kindOf, shifted } from "./tiles";
import type { DangerByOpponent } from "./types";

/** この打牌でこの人に放銃する確率と、そのとき失う点数の分布 */
export type Exposure = {
  player: PlayerIndex;
  rate: number;
  loss: "riichi" | "open" | "openDora";
  /** 鳴いただけの人の場合に、危険を大きくする理由 */
  cause: "suit" | "dora" | null;
};

const LAST_TURN = 18;
const EDGE = 0;
const MANY_MELDS = 3;

/** 1·9, 2·8, 3·7, 4~6 */
const rankGroupOf = (kind: TileKind) => Math.min(kind % 9, 8 - (kind % 9), 3);
const suitOf = (kind: TileKind) => Math.floor(kind / 9);

/** その人にまだ残っている両面待ちの数(多くて18)。一つ通るたびに、残りで当たる確率が上がる */
function openRyanmenCount({ unseen }: Sight, safe: ReadonlyMap<TileKind, unknown>): number {
  let count = 0;
  for (let low = 0; low < 27; low++) {
    const high = shifted(low, 3);
    if (high !== null && !safe.has(low) && !safe.has(high) && unseen[low + 1]! > 0 && unseen[low + 2]! > 0) count++;
  }
  return count;
}

/** 相手1人に、ある牌で放銃する確率を求める関数。見えている情報だけを使う */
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
  /** 3回以上鳴いていて、字牌を除くと一色しかない */
  const isOneSuit = !isRiichi && open.length >= MANY_MELDS && suits.size === 1;
  const isYakuhai = (kind: TileKind) =>
    isDragon(kind) || kind === 27 + ((player - view.dealer + 4) % 4) || kind === 27 + view.roundWind;
  const hasYakuhai = open.some(({ tiles }) => isYakuhai(kindOf(tiles[0]!)));
  const isTanyao = open.length > 0 && openTiles.every((tile) => !isYaochu(kindOf(tile)));
  /** 見えている副露のドラの翻数。赤5がドラなら2翻、表示牌が重なればその分だけ増える */
  const shownDora = melds.flatMap(({ tiles }) => tiles)
    .reduce((han, tile) => han + (isRed(tile) ? 1 : 0) + doras.filter((dora) => dora === kindOf(tile)).length, 0);
  const loss = isRiichi || open.length === 0 ? "riichi" : shownDora >= SHOWN_DORA_THREAT ? "openDora" : "open";

  /** 鳴いたメンツから推し量る分 */
  function meldFactor(kind: TileKind): number {
    if (isRiichi || open.length === 0) return 1;
    const at = Math.min(open.length, MANY_MELDS) - 1;
    const { melds: byMelds, turn: slopes, yakuhai, tanyao, tanyaoYaochu, oneSuit, otherSuit } = OPEN_HAND_FACTORS;
    let factor = byMelds[at]! * elapsed ** slopes[at]!;
    // 役がすでにあるか、タンヤオに見えるなら、テンパイすればすぐロンできる。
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

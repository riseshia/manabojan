import type { PlayerIndex, TileFace, YakuId } from "@contract";
import type { Candidate, Place, WaitShape } from "../advisor/types";
import { type TermId } from "./glossary";
import { join, line, num, term, tile, tiles } from "./inline";
import type { Inline } from "./types";

const YAKU_NAMES: Partial<Record<YakuId, string>> = {
  riichi: "リーチ", doubleRiichi: "ダブルリーチ", menzenTsumo: "ツモ", pinfu: "ピンフ", tanyao: "タンヤオ", iipeikou: "イーペーコー",
  ittsuu: "イッツー", chanta: "チャンタ", junchan: "ジュンチャン",
  toitoi: "トイトイ", sanankou: "サンアンコー", honroutou: "ホンロートー", chiitoitsu: "チートイツ",
  honitsu: "ホンイツ", chinitsu: "チンイツ", ryanpeikou: "リャンペーコー", sankantsu: "サンカンツ", ippatsu: "リーチ一発",
  rinshan: "リンシャン", chankan: "チャンカン", haitei: "ハイテイ", houtei: "ホウテイ",
};

/** 역만은 어떤 역이든 충분하므로 이름을 하나로 뭉친다 */
export function yakuName(id: YakuId, seat: number, round: number): Inline[] {
  switch (id) {
    case "yakuhaiHaku": return [tile("5z")];
    case "yakuhaiHatsu": return [tile("6z")];
    case "yakuhaiChun": return [tile("7z")];
    case "yakuhaiSeat": return [tile(`${seat + 1}z`)];
    case "yakuhaiRound": return [tile(`${round + 1}z`)];
    case "sanshokuDoujun": return [term("sanshokuDoujun")];
    case "sanshokuDoukou": return [term("sanshokuDoukou")];
    case "shousangen": return [term("shousangen")];
    default: return YAKU_NAMES[id] ? line`${YAKU_NAMES[id]}` : [term("yakuman")];
  }
}

const SEAT_TERMS: readonly TermId[] = ["oya", "nancha", "shaacha", "peecha"];

export function seatName(player: PlayerIndex, dealer: PlayerIndex): Inline {
  return term(SEAT_TERMS[(player - dealer + 4) % 4]!);
}

const SHANTEN_TERMS: readonly TermId[] = ["tenpai", "iishanten", "ryanshanten", "sanshanten"];

export function shantenName(shanten: number): Inline[] {
  const id = SHANTEN_TERMS[shanten];
  return id ? [term(id)] : line`${shanten}シャンテン`;
}

export function placeName(place: Place): Inline[] {
  return place === 1 ? [term("top")] : [num(place, "着")];
}

const SHAPE_TERMS: Record<WaitShape, TermId> = {
  ryanmen: "ryanmen", kanchan: "kanchan", penchan: "penchan", shanpon: "shanpon", tanki: "tanki",
};
export const shapeName = (shape: WaitShape): Inline => term(SHAPE_TERMS[shape]);

/** 6索切り, 5萬切りリーチ, 5萬切り（ダマ）, ポン → 9萬切り */
export function candidateTitle({ steps }: Candidate, candidates: Candidate[]): Inline[] {
  const canRiichi = (tile: TileFace) => candidates.some(({ steps: [first] }) =>
    first.type === "discard" && first.riichi && first.tile === tile);
  return join(steps.map((action): Inline[] => {
    switch (action.type) {
      case "discard": return line`${tile(action.tile)}切り${action.riichi ? "リーチ" : canRiichi(action.tile) ? "（ダマ）" : ""}`;
      case "pon": return line`ポン`;
      case "chi": return line`${tiles(action.use)}でチー`;
      case "pass": return line`スルー`;
      case "tsumo": return line`ツモ`;
      case "ron": return line`ロン`;
      default: return line`カン`;
    }
  }), " → ");
}

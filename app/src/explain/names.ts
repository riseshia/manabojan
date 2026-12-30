import type { PlayerIndex, TileFace, YakuId } from "@contract";
import type { Candidate, Place, WaitShape } from "../advisor/types";
import { DEFAULT_LANG, type Lang } from "../i18n/lang";
import { type TermId } from "./glossary";
import { join, line, num, rankReading, term, tile, tiles } from "./inline";
import type { Inline } from "./types";

const YAKU_NAMES_JA = {
  riichi: "リーチ", doubleRiichi: "ダブルリーチ", menzenTsumo: "ツモ", pinfu: "ピンフ", tanyao: "タンヤオ", iipeikou: "イーペーコー",
  ittsuu: "イッツー", chanta: "チャンタ", junchan: "ジュンチャン",
  toitoi: "トイトイ", sanankou: "サンアンコー", honroutou: "ホンロートー", chiitoitsu: "チートイツ",
  honitsu: "ホンイツ", chinitsu: "チンイツ", ryanpeikou: "リャンペーコー", sankantsu: "サンカンツ", ippatsu: "リーチ一発",
  rinshan: "リンシャン", chankan: "チャンカン", haitei: "ハイテイ", houtei: "ホウテイ",
} as const satisfies Partial<Record<YakuId, string>>;
type NamedYaku = keyof typeof YAKU_NAMES_JA;
const YAKU_NAMES: Record<Lang, Record<NamedYaku, string>> = {
  ja: YAKU_NAMES_JA,
  ko: {
    riichi: "리치", doubleRiichi: "더블리치", menzenTsumo: "멘젠쯔모", pinfu: "핑후", tanyao: "탕야오", iipeikou: "이페코",
    ittsuu: "잇츠", chanta: "찬타", junchan: "준찬",
    toitoi: "또이또이", sanankou: "산안코", honroutou: "혼로토", chiitoitsu: "치또이츠",
    honitsu: "혼이츠", chinitsu: "친이츠", ryanpeikou: "량페코", sankantsu: "산깡츠", ippatsu: "잇파츠",
    rinshan: "린샨", chankan: "창깡", haitei: "하이테이", houtei: "호테이",
  },
};
const isNamed = (id: YakuId): id is NamedYaku => id in YAKU_NAMES_JA;

/** 역만은 어떤 역이든 충분하므로 이름을 하나로 뭉친다 */
export function yakuName(id: YakuId, seat: number, round: number, lang: Lang = DEFAULT_LANG): Inline[] {
  switch (id) {
    case "yakuhaiHaku": return [tile("5z")];
    case "yakuhaiHatsu": return [tile("6z")];
    case "yakuhaiChun": return [tile("7z")];
    case "yakuhaiSeat": return [tile(`${seat + 1}z`)];
    case "yakuhaiRound": return [tile(`${round + 1}z`)];
    case "sanshokuDoujun": return [term("sanshokuDoujun")];
    case "sanshokuDoukou": return [term("sanshokuDoukou")];
    case "shousangen": return [term("shousangen")];
    default: return isNamed(id) ? line`${YAKU_NAMES[lang][id]}` : [term("yakuman")];
  }
}

const SEAT_TERMS: readonly TermId[] = ["oya", "nancha", "shaacha", "peecha"];

export function seatName(player: PlayerIndex, dealer: PlayerIndex): Inline {
  return term(SEAT_TERMS[(player - dealer + 4) % 4]!);
}

const SHANTEN_TERMS: readonly TermId[] = ["tenpai", "iishanten", "ryanshanten", "sanshanten"];

export function shantenName(shanten: number, lang: Lang = DEFAULT_LANG): Inline[] {
  const id = SHANTEN_TERMS[shanten];
  return id ? [term(id)] : line`${lang === "ja" ? `${shanten}シャンテン` : `${rankReading(shanten, lang)}샹텐`}`;
}

export function placeName(place: Place): Inline[] {
  return place === 1 ? [term("top")] : [num(place, "着")];
}

const SHAPE_TERMS: Record<WaitShape, TermId> = {
  ryanmen: "ryanmen", kanchan: "kanchan", penchan: "penchan", shanpon: "shanpon", tanki: "tanki",
};
export const shapeName = (shape: WaitShape): Inline => term(SHAPE_TERMS[shape]);

type StepNames = {
  discard: (tile: Inline, mode: "riichi" | "dama" | null) => Inline[];
  chi: (use: Inline) => Inline[];
  pon: string; pass: string; tsumo: string; ron: string; kan: string;
};
const STEP_NAMES: Record<Lang, StepNames> = {
  ja: {
    discard: (tile, mode) => line`${tile}切り${mode === "riichi" ? "リーチ" : mode === "dama" ? "（ダマ）" : ""}`,
    chi: (use) => line`${use}でチー`,
    pon: "ポン", pass: "スルー", tsumo: "ツモ", ron: "ロン", kan: "カン",
  },
  ko: {
    discard: (tile, mode) => mode === "riichi" ? line`${tile} 버리고 리치` : line`${tile} 버리기${mode === "dama" ? " (다마텐)" : ""}`,
    chi: (use) => line`${use}으로 치`,
    pon: "퐁", pass: "스루", tsumo: "쯔모", ron: "론", kan: "깡",
  },
};

/** 6索切り, 5萬切りリーチ, 5萬切り（ダマ）, ポン → 9萬切り */
export function candidateTitle({ steps }: Candidate, candidates: Candidate[], lang: Lang = DEFAULT_LANG): Inline[] {
  const names = STEP_NAMES[lang];
  const canRiichi = (tile: TileFace) => candidates.some(({ steps: [first] }) =>
    first.type === "discard" && first.riichi && first.tile === tile);
  return join(steps.map((action): Inline[] => {
    switch (action.type) {
      case "discard": return names.discard(tile(action.tile), action.riichi ? "riichi" : canRiichi(action.tile) ? "dama" : null);
      case "chi": return names.chi(tiles(action.use));
      case "pon": case "pass": case "tsumo": case "ron": return line`${names[action.type]}`;
      default: return line`${names.kan}`;
    }
  }), " → ");
}

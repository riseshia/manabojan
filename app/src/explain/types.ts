import type { TileFace } from "@contract";
import type { Candidate, Reason, ReasonCode, TileRef } from "../advisor/types";
import type { Lang } from "../i18n/lang";
import type { TermId } from "./glossary";

/** 数に付く単位の名前。画面に出す文字と読みは、rubyOfが言語に合わせて決める */
export type Unit = "枚" | "種" | "点" | "翻" | "符" | "通り" | "巡" | "着";

/** ふりがなはtile、term、numにだけ付けられる */
export type Inline =
  | PlainInline
  /** asは、用語の名前の代わりに画面に出すもの。役牌の「中」は、見た目は牌の名前で、意味は役牌になる */
  | { t: "term"; id: TermId; as?: PlainInline };

export type PlainInline =
  | { t: "text"; s: string }
  | { t: "tile"; face: TileFace } // 1枚の名前: 9索(キューソー)
  | { t: "tiles"; faces: TileFace[] } // 複数枚の形: 牌の絵。読みを付けない
  | { t: "num"; value: number; unit: Unit };

export type Sentence = {
  /** この文が伝える理由。結論や知らせのように、理由でない文はnull */
  code: ReasonCode | null;
  inlines: Inline[];
  level: "summary" | "detail";
  basis: Reason["basis"];
  /** basisを選んだ言語で書いたもの。「計算値」「推定」 */
  label?: string;
  evidence: TileRef[];
};

export type RankedLine = {
  rank: number;
  candidateId: string;
  /** 6索切り, ポン → 9萬切り */
  title: Inline[];
  headline: Sentence;
  /** 同じ行動(同じ牌での鳴き、スルー、リーチするか)の候補のうち、最も良いもの。行動だけを比べるときは、これだけを見せる */
  isBestOfAction: boolean;
};

/** 予測値の一行: アガリ率 約25%。すべて推定 */
export type ForecastLine = {
  id: "win" | "dealIn" | "dealInNow" | "points" | "han" | "yaku" | "top";
  label: Inline[];
  value: Inline[];
};

export type CandidateCard = {
  candidateId: string;
  title: Inline[];
  merits: Sentence[];
  demerits: Sentence[];
  /** リーチ者ごとの安全度。スジでは残る待ちも一緒に出る */
  safety: Sentence[];
  /** この選択が有利になる条件 */
  conditions: Sentence[];
  /** この行動を取ったときの予測。比べると順位が分かるので、ヒントのカードにはない */
  forecast: ForecastLine[];
};

/** 解説を見る前に見せるカード。推奨かどうか、ほかの候補より良いかは読み取れない */
export type HintCard = Pick<CandidateCard, "candidateId" | "title" | "merits" | "demerits" | "safety"> & {
  /** 「役がなく、アガれない」。demeritsには入れない */
  noYaku: Sentence | null;
};

export type Explanation = {
  lang: Lang;
  /** 推奨打牌に入る名前。同率なら複数 */
  recommended: Inline[][];
  /** 打牌：この一手 */
  discardVerdict: Inline[];
  /** 押し引き：意見が分かれる。リーチがなければnull */
  planVerdict: Inline[] | null;
  goal: Sentence;
  /** 今の局面の予測。1位の行動を取ったときの値 */
  forecast: ForecastLine[];
  /** 結論 → 決め手になる理由 → 比較 */
  summary: Sentence[];
  ranking: RankedLine[];
  cards: Record<Candidate["id"], CandidateCard>;
  /** 予測の前提、見積もりや暫定の順位についての知らせ、打ち方の設定で変わった推奨 */
  notices: Sentence[];
};

import type { TileFace } from "@contract";
import type { Candidate, Reason, ReasonCode, TileRef } from "../advisor/types";
import type { Lang } from "../i18n/lang";
import type { TermId } from "./glossary";

/** 수에 붙는 단위의 이름. 화면에 낼 글자와 읽기는 rubyOf가 언어에 맞춰 정한다 */
export type Unit = "枚" | "種" | "点" | "翻" | "符" | "通り" | "巡" | "着";

/** 후리가나는 tile, term, num에만 붙을 수 있다 */
export type Inline =
  | { t: "text"; s: string }
  | { t: "tile"; face: TileFace } // 한 장의 이름: 9索(キューソー)
  | { t: "tiles"; faces: TileFace[] } // 여러 장짜리 모양: 패 그림. 읽기를 붙이지 않는다
  | { t: "term"; id: TermId }
  | { t: "num"; value: number; unit: Unit };

export type Sentence = {
  /** 이 문장이 말하는 이유. 결론이나 알림처럼 이유가 아닌 문장은 null */
  code: ReasonCode | null;
  inlines: Inline[];
  level: "summary" | "detail";
  basis: Reason["basis"];
  /** basis를 고른 언어로 쓴 것: 計算値, 추정 */
  label?: string;
  evidence: TileRef[];
};

export type RankedLine = {
  rank: number;
  candidateId: string;
  /** 6索切り, ポン → 9萬切り */
  title: Inline[];
  headline: Sentence;
  /** 같은 행동(같은 패로 울기, 스루, 리치 여부)의 후보 중 가장 좋은 것. 행동만 비교할 때 이것만 보여준다 */
  isBestOfAction: boolean;
};

/** 예측값 한 줄: アガリ率 約25%. 전부 推定이다 */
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
  /** 리치자별 안전도. 스지에는 남는 대기가 함께 나온다 */
  safety: Sentence[];
  /** この選択が有利になる条件 */
  conditions: Sentence[];
  /** 이 행동을 했을 때의 예측. 비교하면 순위를 알 수 있으므로 힌트 카드에는 없다 */
  forecast: ForecastLine[];
};

/** 답을 보기 전에 보여주는 카드. 추천인지, 다른 후보보다 나은지는 읽어낼 수 없다 */
export type HintCard = Pick<CandidateCard, "candidateId" | "title" | "merits" | "demerits" | "safety"> & {
  /** 「役がなく、アガれない」. demerits에는 넣지 않는다 */
  noYaku: Sentence | null;
};

export type Explanation = {
  lang: Lang;
  /** 推奨打牌에 들어갈 이름. 동률이면 여러 개 */
  recommended: Inline[][];
  /** 打牌：この一手 */
  discardVerdict: Inline[];
  /** 押し引き：意見が分かれる. 리치가 없으면 null */
  planVerdict: Inline[] | null;
  goal: Sentence;
  /** 지금 국면의 예측: 1위 행동을 했을 때의 값 */
  forecast: ForecastLine[];
  /** 결론 → 결정적 이유 → 비교 */
  summary: Sentence[];
  ranking: RankedLine[];
  cards: Record<Candidate["id"], CandidateCard>;
  /** 推奨なし의 이유, 치/퐁 순위가 잠정이라는 알림, 성향으로 바뀐 추천 */
  notices: Sentence[];
};

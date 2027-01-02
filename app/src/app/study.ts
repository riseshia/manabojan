import type { Action, PlayerIndex, PlayerView } from "@contract";
import { advise, type Advice, type Candidate, NORMAL_STYLE } from "../advisor/index";
import { type Opponents, namesFrom } from "../cpu/characters";
import { explain, explainGuide, type Explanation, type GuideText } from "../explain/index";
import type { Lang } from "../i18n/lang";
import type { MatchMode } from "../match/match";

export type Study = { advice: Advice; explanation: Explanation; guide: GuideText; /** 下家、対面、上家の順 */ opponents: string[] };

/** 言語を切り替えても計算し直さないよう、どの言語の文も作っておく */
export type Studies = Record<Lang, Study>;

export type StudyRequest = { view: PlayerView; seated?: Opponents; mode: MatchMode; decision: number };
export type StudyResponse = { decision: number; studies: Studies | null };

/** seatedは名前を呼ぶためだけに使う。推奨は、だれが相手でも変わらない */
export function studiesOf(view: PlayerView, seated?: Opponents, mode: MatchMode = "east"): Studies | null {
  const advice = advise(view, NORMAL_STYLE, { isSingle: mode === "single" });
  if (!advice) return null;
  const studyIn = (lang: Lang): Study => {
    const opponents = namesFrom(seated, view.me, lang);
    return { advice, opponents, explanation: explain(advice, lang), guide: explainGuide(advice, lang, opponents) };
  };
  return { ja: studyIn("ja"), ko: studyIn("ko") };
}

export const opponentName = ({ advice, opponents }: Study, player: PlayerIndex) => opponents[(player - advice.me + 4) % 4 - 1]!;

/** The advisor keeps only one of tsumogiri and tedashi when they discard the same tile. */
function isSameAction(a: Action, b: Action) {
  if (a.type === "discard" && b.type === "discard") return a.tile === b.tile && a.riichi === b.riichi;
  if ((a.type === "pon" || a.type === "chi") && a.type === b.type) return a.use.join() === b.use.join();
  return a.type === b.type;
}

export function candidatesFor({ advice }: Study, actions: Action[]): Candidate[] {
  return advice.candidates.filter(({ steps }) => actions.some((action) => isSameAction(action, steps[0])));
}

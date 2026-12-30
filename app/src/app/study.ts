import type { Action, PlayerView } from "@contract";
import { advise, type Advice, type Candidate, NORMAL_STYLE } from "../advisor/index";
import { explain, explainGuide, type Explanation, type GuideText } from "../explain/index";
import type { Lang } from "../i18n/lang";

export type Study = { advice: Advice; explanation: Explanation; guide: GuideText };

/** 言語を切り替えても計算し直さないよう、どの言語の文も作っておく */
export type Studies = Record<Lang, Study>;

export type StudyRequest = { view: PlayerView; decision: number };
export type StudyResponse = { decision: number; studies: Studies | null };

export function studiesOf(view: PlayerView): Studies | null {
  const advice = advise(view, NORMAL_STYLE);
  if (!advice) return null;
  const studyIn = (lang: Lang): Study => ({ advice, explanation: explain(advice, lang), guide: explainGuide(advice, lang) });
  return { ja: studyIn("ja"), ko: studyIn("ko") };
}

/** The advisor keeps only one of tsumogiri and tedashi when they discard the same tile. */
function isSameAction(a: Action, b: Action) {
  if (a.type === "discard" && b.type === "discard") return a.tile === b.tile && a.riichi === b.riichi;
  if ((a.type === "pon" || a.type === "chi") && a.type === b.type) return a.use.join() === b.use.join();
  return a.type === b.type;
}

export function candidatesFor({ advice }: Study, actions: Action[]): Candidate[] {
  return advice.candidates.filter(({ steps }) => actions.some((action) => isSameAction(action, steps[0])));
}

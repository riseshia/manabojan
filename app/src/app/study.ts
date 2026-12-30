import type { Action, PlayerView } from "@contract";
import { advise, type Advice, type Candidate, type Style } from "../advisor/index";
import { explain, explainHints, type Explanation, type HintCard } from "../explain/index";

/** hintsは答えを見る前に出せるメリット・デメリット。推奨かどうかは読み取れない */
export type Study = { advice: Advice; explanation: Explanation; hints: Record<Candidate["id"], HintCard> };

export type StudyRequest = { view: PlayerView; style: Style; decision: number };
export type StudyResponse = { decision: number; study: Study | null };

export function studyOf(view: PlayerView, style: Style): Study | null {
  const advice = advise(view, style);
  return advice && { advice, explanation: explain(advice), hints: explainHints(advice) };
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

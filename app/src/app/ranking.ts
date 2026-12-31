import type { Action } from "@contract";
import type { Candidate } from "../advisor/index";
import type { RankedLine } from "../explain/index";
import { isDiscardForced } from "./choice";
import { candidatesFor, type Study } from "./study";

const MAX_SECONDS = 3;
const MAX_COMPARED = 2;

/** 選ぶ段階で比べる候補。鳴くかどうかの判断では、行動ごとに最もよいものだけを比べる */
export function comparedLines(study: Study): RankedLine[] {
  const { advice, explanation } = study;
  if (advice.kind === "turn") return explanation.ranking;
  const main = explanation.ranking.filter(({ isBestOfAction }) => isBestOfAction);
  // The engine ranks every discard after a call, so the actions themselves need their own numbering.
  const ranks = [...new Set(main.map(({ rank }) => rank))].sort((a, b) => a - b);
  return main.map((line) => ({ ...line, rank: ranks.indexOf(line.rank) + 1 }));
}

/** 画面に出す順位。1位は推奨だけ、2位はその次だけ。三つの候補が分かれるときは、ほかの候補は性格で選ぶものなので番号を付けない */
export function rankOf(study: Study, id: Candidate["id"]): 1 | 2 | null {
  const { brief, opinions } = study.advice;
  if (id === brief.candidateId) return 1;
  // はっきり劣る牌に、2位の札を付けない
  if (brief.picks.length > 1 || opinions[id]!.grade === "bad") return null;
  const rest = comparedLines(study).filter(({ candidateId }) => candidateId !== brief.candidateId);
  return rest.some(({ candidateId, rank }) => candidateId === id && rank === rest[0]!.rank) ? 2 : null;
}

/** 牌やボタンに付ける順位。2位が多すぎるときは、どれも決め手にならないので付けない */
export function badgeRank(study: Study, actions: Action[]): 1 | 2 | null {
  const ranks = candidatesFor(study, actions).map(({ id }) => rankOf(study, id));
  if (ranks.includes(1)) return 1;
  if (!ranks.includes(2)) return null;
  const seconds = study.advice.candidates.filter(({ id }) => rankOf(study, id) === 2);
  const isManyTiles = new Set(seconds.map(({ steps }) => JSON.stringify(steps[0]))).size > MAX_SECONDS;
  return isManyTiles ? null : 2;
}

/** 順位が最も高い候補 */
export function bestOf(study: Study, actions: Action[]): Candidate | null {
  const candidates = candidatesFor(study, actions);
  const orderOf = ({ id }: Candidate) => study.explanation.ranking.findIndex(({ candidateId }) => candidateId === id);
  return candidates.sort((a, b) => orderOf(a) - orderOf(b))[0] ?? null;
}

/** 根拠と表で横に並べる候補。先頭が、いま見ている候補 */
export function comparedWith(study: Study, shown: Candidate): Candidate[] {
  const { brief, candidates } = study.advice;
  // 切る牌が決まっている番では、その牌は選ぶ相手ではない
  if (isDiscardForced(candidates.map(({ steps: [first] }) => first))) return [shown];
  const isBest = shown.id === brief.candidateId;
  const picks = brief.picks.slice(1).map(({ candidateId }) => candidateId);
  const next = brief.rival?.candidateId ?? comparedLines(study).find(({ candidateId }) => candidateId !== shown.id)?.candidateId;
  // 推奨の理由は普通の切り方と比べて書くので、候補が分かれるときも、空きがあれば並べる
  const ids = isBest ? [...new Set([...picks, ...(next ? [next] : [])])].slice(0, MAX_COMPARED) : [brief.candidateId];
  return [shown, ...ids.map((id) => candidates.find((each) => each.id === id)!)];
}

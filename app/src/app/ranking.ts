import type { Action, YakuId } from "@contract";
import type { Candidate, SafetyLabel } from "../advisor/index";
import { plainText, type Inline, type RankedLine, type TermId } from "../explain/index";
import { shantenName, yakuName } from "../explain/names";
import { TEXTS } from "../i18n/LangProvider";
import { candidatesFor, type Study } from "./study";

const MAX_SECONDS = 3;
/** 5%刻みに丸めると0になる確率。画面では「5%未満」になる */
const isUnderStep = (chance: number) => Math.round(chance * 20) === 0;

/** リーチを受けて守る局面。アガリ率では候補を比べられないので、切る牌の危険度を見せる */
export function isDefense({ advice, explanation }: Study): boolean {
  if (!advice.candidates.some(({ danger }) => danger.length > 0)) return false;
  const top = advice.candidates.find(({ id }) => id === explanation.ranking[0]!.candidateId)!;
  return top.plan === "fold" || advice.candidates.every(({ forecast }) => isUnderStep(forecast.win));
}

/** 選ぶ段階で比べる候補。鳴くかどうかの判断では、行動ごとに最もよいものだけを比べる */
export function comparedLines(study: Study): RankedLine[] {
  const { advice, explanation } = study;
  if (advice.kind === "turn") return explanation.ranking;
  const main = explanation.ranking.filter(({ isBestOfAction }) => isBestOfAction);
  // The engine ranks every discard after a call, so the actions themselves need their own numbering.
  const ranks = [...new Set(main.map(({ rank }) => rank))].sort((a, b) => a - b);
  return main.map((line) => ({ ...line, rank: ranks.indexOf(line.rank) + 1 }));
}

/** 推奨した候補。好みで分かれるときと、どれでも同じときは複数ある */
export function topIds({ advice: { guide } }: Study): Candidate["id"][] {
  if (guide.kind === "clear") return [guide.candidateId];
  return guide.kind === "split" ? guide.options.map(({ candidateId }) => candidateId) : guide.candidateIds;
}

/** 画面に出す順位。解説の結論に合わせ、推奨した候補はすべて1位、その次だけを2位とする */
export function rankOf(study: Study, id: Candidate["id"]): 1 | 2 | null {
  const tops = topIds(study);
  if (tops.includes(id)) return 1;
  // 「切ってはいけない」と書く牌に、2位の札を付けない
  if (study.guide.notes[id]!.grade === "bad") return null;
  const rest = comparedLines(study).filter(({ candidateId }) => !tops.includes(candidateId));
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

/** 解説の文が比べている相手。表にも同じ相手を並べる */
export function rivalOf(study: Study, id: Candidate["id"]): Candidate | null {
  const { guide, opinions, candidates } = study.advice;
  const others = [
    opinions[id]?.againstId,
    guide.kind === "clear" && guide.candidateId === id ? guide.against?.candidateId : null,
    ...topIds(study),
    ...comparedLines(study).map(({ candidateId }) => candidateId),
  ];
  const rivalId = others.find((each) => each && each !== id);
  return candidates.find((each) => each.id === rivalId) ?? null;
}

/** 二つの候補を並べて比べる項目。countは受け入れ、waitは待ちの枚数 */
export type Column = "count" | "wait" | "shanten" | "safety" | "win" | "dealInNow" | "top" | "points";

const MAX_COLUMNS = 3;
const RIICHI_YAKU: readonly YakuId[] = ["riichi", "doubleRiichi", "ippatsu"];
const SAFETY_TERMS: Record<SafetyLabel, TermId> = {
  genbutsu: "genbutsu", suji: "suji", kabe: "kabe", katasuji: "katasuji", musuji: "musuji", honor: "jihai",
};

export function valueOf(study: Study, { id, shanten, ukeire, danger }: Candidate, column: Column | "han"): Inline[] {
  if (column === "count" || column === "wait") return [{ t: "num", value: ukeire.total, unit: "枚" }];
  if (column === "shanten") return shantenName(shanten, study.explanation.lang);
  if (column === "safety") {
    // リーチが二人なら、一人に安全でも、もう一人に危ない牌は切れない
    const [worst] = [...danger].sort((a, b) => b.combinations - a.combinations);
    return worst ? [{ t: "term", id: SAFETY_TERMS[worst.label] }] : [];
  }
  return study.explanation.cards[id]!.forecast.find((line) => line.id === column)?.value ?? [];
}

/** アガったときに付くと見てよい役。半分も付かない役を並べると、決まった役に見えてしまう */
export function yakuOf({ advice, explanation: { lang } }: Study, { forecast, shanten, steps: [first] }: Candidate): Inline[] {
  // ダマの見込みには、あとからリーチする場合も入っている。ダマの行に「リーチ」と出すと食い違って見える
  const isDama = shanten === 0 && first.type === "discard" && !first.riichi;
  const seat = (advice.me - advice.dealer + 4) % 4;
  return forecast.yaku.filter(({ id, chance }) => chance >= 0.5 && !(isDama && RIICHI_YAKU.includes(id)))
    .flatMap(({ id }, i) => [...(i > 0 ? [{ t: "text", s: TEXTS[lang].listDot } as const] : []), ...yakuName(id, seat, advice.roundWind, lang)]);
}

/** 画面に出る値で比べる。丸める前の小さな差は、推定の誤差に埋もれて意味を持たない */
export function differs(study: Study, candidates: Candidate[], column: Column): boolean {
  const { lang } = study.explanation;
  const textOf = (each: Candidate) => {
    const text = plainText(valueOf(study, each, column), lang);
    return column === "points" ? [text, plainText(valueOf(study, each, "han"), lang), plainText(yakuOf(study, each), lang)].join() : text;
  };
  return new Set(candidates.map(textOf)).size > 1;
}

/** 選ぶ決め手になる項目を3つまで。値が同じ項目は出さない */
export function columnsOf(study: Study, candidates: Candidate[]): Column[] {
  const shantens = new Set(candidates.map(({ shanten }) => shanten));
  const progress: Column = shantens.size > 1 ? "shanten" : shantens.has(0) ? "wait" : "count";
  const hasDanger = candidates.some(({ danger }) => danger.length > 0);
  // 前にあるものほど決め手になる。トップ率は速さをすでに含むので、枚数より先に見せる
  // リーチがなくても、鳴いた人に危ない牌があれば、explainが放銃率を出す
  const order: Column[] = hasDanger ? ["safety", "dealInNow", "top", ...(isDefense(study) ? [progress, "win"] as const : ["win", progress] as const), "points"]
    : ["dealInNow", "points", "top", "win", progress];
  const chosen = order.filter((column) => (column !== progress || !shantens.has(-1)) && differs(study, candidates, column)).slice(0, MAX_COLUMNS);
  const layout: Column[] = ["safety", "dealInNow", progress, "win", "top", "points"];
  return layout.filter((column) => chosen.includes(column));
}

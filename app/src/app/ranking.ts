import type { Action, YakuId } from "@contract";
import type { Candidate, SafetyLabel } from "../advisor/index";
import { plainText, type Inline, type RankedLine, type Sentence, type TermId } from "../explain/index";
import { shantenName, yakuName } from "../explain/names";
import { TEXTS } from "../i18n/LangProvider";
import { candidatesFor, type Study } from "./study";

const MAIN_RANKS = 3;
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

/** 牌やボタンに付ける順位。牌が多いときは上位だけにする */
export function badgeRank(study: Study, actions: Action[]): number | null {
  const ids = new Set(candidatesFor(study, actions).map(({ id }) => id));
  const best = comparedLines(study).find(({ candidateId }) => ids.has(candidateId));
  return best && (study.advice.kind === "call" || best.rank <= MAIN_RANKS) ? best.rank : null;
}

/** 順位が最も高い候補 */
export function bestOf(study: Study, actions: Action[]): Candidate | null {
  const candidates = candidatesFor(study, actions);
  const orderOf = ({ id }: Candidate) => study.explanation.ranking.findIndex(({ candidateId }) => candidateId === id);
  return candidates.sort((a, b) => orderOf(a) - orderOf(b))[0] ?? null;
}

/** 迷う相手の候補と、二つが分かれる点 */
export type Contrast = {
  rivalId: Candidate["id"];
  /** nullなら、言葉にできる差がない */
  sentence: Sentence | null;
  /** 文が相手の候補について述べている */
  isAboutRival: boolean;
};

const textOf = ({ inlines }: Sentence) => plainText(inlines);
const linesOf = ({ explanation }: Study, id: Candidate["id"]) => {
  const { merits, demerits } = explanation.cards[id]!;
  return [...merits, ...demerits];
};

/** 同じ順位が並ぶときは、同じ形の中で迷う近い牌を相手にする */
function distance({ advice }: Study, a: Candidate["id"], b: Candidate["id"]): number {
  const [from, to] = [a, b].map((id) => {
    const [first] = advice.candidates.find((each) => each.id === id)!.steps;
    return first.type === "discard" ? first.tile.replace("0", "5") : null;
  });
  return from && to && from[1] === to[1] && from[1] !== "z" ? Math.abs(Number(from[0]) - Number(to[0])) : 9;
}

/** explainが比べる相手と文を返すようになるまで、順位の見出しの理由で代える */
export function contrastOf(study: Study, id: Candidate["id"]): Contrast | null {
  const lines = comparedLines(study);
  const mine = study.explanation.ranking.find(({ candidateId }) => candidateId === id)!;
  const others = lines.filter(({ candidateId }) => candidateId !== id);
  const [top] = others;
  if (!top) return null;
  const rival = others.filter(({ rank }) => rank === top.rank).sort((a, b) => distance(study, id, a.candidateId) - distance(study, id, b.candidateId))[0]!;
  const rivalId = rival.candidateId;
  if (mine.rank === rival.rank) {
    const known = new Set(linesOf(study, rivalId).map(textOf));
    return { rivalId, sentence: linesOf(study, id).find((line) => !known.has(textOf(line))) ?? null, isAboutRival: false };
  }
  return mine.rank < rival.rank
    ? { rivalId, sentence: rival.headline, isAboutRival: true }
    : { rivalId, sentence: mine.headline, isAboutRival: false };
}

/** 比べる相手にもそのまま当てはまる文は、選ぶ役に立たないので後ろへ回す */
export function differingFirst(study: Study, sentences: Sentence[], contrast: Contrast | null): Sentence[] {
  if (!contrast) return sentences;
  const said = contrast.sentence && !contrast.isAboutRival ? textOf(contrast.sentence) : null;
  const known = new Set(linesOf(study, contrast.rivalId).map(textOf));
  const rest = sentences.filter((sentence) => textOf(sentence) !== said);
  return [...rest.filter((sentence) => !known.has(textOf(sentence))), ...rest.filter((sentence) => known.has(textOf(sentence)))];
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

/** 選ぶ決め手になる項目を3つまで。どれも同じなら、同じであることが分かるように基本の項目を見せる */
export function columnsOf(study: Study, candidates: Candidate[]): Column[] {
  const shantens = new Set(candidates.map(({ shanten }) => shanten));
  const progress: Column = shantens.size > 1 ? "shanten" : shantens.has(0) ? "wait" : "count";
  const hasDanger = candidates.some(({ danger }) => danger.length > 0);
  // 前にあるものほど決め手になる。トップ率は速さをすでに含むので、枚数より先に見せる
  // リーチがなくても、鳴いた人に危ない牌があれば、explainが放銃率を出す
  const order: Column[] = hasDanger ? ["safety", "dealInNow", "top", ...(isDefense(study) ? [progress, "win"] as const : ["win", progress] as const), "points"]
    : ["dealInNow", "points", "top", "win", progress];
  const available = order.filter((column) => (column !== progress || !shantens.has(-1)) && candidates.some((each) => valueOf(study, each, column).length > 0));
  // 打点には役と翻数が付いているので、守りでなければ同じでも見せる。リーチのない放銃率は、出ているだけで危ないしるしになる
  const deciding = available.filter((column) => differs(study, candidates, column) || (!hasDanger && (column === "points" || column === "dealInNow")));
  const isTie = !deciding.some((column) => differs(study, candidates, column));
  const chosen = (isTie ? available.filter((column) => column !== "top") : deciding).slice(0, MAX_COLUMNS);
  const layout: Column[] = ["safety", "dealInNow", progress, "win", "top", "points"];
  return layout.filter((column) => chosen.includes(column));
}

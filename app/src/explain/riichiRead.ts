import type { PlayerIndex } from "@contract";
import { isHonor, kindOf } from "../advisor/tiles";
import type { Candidate, DangerByOpponent } from "../advisor/types";
import type { Lang } from "../i18n/lang";
import { join, koLine, line, num, term, tile } from "./inline";
import { shapeName } from "./names";
import type { Inline } from "./types";

type Forms = { shape: Inline[]; count: number }[];
type Facts = { face: Inline; who: string; total: number; ryanmen: number; isMost: boolean; others: Forms };
type Book = {
  own: (face: Inline, who: string) => Inline[];
  passed: (face: Inline, who: string) => Inline[];
  furiten: Inline[];
  none: (face: Inline) => Inline[];
  honor: (facts: Facts) => Inline[];
  ryanmen: (facts: Facts) => Inline[];
  cleared: (facts: Facts & { isSuji: boolean }) => Inline[];
};

const listOf = (forms: Forms, separator: string): Inline[] => join(forms.map(({ shape, count }) => [...shape, { t: "text", s: " " }, num(count, "通り")]), separator);

const BOOKS: Record<Lang, Book> = {
  ja: {
    own: (face, who) => line`${face}は${who}が自分で切った${term("genbutsu")}なので、どの形にもロンされません。`,
    passed: (face, who) => line`${face}はリーチの後に出て${who}がロンしなかった${term("genbutsu")}なので、どの形にもロンされません。`,
    furiten: line`待ちの牌を一つでも自分で切ったか、リーチの後に見逃していれば、その待ちではロンできません（${term("furiten")}）。だから${term("genbutsu")}はどの形にも当たりませんが、${term("suji")}で消えるのは${term("ryanmen")}だけです。`,
    none: (face) => line`${face}に当たる形は、もう残っていません。`,
    honor: ({ face, others }) => line`${face}は字牌なので、両面では待てません。残る形は${listOf(others, "、")}です。`,
    ryanmen: ({ face, total, ryanmen, isMost, others }) => line`${face}を待つ牌の組み合わせは${num(total, "通り")}で、${isMost ? line`最も多いのは${term("ryanmen")}の` : line`${term("ryanmen")}は`}${num(ryanmen, "通り")}です。${others.length > 0 ? line`ほかは${listOf(others, "、")}です。` : []}`,
    cleared: ({ face, others, isSuji }) => line`${face}に当たる${term("ryanmen")}は残っていません。ただし${listOf(others, "、")}が残るので、${isSuji ? line`${term("suji")}でも` : []}安全とは言い切れません。`,
  },
  ko: {
    own: (face, who) => koLine`${face}[은] ${who}[이] 직접 버린 ${term("genbutsu")}이라 어떤 모양에도 안 쏘여요.`,
    passed: (face, who) => koLine`${face}[은] 리치 뒤에 나왔는데 ${who}[이] 론하지 않은 ${term("genbutsu")}이라, 어떤 모양에도 안 쏘여요.`,
    furiten: koLine`기다리는 패를 하나라도 직접 버렸거나 리치 뒤에 지나쳤으면, 그 대기로는 론할 수 없어요(${term("furiten")}). 그래서 ${term("genbutsu")}은 어떤 모양에도 안 쏘이지만, ${term("suji")}로 막히는 건 ${term("ryanmen")}뿐이에요.`,
    none: (face) => koLine`${face}에 쏘일 모양은 이제 안 남았어요.`,
    honor: ({ face, others }) => koLine`${face}[은] 자패라 양면으로는 못 기다려요. 남은 모양은 ${listOf(others, ", ")}예요.`,
    ryanmen: ({ face, total, ryanmen, isMost, others }) => koLine`${face}[을] 기다리는 패 조합은 ${num(total, "通り")}[이고], ${term("ryanmen")}이 ${num(ryanmen, "通り")}${isMost ? "로 가장 많아요" : "예요"}. ${others.length > 0 ? koLine`나머지는 ${listOf(others, ", ")}예요.` : []}`,
    cleared: ({ face, others, isSuji }) => koLine`${face}에 걸리는 ${term("ryanmen")}은 안 남았어요. 그래도 ${listOf(others, ", ")}가 남아서, ${isSuji ? koLine`${term("suji")}여도 ` : []}완전히 안전하지는 않아요.`,
  },
};

/** 見ている牌がリーチした人に当たりうる理由。当たらない牌なら、その理由だけで終える */
export function riichiReadLines(candidate: Candidate, player: PlayerIndex, who: string, lang: Lang): Inline[][] {
  const book = BOOKS[lang];
  const last = candidate.steps.at(-1)!;
  const danger = candidate.danger.find((each) => each.player === player);
  if (last.type !== "discard" || !danger) return [book.furiten];
  const face = tile(last.tile);
  const kind = kindOf(last.tile);
  if (danger.label === "genbutsu") return [danger.evidence.some((ref) => ref.at === "river" && ref.player === player) ? book.own(face, who) : book.passed(face, who)];
  return [book.furiten, formLine(danger)];

  function formLine({ shapes, combinations: total, label }: DangerByOpponent): Inline[] {
    const countOf = (shape: string) => shapes.reduce((sum, each) => sum + (each.shape === shape ? each.combinations : 0), 0);
    const others = (["kanchan", "penchan", "shanpon", "tanki"] as const).map((shape) => ({ shape: [shapeName(shape)], count: countOf(shape) })).filter(({ count }) => count > 0);
    const ryanmen = countOf("ryanmen");
    const facts = { face, who, total, ryanmen, isMost: others.every(({ count }) => count < ryanmen), others };
    if (total === 0) return book.none(face);
    if (isHonor(kind)) return book.honor(facts);
    return ryanmen > 0 ? book.ryanmen(facts) : book.cleared({ ...facts, isSuji: label === "suji" });
  }
}

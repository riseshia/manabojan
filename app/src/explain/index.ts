import { COST_CODES } from "../advisor/reasons";
import type { Advice, Candidate, FlipCondition, Goal, Limit, Rank, Reason } from "../advisor/types";
import { DEFAULT_LANG, type Lang } from "../i18n/lang";
import { forecastLines } from "./forecast";
import { join } from "./inline";
import { candidateTitle, seatName } from "./names";
import { type CheapWin, type PlanVerdict, bookOf } from "./phrasebook";
import { type PhraseContext, phraseOf } from "./phrases";
import type { CandidateCard, Explanation, HintCard, Inline, RankedLine, Sentence } from "./types";

type SafetyCode = Extract<Reason["code"], "GENBUTSU" | "SUJI" | "KABE" | "KATASUJI" | "MUSUJI" | "HONOR_DANGER">;
const SAFETY_CODES: readonly Reason["code"][] =
  ["GENBUTSU", "SUJI", "KABE", "KATASUJI", "MUSUJI", "HONOR_DANGER"] satisfies SafetyCode[];

/** 결론 뒤에 붙이는 결정적 이유의 수 */
const DECISIVE_REASONS = 2;
/** 이유까지 말하는 공동 1위의 수. 나머지는 이름만 부른다 */
const EXPLAINED_TOPS = 3;
/** 1위라도 이만큼 위험하면 요약에서 밝힌다 */
const RISKY_DEAL_IN = 0.05;

function toSentence(reason: Reason, context: PhraseContext, tone: "line" | "body"): Sentence {
  return {
    code: reason.code,
    inlines: phraseOf(reason, context)[tone],
    level: reason.level,
    basis: reason.basis,
    label: bookOf(context.lang).basis[reason.basis],
    evidence: reason.evidence,
  };
}

/** 후보 id → 힌트 카드. 순위와 방침을 읽지 않으므로 추천이 새지 않는다 */
export function explainHints(advice: Advice, lang: Lang = DEFAULT_LANG): Record<Candidate["id"], HintCard> {
  return Object.fromEntries(advice.candidates.map((candidate) => {
    const say = (tone: "line" | "body") => (reason: Reason) => toSentence(reason, { advice, candidate, lang, isHint: true }, tone);
    const noYaku = candidate.hintReasons.find(({ code }) => code === "CALL_NO_YAKU");
    const lines = (side: Reason["side"]) =>
      candidate.hintReasons.filter((reason) => reason.side === side && reason !== noYaku).map(say("line"));
    return [candidate.id, {
      candidateId: candidate.id,
      title: candidateTitle(candidate, advice.candidates, lang),
      merits: lines("pro"),
      demerits: lines("con"),
      safety: candidate.hintReasons.filter(({ code }) => SAFETY_CODES.includes(code)).map(say("body")),
      noYaku: noYaku ? say("line")(noYaku) : null,
    }];
  }));
}

export function explain(advice: Advice, lang: Lang = DEFAULT_LANG): Explanation {
  const book = bookOf(lang);
  const candidateOf = new Map(advice.candidates.map((candidate) => [candidate.id, candidate]));
  const titleOf = (id: string) => candidateTitle(candidateOf.get(id)!, advice.candidates, lang);
  const tops = advice.ranking.filter(({ rank }) => rank === 1);
  const hasThreat = advice.candidates.some(({ safeTurns }) => safeTurns !== null);
  const isOutOfScope = advice.discardConfidence === "outOfScope";
  const cards = Object.fromEntries(advice.candidates.map((candidate) => [candidate.id, cardOf(candidate)]));

  function estimated(inlines: Inline[]): Sentence {
    return { code: null, inlines, level: "summary", basis: "estimated", label: book.basis.estimated, evidence: [] };
  }

  function sentence(reason: Reason, candidate: Candidate, tone: "line" | "body"): Sentence {
    return toSentence(reason, { advice, candidate, lang }, tone);
  }

  function cardOf(candidate: Candidate): CandidateCard {
    const lines = (side: Reason["side"]) =>
      candidate.reasons.filter((reason) => reason.side === side).map((reason) => sentence(reason, candidate, "line"));
    return {
      candidateId: candidate.id,
      title: titleOf(candidate.id),
      merits: lines("pro"),
      demerits: lines("con"),
      safety: candidate.reasons.filter(({ code }) => SAFETY_CODES.includes(code)).map((reason) => sentence(reason, candidate, "body")),
      conditions: advice.flips.filter(({ candidateId }) => candidateId === candidate.id)
        .map(({ condition }) => estimated(conditionPhrase(condition, advice, lang))),
      forecast: forecastLines(candidate, advice, lang),
    };
  }

  function rankedLine(entry: Rank, index: number): RankedLine {
    const candidate = candidateOf.get(entry.candidateId)!;
    const action = actionKey(candidate);
    const firstIndex = advice.ranking.findIndex(({ candidateId }) => actionKey(candidateOf.get(candidateId)!) === action);
    return {
      rank: entry.rank,
      candidateId: entry.candidateId,
      title: titleOf(candidate.id),
      headline: sentence(entry.headline, candidate, "line"),
      isBestOfAction: firstIndex === index,
    };
  }

  function summary(): Sentence[] {
    if (isOutOfScope) return [estimated(book.summary.noAdvice())];
    const { discardConfidence } = advice;
    const confidence = discardConfidence === "split" ? "split" : tops.length > 1 ? "tied" : discardConfidence === "close" ? "close" : "clear";
    const sentences = [estimated(book.summary.conclusion({ confidence, titles: tops.map(({ candidateId }) => titleOf(candidateId)) }))];
    const shown = tops.slice(0, EXPLAINED_TOPS);
    for (const top of shown) {
      const candidate = candidateOf.get(top.candidateId)!;
      // 접으라고 할 때는 왜 손을 포기하는지를 먼저 말하고, 속도는 말하지 않는다.
      const isFold = candidate.plan === "fold";
      const giveUp = isFold ? candidate.reasons.filter(({ code }) => code === "FAR_FROM_WIN") : [];
      const skipped: Reason["code"][] = [top.headline.code, "SHANTEN_KEPT", ...(isFold ? ["UKEIRE", "VALUE_RANGE"] as const : [])];
      const others = candidate.reasons.filter(({ side, code }) => side === "pro" && code !== "WORTH_COST" && !skipped.includes(code));
      const lead = tops.length > 1 ? book.summary.lead(titleOf(top.candidateId)) : [];
      const say = (reason: Reason, before: Inline[]) => {
        const said = sentence(reason, candidate, "body");
        sentences.push({ ...said, inlines: concat(lead, before, said.inlines) });
      };
      const cost = candidate.reasons.find(({ side, code }) => side === "con" && COST_CODES.includes(code));
      const worth = candidate.reasons.find(({ code }) => code === "WORTH_COST");
      const headline = top.headline.code === "WORTH_COST" ? [] : [top.headline];
      const reasons = tops.length > 1 ? headline : [...giveUp, ...[...headline, ...others].slice(0, DECISIVE_REASONS)];
      for (const reason of reasons) say(reason, []);
      if (cost) say(cost, reasons.length > 0 ? book.summary.but() : []);
      if (cost && worth && !isFold) say(worth, worth.code === "WORTH_COST" && worth.by === "unavoidable" ? [] : book.summary.still());
      const danger = candidate.reasons.find(({ side, code }) => side === "con" && SAFETY_CODES.includes(code));
      if (danger && candidate.forecast.dealInNow >= RISKY_DEAL_IN) {
        say(danger, book.summary.but());
        const { win, points } = Object.fromEntries(forecastLines(candidate, advice, lang).map(({ id, value }) => [id, value]));
        if (win && points) sentences.push(estimated(concat(lead, book.summary.worthRisk({ win, points }))));
      }
    }
    const next = advice.ranking.find(({ rank }) => rank > 1);
    if (next) {
      const said = sentence(next.headline, candidateOf.get(next.candidateId)!, "body");
      sentences.push({ ...said, inlines: concat(book.summary.next(titleOf(next.candidateId)), said.inlines) });
    }
    return sentences;
  }

  return {
    lang,
    recommended: isOutOfScope ? [] : tops.map(({ candidateId }) => titleOf(candidateId)),
    discardVerdict: book.verdict.discard({ isCall: advice.kind === "call", confidence: advice.discardConfidence }),
    planVerdict: hasThreat ? book.verdict.plan(planVerdict(advice, candidateOf.get(tops[0]!.candidateId)!)) : null,
    goal: {
      inlines: goalPhrase(advice.goal, advice, lang), code: null, level: "summary",
      basis: "calculated", label: book.basis.calculated, evidence: [],
    },
    forecast: forecastLines(candidateOf.get(advice.ranking[0]!.candidateId)!, advice, lang),
    summary: summary(),
    ranking: advice.ranking.map(rankedLine),
    cards,
    notices: [
      ...(isOutOfScope ? [] : [estimated(book.notices.cpuOnly())]),
      ...advice.limits.map((limit) => estimated(limitPhrase(limit, advice, lang))),
      ...(advice.standardTop ? [estimated(book.notices.styleChanged(titleOf(advice.standardTop)))] : []),
    ],
  };
}

const concat = (...parts: Inline[][]): Inline[] => join(parts, "");

/** 울기는 어느 패로 우는지, 타패는 리치하는지가 행동이다 */
function actionKey({ steps }: Candidate): string {
  const [first] = steps;
  if (first.type === "pon" || first.type === "chi") return `${first.type}:${first.use.join("")}`;
  return first.type === "discard" && first.riichi ? "riichi" : first.type;
}

function planVerdict({ planConfidence }: Advice, { plan }: Candidate): PlanVerdict {
  if (planConfidence === "outOfScope" || planConfidence === "split") return planConfidence;
  return plan === "build" ? "win" : plan;
}

function conditionPhrase(condition: FlipCondition["condition"], { dealer }: Advice, lang: Lang): Inline[] {
  const say = bookOf(lang).conditions;
  switch (condition.code) {
    case "STYLE": return say.style(condition);
    case "MORE_WAITS": return say.moreWaits(condition.count);
    case "FEWER_WAITS": return say.fewerWaits(condition.count);
    case "RIICHI_BY_DEALER": return say.riichiByDealer(seatName(condition.player, dealer));
    case "RIICHI_BY_NON_DEALER": return say.riichiByNonDealer();
    case "EVEN_SCORES_EAST_1": return say.evenScores();
  }
}

function limitPhrase(limit: Limit, { dealer }: Advice, lang: Lang): Inline[] {
  const say = bookOf(lang).notices;
  switch (limit.code) {
    case "MULTIPLE_RIICHI": return say.multipleRiichi(limit.players.map((player) => [seatName(player, dealer)]));
    case "OPEN_HAND_THREAT": return say.openHand(seatName(limit.player, dealer));
    case "OUTLINE_VALUE": return say.outlineValue();
    case "CALL_RANKING_PROVISIONAL": return say.callProvisional();
  }
}

function goalPhrase(goal: Goal, { me, dealer }: Advice, lang: Lang): Inline[] {
  const say = bookOf(lang).goal;
  if (goal.kind === "early") {
    const { currentPlace, toFirst, toFourth } = goal;
    return say.early({ place: currentPlace, toNext: toFirst, toFourth: currentPlace === 4 ? null : toFourth });
  }
  const { target, reach, cheapWin, currentPlace } = goal;
  if (reach === "any") return say.anyWin(target);
  const cheap: CheapWin | null = cheapWin === "stays" ? { type: "stays", place: currentPlace }
    : cheapWin === null ? null
    : { type: me === dealer ? "dealerContinues" : "continues" };
  const routes = goal.requirements.find(({ place }) => place === target)!.routes.flatMap(({ method, from, points, payment }) =>
    points === null ? [] : [{ method, points, payment, seat: from === null ? null : seatName(from, dealer) }]);
  return routes.length === 0 ? say.unreachable({ target, cheap }) : say.routes({ target, cheap, routes, isFar: reach === "far" });
}

export * from "./types";
export { DEFAULT_LANG, LANGS, type Lang } from "../i18n/lang";
export { GLOSSARY, type TermId, glossaryOf } from "./glossary";
export { numberReading, plainText, rubyOf } from "./inline";

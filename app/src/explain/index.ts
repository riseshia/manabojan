import { COST_CODES } from "../advisor/reasons";
import type { Advice, Candidate, Confidence, FlipCondition, Goal, Limit, PlaceRoute, Rank, Reason } from "../advisor/types";
import { forecastLines } from "./forecast";
import { join, line, num, term } from "./inline";
import { candidateTitle, placeName, seatName } from "./names";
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
    label: reason.basis === "estimated" ? "推定" : "計算値",
    evidence: reason.evidence,
  };
}

/** 후보 id → 힌트 카드. 순위와 방침을 읽지 않으므로 추천이 새지 않는다 */
export function explainHints(advice: Advice): Record<Candidate["id"], HintCard> {
  return Object.fromEntries(advice.candidates.map((candidate) => {
    const say = (tone: "line" | "body") => (reason: Reason) => toSentence(reason, { advice, candidate, isHint: true }, tone);
    const noYaku = candidate.hintReasons.find(({ code }) => code === "CALL_NO_YAKU");
    const lines = (side: Reason["side"]) =>
      candidate.hintReasons.filter((reason) => reason.side === side && reason !== noYaku).map(say("line"));
    return [candidate.id, {
      candidateId: candidate.id,
      title: candidateTitle(candidate, advice.candidates),
      merits: lines("pro"),
      demerits: lines("con"),
      safety: candidate.hintReasons.filter(({ code }) => SAFETY_CODES.includes(code)).map(say("body")),
      noYaku: noYaku ? say("line")(noYaku) : null,
    }];
  }));
}

export function explain(advice: Advice): Explanation {
  const candidateOf = new Map(advice.candidates.map((candidate) => [candidate.id, candidate]));
  const titleOf = (id: string) => candidateTitle(candidateOf.get(id)!, advice.candidates);
  const tops = advice.ranking.filter(({ rank }) => rank === 1);
  const hasThreat = advice.candidates.some(({ safeTurns }) => safeTurns !== null);
  const isOutOfScope = advice.discardConfidence === "outOfScope";
  const cards = Object.fromEntries(advice.candidates.map((candidate) => [candidate.id, cardOf(candidate)]));

  function sentence(reason: Reason, candidate: Candidate, tone: "line" | "body"): Sentence {
    return toSentence(reason, { advice, candidate }, tone);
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
        .map(({ condition }) => estimated(conditionPhrase(condition, advice))),
      forecast: forecastLines(candidate, advice),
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
    if (isOutOfScope) return [estimated(line`この局面には推奨を出していません。下の数値は参考にしてください。`)];
    const sentences = [estimated(conclusion(advice, tops.map(({ candidateId }) => titleOf(candidateId))))];
    const shown = tops.slice(0, EXPLAINED_TOPS);
    for (const top of shown) {
      const candidate = candidateOf.get(top.candidateId)!;
      // 접으라고 할 때는 왜 손을 포기하는지를 먼저 말하고, 속도는 말하지 않는다.
      const isFold = candidate.plan === "fold";
      const giveUp = isFold ? candidate.reasons.filter(({ code }) => code === "FAR_FROM_WIN") : [];
      const skipped: Reason["code"][] = [top.headline.code, "SHANTEN_KEPT", ...(isFold ? ["UKEIRE", "VALUE_RANGE"] as const : [])];
      const others = candidate.reasons.filter(({ side, code }) => side === "pro" && code !== "WORTH_COST" && !skipped.includes(code));
      const lead = tops.length > 1 ? line`${titleOf(top.candidateId)}：` : [];
      const say = (reason: Reason, before: string) => {
        const said = sentence(reason, candidate, "body");
        sentences.push({ ...said, inlines: line`${lead}${before}${said.inlines}` });
      };
      const cost = candidate.reasons.find(({ side, code }) => side === "con" && COST_CODES.includes(code));
      const worth = candidate.reasons.find(({ code }) => code === "WORTH_COST");
      const headline = top.headline.code === "WORTH_COST" ? [] : [top.headline];
      const reasons = tops.length > 1 ? headline : [...giveUp, ...[...headline, ...others].slice(0, DECISIVE_REASONS)];
      for (const reason of reasons) say(reason, "");
      if (cost) say(cost, reasons.length > 0 ? "ただし、" : "");
      if (cost && worth && !isFold) say(worth, worth.code === "WORTH_COST" && worth.by === "unavoidable" ? "" : "それでも、");
      const danger = candidate.reasons.find(({ side, code }) => side === "con" && SAFETY_CODES.includes(code));
      if (danger && candidate.forecast.dealInNow >= RISKY_DEAL_IN) {
        say(danger, "ただし、");
        const { win, points } = Object.fromEntries(forecastLines(candidate, advice).map(({ id, value }) => [id, value]));
        if (win && points) {
          sentences.push(estimated(line`${lead}それでも、アガリ率は${win}、平均${term("daten")}は${points}と見込めるので、危険に見合うと見ています。`));
        }
      }
    }
    const next = advice.ranking.find(({ rank }) => rank > 1);
    if (next) {
      const said = sentence(next.headline, candidateOf.get(next.candidateId)!, "body");
      sentences.push({ ...said, inlines: line`次の候補は${titleOf(next.candidateId)}です。${said.inlines}` });
    }
    return sentences;
  }

  return {
    recommended: isOutOfScope ? [] : tops.map(({ candidateId }) => titleOf(candidateId)),
    discardVerdict: line`${advice.kind === "call" ? "行動" : "打牌"}：${CONFIDENCE_LABELS[advice.discardConfidence]}`,
    planVerdict: hasThreat ? line`${term("oshihiki")}：${planLabel(advice, candidateOf.get(tops[0]!.candidateId)!)}` : null,
    goal: { inlines: goalPhrase(advice.goal, advice), code: null, level: "summary", label: "計算値", evidence: [] },
    forecast: forecastLines(candidateOf.get(advice.ranking[0]!.candidateId)!, advice),
    summary: summary(),
    ranking: advice.ranking.map(rankedLine),
    cards,
    notices: [
      ...(isOutOfScope ? [] : [estimated(line`アガリ率などの数値は、このゲームのCPUを相手にしたときの目安です。人が相手だと変わります。`)]),
      ...advice.limits.map((limit) => estimated(limitPhrase(limit, advice))),
      ...(advice.standardTop
        ? [estimated(line`打ち方の設定により、推奨打牌が変わっています（標準設定なら${titleOf(advice.standardTop)}）。`)]
        : []),
    ],
  };
}

const CONFIDENCE_LABELS: Record<Confidence, string> = {
  clear: "この一手", close: "微差", split: "意見が分かれる", outOfScope: "推奨なし",
};

function estimated(inlines: Inline[]): Sentence {
  return { code: null, inlines, level: "summary", label: "推定", evidence: [] };
}

/** 울기는 어느 패로 우는지, 타패는 리치하는지가 행동이다 */
function actionKey({ steps }: Candidate): string {
  const [first] = steps;
  if (first.type === "pon" || first.type === "chi") return `${first.type}:${first.use.join("")}`;
  return first.type === "discard" && first.riichi ? "riichi" : first.type;
}

function planLabel({ planConfidence }: Advice, { plan }: Candidate): Inline[] {
  if (planConfidence === "outOfScope") return line`推奨なし`;
  if (planConfidence === "split") return line`意見が分かれる`;
  switch (plan) {
    case "push": return [term("oshi")];
    case "detour": return [term("mawashi")];
    case "fold": return [term("ori")];
    default: return line`アガリ`;
  }
}

function conclusion({ discardConfidence }: Advice, titles: Inline[][]): Inline[] {
  const all = join(titles, "、");
  if (discardConfidence === "split") return line`意見が分かれるところです。${all}が同率1位です。`;
  if (titles.length > 1) return line`ほとんど差がなく、${all}が同率1位です。`;
  if (discardConfidence === "close") return line`差はわずかですが、${all}を推奨します。`;
  return line`ここは${all}の一手です。`;
}

function conditionPhrase(condition: FlipCondition["condition"], { dealer }: Advice): Inline[] {
  switch (condition.code) {
    case "STYLE": {
      const level = { low: "弱める", mid: "普通にする", high: "強める" }[condition.level];
      return condition.axis === "firstPlaceDrive"
        ? line`${term("top")}を狙う設定を${level}場合`
        : line`大きな${term("houjuu")}を避ける設定を${level}場合`;
    }
    case "MORE_WAITS": return line`待ちが${num(condition.count, "枚")}多く残っている場合`;
    case "FEWER_WAITS": return line`待ちが${num(condition.count, "枚")}少ない場合`;
    case "RIICHI_BY_DEALER": return line`${seatName(condition.player, dealer)}のリーチが${term("oya")}のリーチだった場合`;
    case "RIICHI_BY_NON_DEALER": return line`リーチ者が${term("oya")}でない場合`;
    case "EVEN_SCORES_EAST_1": return line`全員25000点の東1局の場合`;
  }
}

function limitPhrase(limit: Limit, { dealer }: Advice): Inline[] {
  switch (limit.code) {
    case "MULTIPLE_RIICHI":
      return line`${join(limit.players.map((player) => [seatName(player, dealer)]), "と")}がリーチしているため、推奨は出していません。`;
    case "OPEN_HAND_THREAT":
      return line`${seatName(limit.player, dealer)}が3回以上鳴いています。鳴いた手への危険度はまだ計算できないため、推奨は出していません。`;
    case "OUTLINE_VALUE": return line`アガリまで遠い手があるので、その${term("daten")}は大まかな見積もりです。`;
    case "CALL_RANKING_PROVISIONAL": return line`鳴くかどうかの順位は暫定です。`;
  }
}

const gap = (points: number): Inline[] => (points === 0 ? line`同点` : line`${num(points, "点")}差`);

function goalPhrase(goal: Goal, advice: Advice): Inline[] {
  if (goal.kind === "early") {
    const { currentPlace, toFirst, toFourth } = goal;
    const first = currentPlace === 1 ? line`2着と${gap(toFirst)}` : line`${term("top")}と${gap(toFirst)}`;
    const fourth = currentPlace === 4 ? [] : line`、4着と${gap(toFourth)}`;
    return line`現在${placeName(currentPlace)}（${first}${fourth}）`;
  }
  const place = placeName(goal.target);
  if (goal.reach === "any") return line`目標：${place}終了 — どのアガリでも条件を満たします`;
  const { routes } = goal.requirements.find((requirement) => requirement.place === goal.target)!;
  const reachable = routes.filter(({ points }) => points !== null);
  const cheap = goal.cheapWin === "stays" ? line`安いアガリでは${placeName(goal.currentPlace)}のまま終わります。`
    : goal.cheapWin === null ? []
    : advice.me === advice.dealer ? line`安いアガリでは${term("oya")}が続き、対局は終わりません。`
    : line`安いアガリでは30000点に届かず、次の局に続きます。`;
  if (reachable.length === 0) return line`目標：${place}終了 — ${cheap}一度のアガリでは届きません。`;
  const condition = line`${join(reachable.map((route) => routePhrase(route, advice)), "、")}が条件です`;
  const far = goal.reach === "far" ? line`。今の手の${term("daten")}では届きにくい局面です` : [];
  return line`目標：${place}終了 — ${cheap}${condition}${far}`;
}

function routePhrase({ method, from, points, payment }: PlaceRoute, { dealer }: Advice): Inline[] {
  if (method === "ron") return line`${seatName(from!, dealer)}から${num(points!, "点")}以上のロン`;
  const paid = payment!.fromDealer === null ? `${payment!.fromNonDealer}点オール` : `${payment!.fromNonDealer}・${payment!.fromDealer}`;
  return line`${paid}以上のツモ`;
}

export * from "./types";
export { GLOSSARY, type TermId } from "./glossary";
export { numberReading, plainText, rubyOf } from "./inline";

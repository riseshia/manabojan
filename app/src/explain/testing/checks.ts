import { type Explanation, type HintCard, type Inline, type Sentence, plainText, rubyOf } from "../index";

type Explained = { explanation: Explanation; hints: Record<string, HintCard> };

/** 解説とヒントに出る文のすべて */
export function allLines({ explanation, hints }: Explained): Inline[][] {
  const { recommended, discardVerdict, planVerdict, goal, summary, ranking, notices, forecast } = explanation;
  const cards = [...Object.values(explanation.cards), ...Object.values(hints)];
  const sentences: Sentence[] = [
    goal, ...summary, ...notices, ...ranking.map(({ headline }) => headline),
    ...Object.values(explanation.cards).flatMap(({ conditions }) => conditions),
    ...Object.values(hints).flatMap(({ noYaku }) => (noYaku ? [noYaku] : [])),
    ...cards.flatMap(({ merits, demerits, safety }) => [...merits, ...demerits, ...safety]),
  ];
  const forecasts = [...forecast, ...Object.values(explanation.cards).flatMap((card) => card.forecast)];
  return [
    ...recommended, discardVerdict, ...(planVerdict ? [planVerdict] : []), ...sentences.map(({ inlines }) => inlines),
    ...[...ranking, ...cards].map(({ title }) => title), ...forecasts.flatMap(({ label, value }) => [label, value]),
  ];
}

/** 仮名、漢字、置き換わっていない助詞の印、値が抜けた跡 */
const FOREIGN = /[\u3000-\u30ff\u3400-\u9fff\uff00-\uffef]|\[|\]|undefined|NaN|null|  /;
export const isKorean = (text: string): boolean => !FOREIGN.test(text);

const CLOSED = /^(은|이|을|과|이에요|이라|이나|이고|이면)(?=[ ,.]|$)/;
const OPEN = /^(는|가|를|와|예요|라|라서|나|고|면)(?=[ ,.]|$)/;
const hasFinal = (letter: string) => /[가-힣]/.test(letter) && letter.normalize("NFD").length === 3;
const hasRieul = (letter: string) => letter.normalize("NFD").endsWith("ᆯ");

/** 牌、用語、数字の部品のすぐ後ろに、合わない助詞が付いた場所。josa.tsとは別に数える */
export function wrongJosa(inlines: Inline[]): string[] {
  return inlines.flatMap((inline, index) => {
    const next = inlines[index + 1];
    if (inline.t === "text" || next?.t !== "text") return [];
    const word = rubyOf(inline, "ko").text;
    const letter = word.at(-1)!;
    const isWrong = hasFinal(letter) ? OPEN.test(next.s) : CLOSED.test(next.s);
    const isWrongTo = hasFinal(letter) && !hasRieul(letter) ? /^로(?=[ ,.]|$)/.test(next.s) : /^으로(?=[ ,.]|$)/.test(next.s);
    return isWrong || isWrongTo ? [`${word}${next.s}`] : [];
  });
}

/** 文が挙げる牌と数字。語順と繰り返しは言語ごとに違うことがあるので、何が出たかだけを見る */
export function factsOf(inlines: Inline[]): string[] {
  const facts = inlines.flatMap((inline) => {
    switch (inline.t) {
      // 日本語の「4シャンテン」は韓国語で「스샹텐」になり、数字がない。
      // 三桁ごとの区切りは韓国語だけにある
      case "text": return inline.s.replace(/\dシャンテン|(?<=\d),(?=\d{3})/g, "").match(/\d+/g) ?? [];
      case "tile": return [inline.face];
      case "tiles": return [inline.faces.join("")];
      case "num": return [`${inline.value}${inline.unit}`];
      case "term": return inline.as ? factsOf([inline.as]) : [];
    }
  });
  return [...new Set(facts)].sort();
}

/** 文から言語を除いた残り。どの理由をどの順番で伝え、どの牌と数字を挙げるか */
export function skeletonOf(value: unknown): unknown {
  if (Array.isArray(value)) {
    const isLine = value.length > 0 && value.every((each) => typeof each === "object" && each !== null && "t" in each);
    return isLine ? factsOf(value as Inline[]) : value.map(skeletonOf);
  }
  if (typeof value !== "object" || value === null) return value;
  return Object.fromEntries(Object.entries(value).filter(([key]) => key !== "lang" && !(key === "label" && typeof value === "object" && typeof (value as { label: unknown }).label === "string"))
    .map(([key, each]) => [key, skeletonOf(each)]));
}

export const koreanProblems = (explained: Explained): string[] =>
  allLines(explained).flatMap((inlines) => {
    const text = plainText(inlines, "ko");
    const readings = inlines.map((inline) => rubyOf(inline, "ko").reading ?? "").join("");
    return [...(isKorean(text + readings) ? [] : [text]), ...wrongJosa(inlines)];
  });

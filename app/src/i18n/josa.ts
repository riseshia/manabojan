/** [終声があるとき, ないとき]。文の型には、[은]や[을]のように終声があるときの形で書く */
const PARTICLES = {
  은: ["은", "는"], 이: ["이", "가"], 을: ["을", "를"], 과: ["과", "와"], 으로: ["으로", "로"],
  이에요: ["이에요", "예요"], 이나: ["이나", "나"], 이라: ["이라", "라"], 이고: ["이고", "고"], 이면: ["이면", "면"],
} as const;

type Particle = keyof typeof PARTICLES;

const MARK = /\[(은|이|을|과|으로|이에요|이나|이라|이고|이면)\]/g;
/** 「[삼색동순 산쇼쿠도준]」の読み。助詞は読みではなく語に合わせる */
const RUBY_END = / [^\s[\]]+\]$/;
const HANGUL_START = 0xac00;
const HANGUL_END = 0xd7a3;
const FINALS = 28;
const FINAL_RIEUL = 8;
/** 0から9までを韓国語で読んだときの終声 */
const DIGIT_FINALS = [21, FINAL_RIEUL, 0, 16, 0, 0, 1, FINAL_RIEUL, FINAL_RIEUL, 0] as const;

/** 最後の字の終声の番号。0なら終声がない。後ろに付いた括弧は読まないものとする */
function finalOf(word: string): number {
  const last = word.replace(RUBY_END, "").replace(/\s*\([^()]*\)$/, "").trimEnd().at(-1) ?? "";
  const code = last.charCodeAt(0);
  if (code >= HANGUL_START && code <= HANGUL_END) return (code - HANGUL_START) % FINALS;
  return DIGIT_FINALS[Number(last)] ?? 0;
}

export function josa(word: string, particle: Particle): string {
  const final = finalOf(word);
  const [closed, open] = PARTICLES[particle];
  return final === 0 || (particle === "으로" && final === FINAL_RIEUL) ? open : closed;
}

/** textの助詞の印を、前の語に合う助詞に置き換える。beforeはtextより前にある文の全体 */
export function resolveJosa(text: string, before: string): string {
  return text.replace(MARK, (_, particle: Particle, offset: number) => josa(before + text.slice(0, offset), particle));
}

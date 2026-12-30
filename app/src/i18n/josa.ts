/** [받침이 있을 때, 없을 때]. 문장 틀에는 [은], [을]처럼 받침이 있을 때의 꼴로 적는다 */
const PARTICLES = {
  은: ["은", "는"], 이: ["이", "가"], 을: ["을", "를"], 과: ["과", "와"], 으로: ["으로", "로"],
  이에요: ["이에요", "예요"], 이나: ["이나", "나"], 이라: ["이라", "라"], 이고: ["이고", "고"], 이면: ["이면", "면"],
} as const;

type Particle = keyof typeof PARTICLES;

const MARK = /\[(은|이|을|과|으로|이에요|이나|이라|이고|이면)\]/g;
const HANGUL_START = 0xac00;
const HANGUL_END = 0xd7a3;
const FINALS = 28;
const FINAL_RIEUL = 8;
/** 영 일 이 삼 사 오 육 칠 팔 구의 받침 */
const DIGIT_FINALS = [21, FINAL_RIEUL, 0, 16, 0, 0, 1, FINAL_RIEUL, FINAL_RIEUL, 0] as const;

/** 마지막 글자의 받침 번호. 0이면 받침이 없다. 뒤에 붙은 괄호는 읽지 않는 것으로 본다 */
function finalOf(word: string): number {
  const last = word.replace(/\s*\([^()]*\)$/, "").trimEnd().at(-1) ?? "";
  const code = last.charCodeAt(0);
  if (code >= HANGUL_START && code <= HANGUL_END) return (code - HANGUL_START) % FINALS;
  return DIGIT_FINALS[Number(last)] ?? 0;
}

export function josa(word: string, particle: Particle): string {
  const final = finalOf(word);
  const [closed, open] = PARTICLES[particle];
  return final === 0 || (particle === "으로" && final === FINAL_RIEUL) ? open : closed;
}

/** text의 조사 표시를 앞말에 맞는 조사로 바꾼다. before는 text 앞에 있는 글 전체다 */
export function resolveJosa(text: string, before: string): string {
  return text.replace(MARK, (_, particle: Particle, offset: number) => josa(before + text.slice(0, offset), particle));
}

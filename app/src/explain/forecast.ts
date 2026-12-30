import type { YakuId } from "@contract";
import type { Advice, Candidate, Forecast } from "../advisor/types";
import type { Lang } from "../i18n/lang";
import { yakuName } from "./names";
import { type RateFacts, bookOf } from "./phrasebook";
import type { ForecastLine, Inline } from "./types";

/** 검증에서 잰 오차보다 자세히 보이지 않는다 */
const RATE_STEP = 5;
const POINT_STEP = 500;
const SHOWN_YAKU = 3;
/** 1위라도 이만큼 위험하면 요약에서 밝힌다. 리치가 없을 때 이번 타패의 방총률을 내는 기준이기도 하다 */
export const RISKY_DEAL_IN = 0.05;

function rateOf(chance: number): RateFacts {
  const percent = Math.round((chance * 100) / RATE_STEP) * RATE_STEP;
  if (percent === 0) return { percent: RATE_STEP, bound: "under" };
  if (percent === 100) return chance < 1 ? { percent: 100 - RATE_STEP, bound: "over" } : { percent, bound: "exact" };
  return { percent, bound: "about" };
}

/** 화면에 낼 예측값. 상황이 평가 범위를 벗어나면 비어 있다 */
export function forecastLines({ forecast, steps }: Pick<Candidate, "forecast" | "steps">, advice: Advice, lang: Lang): ForecastLine[] {
  const say = bookOf(lang).forecast;
  const { win, dealIn, dealInNow, points, han, yaku, top } = forecast;
  const seat = (advice.me - advice.dealer + 4) % 4;
  const isWon = win === 1;
  const lines: ForecastLine[] = [];
  const add = (id: ForecastLine["id"], value: Inline[]) => lines.push({ id, label: say.labels[id], value });
  const rate = (chance: number) => say.rate(rateOf(chance));

  add("win", rate(win));
  add("dealIn", rate(dealIn));
  // 이번 타패로 쏘일 확률. 리치가 없으면 어느 후보든 눈에 띄게 위험할 때만, 모든 후보에 함께 낸다.
  const isAtRisk = advice.candidates.some((candidate) => candidate.danger.length > 0 || candidate.forecast.dealInNow >= RISKY_DEAL_IN);
  if (isAtRisk && steps.at(-1)!.type === "discard") add("dealInNow", rate(dealInNow));
  // 화료할 일이 거의 없으면 화료했을 때의 값은 뜻이 없다.
  if (points !== null && win * 100 >= RATE_STEP / 2) {
    add("points", say.points(isWon ? points : Math.max(1000, Math.round(points / POINT_STEP) * POINT_STEP), isWon));
    if (han !== null) add("han", say.han(Math.max(1, Math.round(han)), isWon));
    const shown = groupYaku(yaku).filter(({ chance }) => chance * 100 >= RATE_STEP / 2).slice(0, SHOWN_YAKU);
    if (shown.length > 0) {
      add("yaku", say.yaku(shown.map(({ id, chance }) => ({ name: yakuName(id, seat, advice.roundWind, lang), rate: rate(chance) }))));
    }
  }
  add("top", rate(top));
  return lines;
}

/** 역만은 화면에서 이름이 하나뿐이므로 가장 높은 것만 남긴다 */
function groupYaku(yaku: Forecast["yaku"]): { id: YakuId; chance: number }[] {
  const names = new Set<string>();
  return yaku.filter(({ id }) => {
    const name = JSON.stringify(yakuName(id, 0, 1));
    if (names.has(name)) return false;
    names.add(name);
    return true;
  });
}

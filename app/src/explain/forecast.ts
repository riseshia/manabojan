import type { YakuId } from "@contract";
import type { Advice, Candidate, Forecast } from "../advisor/types";
import type { Lang } from "../i18n/lang";
import { yakuName } from "./names";
import { type RateFacts, bookOf } from "./phrasebook";
import type { ForecastLine, Inline } from "./types";

/** 検証で測った誤差より細かくは見せない */
const RATE_STEP = 5;
const POINT_STEP = 500;
const SHOWN_YAKU = 3;
/** 1位でも、これだけ危なければ要約で伝える。リーチがないときに、この打牌の放銃率を出す基準でもある */
export const RISKY_DEAL_IN = 0.05;

function rateOf(chance: number): RateFacts {
  const percent = Math.round((chance * 100) / RATE_STEP) * RATE_STEP;
  if (percent === 0) return { percent: RATE_STEP, bound: "under" };
  if (percent === 100) return chance < 1 ? { percent: 100 - RATE_STEP, bound: "over" } : { percent, bound: "exact" };
  return { percent, bound: "about" };
}

/** 画面に出す予測値 */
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
  // この打牌で放銃する確率。リーチがなければ、どれかの候補が目立って危ないときだけ、すべての候補に出す。
  const isAtRisk = advice.candidates.some((candidate) => candidate.danger.length > 0 || candidate.forecast.dealInNow >= RISKY_DEAL_IN);
  if (isAtRisk && steps.at(-1)!.type === "discard") add("dealInNow", rate(dealInNow));
  // ほとんどアガれないなら、アガったときの値に意味はない。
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

/** 役満は画面での名前が一つしかないので、最も高いものだけを残す */
function groupYaku(yaku: Forecast["yaku"]): { id: YakuId; chance: number }[] {
  const names = new Set<string>();
  return yaku.filter(({ id }) => {
    const name = JSON.stringify(yakuName(id, 0, 1));
    if (names.has(name)) return false;
    names.add(name);
    return true;
  });
}

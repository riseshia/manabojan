import type { YakuId } from "@contract";
import type { Advice, Candidate, Forecast } from "../advisor/types";
import { join, line, num, term } from "./inline";
import { yakuName } from "./names";
import type { ForecastLine, Inline } from "./types";

/** 검증에서 잰 오차보다 자세히 보이지 않는다 */
const RATE_STEP = 5;
const POINT_STEP = 500;
const SHOWN_YAKU = 3;

function rate(chance: number): Inline[] {
  const percent = Math.round((chance * 100) / RATE_STEP) * RATE_STEP;
  if (percent === 0) return line`${RATE_STEP}%未満`;
  if (percent === 100 && chance < 1) return line`${100 - RATE_STEP}%以上`;
  return line`${percent === 100 ? "" : "約"}${percent}%`;
}

/** 화면에 낼 예측값. 상황이 평가 범위를 벗어나면 비어 있다 */
export function forecastLines({ forecast, danger }: Pick<Candidate, "forecast" | "danger">, advice: Advice): ForecastLine[] {
  if (advice.discardConfidence === "outOfScope") return [];
  const { win, dealIn, dealInNow, points, han, yaku, top } = forecast;
  const seat = (advice.me - advice.dealer + 4) % 4;
  const isWon = win === 1;
  const about = isWon ? "" : "約";
  const lines: ForecastLine[] = [
    { id: "win", label: line`アガリ率`, value: rate(win) },
    { id: "dealIn", label: line`この局の${term("houjuu")}率`, value: rate(dealIn) },
  ];
  // 리치한 사람에게 이번 타패로 쏘일 확률. 버리지 않거나 리치가 없으면 따로 보지 않는다.
  if (danger.length > 0) lines.push({ id: "dealInNow", label: line`この牌の${term("houjuu")}率`, value: rate(dealInNow) });
  // 화료할 일이 거의 없으면 화료했을 때의 값은 뜻이 없다.
  if (points !== null && win * 100 >= RATE_STEP / 2) {
    const shownPoints = isWon ? points : Math.max(1000, Math.round(points / POINT_STEP) * POINT_STEP);
    lines.push({ id: "points", label: line`平均${term("daten")}`, value: line`${about}${num(shownPoints, "点")}` });
    if (han !== null) lines.push({ id: "han", label: line`平均の翻数`, value: line`${about}${num(Math.max(1, Math.round(han)), "翻")}` });
    const shown = groupYaku(yaku).filter(({ chance }) => chance * 100 >= RATE_STEP / 2).slice(0, SHOWN_YAKU);
    if (shown.length > 0) {
      const names = shown.map(({ id, chance }) => line`${yakuName(id, seat, advice.roundWind)} ${rate(chance)}`);
      lines.push({ id: "yaku", label: line`付きやすい${term("yaku")}`, value: join(names, "、") });
    }
  }
  lines.push({ id: "top", label: line`${term("top")}率`, value: rate(top) });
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

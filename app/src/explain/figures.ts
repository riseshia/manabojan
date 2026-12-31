import { shownPoints, shownWin } from "../advisor/metrics";
import type { Advice, Aim, Metric } from "../advisor/types";
import type { Lang } from "../i18n/lang";
import { join, line, num, plainText, term } from "./inline";
import { yakuName } from "./names";
import type { Inline } from "./types";

/** 一緒に付く役が多いときは、名前を三つまでにする */
const MAX_AIM_NAMES = 3;

export function percentText(chance: number, lang: Lang): string {
  return shownWin(chance) === 0 ? { ja: "1%未満", ko: "1% 미만" }[lang] : `${shownWin(chance)}%`;
}

/** 文、表、根拠のどこでも、同じ数は同じ刻みで出す */
export function figure(metric: Metric, value: number, lang: Lang): Inline[] {
  if (metric === "points") return value > 0 ? [num(shownPoints(value), "点")] : line`–`;
  if (metric === "ukeire") return [num(value, "枚")];
  if (metric === "top") return line`${(value * 100).toFixed(1)}%`;
  return line`${percentText(value, lang)}`;
}

/** 「中・トイトイ」。ほかに役がない行は、平均点を作っているドラまで名前に入れる: 「リーチ＋ドラ2」。残るとは限らないドラは枚数を書かない */
export function aimName({ ids, dora }: Aim, { me, dealer, roundWind }: Advice, lang: Lang): Inline[] {
  const names = ids.map((id) => {
    if (id !== "commonOnly" && id !== "menzenTsumo") return yakuName(id, (me - dealer + 4) % 4, roundWind, lang);
    const own = id === "commonOnly" ? { ja: "リーチ", ko: "리치" }[lang] : { ja: "ツモ", ko: "쯔모" }[lang];
    const count = dora?.isFixed ? dora.count : null;
    const name = !dora ? { ja: `${own}のみ`, ko: `${own}만` } : { ja: `${own}＋ドラ${count ?? ""}`, ko: `${own} + 도라${count ? ` ${count}` : ""}` };
    return id === "commonOnly" ? [term("commonOnly", { t: "text", s: name[lang] })] : line`${name[lang]}`;
  });
  const unique = [...new Map(names.map((name) => [plainText(name, lang), name])).values()];
  return join(unique.slice(0, MAX_AIM_NAMES), { ja: "・", ko: "·" }[lang]);
}

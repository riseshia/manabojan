import type { FuItem, Limit, WinValue } from "../contract/types.ts";
import { isYaochu } from "./oracle.ts";

const LIMIT_BASE: Record<Limit, number> = { mangan: 2000, haneman: 3000, baiman: 4000, sanbaiman: 6000, yakuman: 8000 };
const roundUp = (points: number) => Math.ceil(points / 100) * 100;

function expectedLimit(value: WinValue): Limit | null {
  if (value.yakuman > 0 || value.han >= 13) return "yakuman";
  if (value.han >= 11) return "sanbaiman";
  if (value.han >= 8) return "baiman";
  if (value.han >= 6) return "haneman";
  return value.han >= 5 || value.fu * 2 ** (value.han + 2) >= 2000 ? "mangan" : null;
}

export function totalPoints(points: WinValue["points"]): number {
  if ("ron" in points) return points.ron;
  return points.fromDealer === null ? points.fromNonDealer * 3 : points.fromDealer + points.fromNonDealer * 2;
}

function isFuItemValid({ id, fu, kind }: FuItem): boolean {
  const tripletBase = { minko: 2, anko: 4, minkan: 8, ankan: 16 };
  switch (id) {
    case "base": return fu === 20 && kind === null;
    case "menzenRon": case "openPinfuRon": return fu === 10 && kind === null;
    case "tsumo": case "wait": return fu === 2 && kind === null;
    case "chiitoi": return fu === 25 && kind === null;
    case "pair": return (fu === 2 || fu === 4) && kind !== null && kind >= 27;
    default: return kind !== null && fu === tripletBase[id] * (isYaochu(kind) ? 2 : 1);
  }
}

/** 符項目の合計、翻の合計、点数表が互いに合うか。役の判定自体はmajiang-coreとの照合が受け持つ。 */
export function breakdownProblems(value: WinValue, isDealer: boolean, isTsumo: boolean): string[] {
  const problems: string[] = [];
  const expect = (isValid: boolean, message: string) => { if (!isValid) problems.push(message); };
  const isYakuman = value.yakuman > 0;
  const fuSum = value.fuItems.reduce((sum, { fu }) => sum + fu, 0);
  const isChiitoi = value.fuItems.some(({ id }) => id === "chiitoi");
  if (isYakuman) {
    expect(value.fu === 0 && value.fuItems.length === 0 && value.han === 0, "役満なら符と翻は0、fuItemsは空配列");
    expect(value.dora.dora + value.dora.red + value.dora.ura === 0, "役満の dora はすべて0");
    expect(value.yaku.every(({ han }) => han === 0), "役満の役は han 0");
    expect(value.yaku.length === value.yakuman, "役満の倍数と役の数");
  } else {
    const { dora, red, ura } = value.dora;
    expect(value.fu === (isChiitoi ? 25 : Math.ceil(fuSum / 10) * 10), `fuItems の合計 ${fuSum} と fu ${value.fu}`);
    expect(!isChiitoi || value.fuItems.length === 1, "七対子は項目が一つ");
    expect(value.han === value.yaku.reduce((sum, { han }) => sum + han, 0) + dora + red + ura, "翻の合計");
    expect(value.yaku.length > 0, "役がない");
    for (const item of value.fuItems) expect(isFuItemValid(item), `符項目 ${JSON.stringify(item)}`);
  }
  const limit = expectedLimit(value);
  expect(value.limit === limit, `limit ${value.limit} (点数表: ${limit})`);
  const base = limit ? LIMIT_BASE[limit] * Math.max(1, value.yakuman) : value.fu * 2 ** (value.han + 2);
  const points = isTsumo
    ? { fromDealer: isDealer ? null : roundUp(base * 2), fromNonDealer: roundUp(isDealer ? base * 2 : base) }
    : { ron: roundUp(base * (isDealer ? 6 : 4)) };
  const isSamePoints = "ron" in points
    ? "ron" in value.points && value.points.ron === points.ron
    : "fromDealer" in value.points && value.points.fromDealer === points.fromDealer && value.points.fromNonDealer === points.fromNonDealer;
  expect(isSamePoints, `points ${JSON.stringify(value.points)} (点数表: ${JSON.stringify(points)})`);
  return problems;
}

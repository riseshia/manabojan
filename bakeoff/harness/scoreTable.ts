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

/** 부 항목의 합, 판의 합, 점수표가 서로 맞는지. 역 판정 자체는 majiang-core와의 대조가 맡는다. */
export function breakdownProblems(value: WinValue, isDealer: boolean, isTsumo: boolean): string[] {
  const problems: string[] = [];
  const expect = (isValid: boolean, message: string) => { if (!isValid) problems.push(message); };
  const isYakuman = value.yakuman > 0;
  const fuSum = value.fuItems.reduce((sum, { fu }) => sum + fu, 0);
  const isChiitoi = value.fuItems.some(({ id }) => id === "chiitoi");
  if (isYakuman) {
    expect(value.fu === 0 && value.fuItems.length === 0 && value.han === 0, "역만이면 부와 판은 0, fuItems는 빈 배열");
    expect(value.dora.dora + value.dora.red + value.dora.ura === 0, "역만의 dora는 모두 0");
    expect(value.yaku.every(({ han }) => han === 0), "역만의 역은 han 0");
    expect(value.yaku.length === value.yakuman, "역만 배수와 역 개수");
  } else {
    const { dora, red, ura } = value.dora;
    expect(value.fu === (isChiitoi ? 25 : Math.ceil(fuSum / 10) * 10), `fuItems 합 ${fuSum}과 fu ${value.fu}`);
    expect(!isChiitoi || value.fuItems.length === 1, "치또이는 항목이 하나");
    expect(value.han === value.yaku.reduce((sum, { han }) => sum + han, 0) + dora + red + ura, "판 합계");
    expect(value.yaku.length > 0, "역이 없음");
    for (const item of value.fuItems) expect(isFuItemValid(item), `부 항목 ${JSON.stringify(item)}`);
  }
  const limit = expectedLimit(value);
  expect(value.limit === limit, `limit ${value.limit} (점수표: ${limit})`);
  const base = limit ? LIMIT_BASE[limit] * Math.max(1, value.yakuman) : value.fu * 2 ** (value.han + 2);
  const points = isTsumo
    ? { fromDealer: isDealer ? null : roundUp(base * 2), fromNonDealer: roundUp(isDealer ? base * 2 : base) }
    : { ron: roundUp(base * (isDealer ? 6 : 4)) };
  const isSamePoints = "ron" in points
    ? "ron" in value.points && value.points.ron === points.ron
    : "fromDealer" in value.points && value.points.fromDealer === points.fromDealer && value.points.fromNonDealer === points.fromNonDealer;
  expect(isSamePoints, `points ${JSON.stringify(value.points)} (점수표: ${JSON.stringify(points)})`);
  return problems;
}

import type { Limit, WinValue } from "../contract/types.ts";

export type Points = WinValue["points"];

export const YAKUMAN_BASE = 8000;
const MANGAN_BASE = 2000;

function roundUp100(points: number): number {
  return Math.ceil(points / 100) * 100;
}

export function pointsOf(base: number, isDealer: boolean, method: "tsumo" | "ron"): Points {
  if (method === "ron") return { ron: roundUp100(base * (isDealer ? 6 : 4)) };
  if (isDealer) return { fromDealer: null, fromNonDealer: roundUp100(base * 2) };
  return { fromDealer: roundUp100(base * 2), fromNonDealer: roundUp100(base) };
}

export function totalPoints(points: Points): number {
  if ("ron" in points) return points.ron;
  if (points.fromDealer === null) return points.fromNonDealer * 3;
  return points.fromDealer + points.fromNonDealer * 2;
}

export function baseOf(han: number, fu: number): { base: number; limit: Limit | null } {
  if (han >= 13) return { base: YAKUMAN_BASE, limit: "yakuman" };
  if (han >= 11) return { base: 6000, limit: "sanbaiman" };
  if (han >= 8) return { base: 4000, limit: "baiman" };
  if (han >= 6) return { base: 3000, limit: "haneman" };
  const base = fu * 2 ** (han + 2);
  if (han >= 5 || base >= MANGAN_BASE) return { base: MANGAN_BASE, limit: "mangan" };
  return { base, limit: null };
}

import { PICK } from "./constants";
import type { Candidate, Metric } from "./types";

/** 画面に出す刻み。これが同じなら、違うとは言わない */
export const shownWin = (chance: number): number => (chance < PICK.listable ? 0 : Math.round(chance * 100));
export const shownPoints = (points: number): number => Math.round(points / 100) * 100;
export const canWin = ({ forecast }: Candidate) => forecast.win >= PICK.listable;

export function valueOf({ forecast, ukeire }: Candidate, metric: Metric): number {
  switch (metric) {
    case "win": return forecast.win;
    case "points": return forecast.points ?? 0;
    case "dealIn": return forecast.dealInNow;
    case "ukeire": return ukeire.total;
    case "top": return forecast.top;
  }
}

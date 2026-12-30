import type { RoundSetup, WinContext, Hand } from "../contract/types";
import { WALL } from "./hand";
export function random(seed: number) {
  return (n: number) => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return Math.floor((seed / 4294967296) * n);
  };
}
export function shuffled(next: (n: number) => number) {
  const wall = [...WALL];
  for (let i = 135; i > 0; i--) {
    const j = next(i + 1);
    [wall[i], wall[j]] = [wall[j]!, wall[i]!];
  }
  return wall;
}
export const tiles = (str: string) =>
  Array.from(str.matchAll(/(\d+)([mpsz])/g)).flatMap((m) => [...m[1]!].map((n) => n + m[2]));
export const hand = (str: string): Hand => ({ concealed: tiles(str), melds: [] });
export const ctx: WinContext = {
  method: "ron",
  seatWind: 1,
  roundWind: 0,
  riichi: "none",
  ippatsu: false,
  rinshan: false,
  chankan: false,
  lastTile: false,
  firstTurn: false,
  doraIndicators: [],
  uraIndicators: [],
};
export function setup(fixed: Record<number, string> = {}): RoundSetup {
  const pool = shuffled(random(791)),
    wall = Array<string>(136).fill("");
  for (const [i, str] of Object.entries(fixed))
    for (const [j, t] of tiles(str).entries()) {
      const pos = Number(i) + j;
      if (!pool.includes(t) || wall[pos]) throw Error("Bad fixture " + pos + " " + t);
      wall[pos] = t;
      pool.splice(pool.indexOf(t), 1);
    }
  return {
    wall: wall.map((t) => t || pool.pop()!),
    roundWind: 0,
    roundNumber: 1,
    honba: 0,
    deposits: 0,
    scores: [25000, 25000, 25000, 25000],
  };
}

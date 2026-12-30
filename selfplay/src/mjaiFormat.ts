import type { PlayerIndex, TileFace } from "../../bakeoff/contract/types.ts";

export type MjaiEvent =
  | { type: "start_game"; names?: string[] }
  | {
      type: "start_kyoku"; bakaze: string; dora_marker: string; kyoku: number; honba: number; kyotaku: number;
      oya: PlayerIndex; scores: number[]; tehais: string[][];
    }
  | { type: "tsumo"; actor: PlayerIndex; pai: string }
  | { type: "dahai"; actor: PlayerIndex; pai: string; tsumogiri: boolean }
  | { type: "reach"; actor: PlayerIndex }
  | { type: "reach_accepted"; actor: PlayerIndex }
  | { type: "pon" | "chi" | "daiminkan"; actor: PlayerIndex; target: PlayerIndex; pai: string; consumed: string[] }
  | { type: "kakan"; actor: PlayerIndex; pai: string; consumed: string[] }
  | { type: "ankan"; actor: PlayerIndex; consumed: string[] }
  | { type: "dora"; dora_marker: string }
  | { type: "hora"; actor: PlayerIndex; target: PlayerIndex; deltas?: number[]; ura_markers?: string[] }
  | { type: "ryukyoku"; deltas?: number[] }
  | { type: "end_kyoku" }
  | { type: "end_game" };

const HONORS = ["E", "S", "W", "N", "P", "F", "C"];

export function toPai(tile: TileFace): string {
  if (tile[1] === "z") return HONORS[Number(tile[0]) - 1]!;
  return tile[0] === "0" ? `5${tile[1]}r` : tile;
}

export function fromPai(pai: string): TileFace {
  const honor = HONORS.indexOf(pai);
  if (honor >= 0) return `${honor + 1}z`;
  if (/^5[mps]r$/.test(pai)) return `0${pai[1]}`;
  if (/^[1-9][mps]$/.test(pai)) return pai;
  throw new Error(`읽을 수 없는 패: ${pai}`);
}

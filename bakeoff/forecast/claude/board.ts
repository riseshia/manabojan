import { countKinds, doraKindOf, isRed, kindOf } from "../../claude/tiles.ts";
import type { PlayerIndex, PublicPlayer, TileKind } from "../../contract/types.ts";
import type { SampleInput } from "../../../selfplay/src/samples.ts";
import { KIND_COUNT } from "./hand.ts";

export type Opponent = {
  player: PlayerIndex;
  state: PublicPlayer;
  isRiichi: boolean;
  /** この相手がロンできない牌。切ったことがある(フリテン)か、ロンされずに通ったのが確実 */
  isSafe: boolean[];
};
export type Board = {
  input: SampleInput;
  /** 種類ごとの自分に見えていない枚数 */
  unseen: number[];
  unseenTotal: number;
  doraCounts: number[];
  opponents: Opponent[];
};

export function seatOf({ dealer }: SampleInput, player: PlayerIndex): number {
  return (player - dealer + 4) % 4;
}

export function isYakuhaiFor(input: SampleInput, player: PlayerIndex, kind: TileKind): boolean {
  return kind >= 31 || kind === 27 + input.roundWind || kind === 27 + seatOf(input, player);
}

function opponentOf(input: SampleInput, player: PlayerIndex): Opponent {
  const state = input.players[player];
  const isSafe = new Array<boolean>(KIND_COUNT).fill(false);
  for (const { tile } of state.river) isSafe[kindOf(tile)] = true;
  // 最後の打牌以降この相手の手は変わっていないので、その後通った牌は待ちでないか同巡フリテン。
  const riichiSeq = state.riichi.status === "accepted" ? state.river.find(({ riichi }) => riichi)?.seq : undefined;
  const since = riichiSeq ?? state.river.at(-1)?.seq ?? Infinity;
  for (const { river } of input.players) {
    for (const { tile, seq } of river) if (seq > since) isSafe[kindOf(tile)] = true;
  }
  return { player, state, isRiichi: state.riichi.status !== "none", isSafe };
}

export function boardOf(input: SampleInput): Board {
  const { players, me, hand, drawn, doraIndicators } = input;
  const seen = countKinds([
    ...hand.concealed,
    ...(drawn ? [drawn.tile] : []),
    ...doraIndicators,
    ...players.flatMap(({ river, melds }) => [
      ...river.filter(({ calledBy }) => calledBy === null).map(({ tile }) => tile),
      ...melds.flatMap(({ tiles }) => tiles),
    ]),
  ]);
  const unseen = seen.map((count) => Math.max(0, 4 - count));
  const doraCounts = new Array<number>(KIND_COUNT).fill(0);
  for (const indicator of doraIndicators) doraCounts[doraKindOf(indicator)]!++;
  return {
    input,
    unseen,
    unseenTotal: unseen.reduce((sum, count) => sum + count, 0),
    doraCounts,
    opponents: [1, 2, 3].map((step) => opponentOf(input, ((me + step) % 4) as PlayerIndex)),
  };
}

export function doraIn(tiles: readonly string[], doraCounts: readonly number[]): number {
  return tiles.reduce((sum, tile) => sum + doraCounts[kindOf(tile)]! + (isRed(tile) ? 1 : 0), 0);
}

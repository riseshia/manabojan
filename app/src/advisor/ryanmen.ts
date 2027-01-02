import type { PlayerIndex, TileKind } from "@contract";
import { type Sight, genbutsuOf } from "./sight";
import type { Safety } from "./types";

/** 両面待ちを消した牌。own = 本人が切った牌、passed = リーチの後に、ほかの人が切って当たらなかった牌、gone = 両面に要る真ん中の牌で、四枚とも見えている */
export type Block = { kind: TileKind; by: "own" | "passed" | "gone" };
/** 両面待ち一つ。waitsは低いほうと高いほう。blocksが空なら、まだ残っている */
export type Line = { waits: [TileKind, TileKind]; blocks: Block[] };
/** リーチした人に残っている両面待ち。linesは萬子、筒子、索子の順に、14、25、36、47、58、69 */
export type RiichiRead = { player: PlayerIndex; lines: Line[] };

const SUITS = [0, 9, 18] as const;
const LOWS = [0, 1, 2, 3, 4, 5] as const;

export function riichiReadsOf(sight: Sight): RiichiRead[] {
  return sight.threats.map((player) => {
    const safe = genbutsuOf(sight, player);
    return { player, lines: SUITS.flatMap((suit) => LOWS.map((low) => lineOf(suit + low))) };

    function lineOf(low: TileKind): Line {
      const waits: [TileKind, TileKind] = [low, low + 3];
      const passed = waits.flatMap((kind): Block[] => {
        const ref = safe.get(kind);
        return ref ? [{ kind, by: ref.at === "river" && ref.player === player ? "own" : "passed" }] : [];
      });
      const gone = [low + 1, low + 2].filter((kind) => sight.unseen[kind] === 0).map((kind): Block => ({ kind, by: "gone" }));
      return { waits, blocks: passed.length > 0 ? passed : gone };
    }
  });
}

/** 両面の二枚が待つ、両端の牌。34なら2と5 */
export const sujiOf = ([low, high]: TileKind[]): Line["waits"] => [low! - 1, high! + 1];

export const isOpen = ({ blocks }: Line): boolean => blocks.length === 0;

/**
 * 残った両面が一つの色に集まっていること。suitは集まった色、waitsは見ている牌が当たる両面。
 * goneは両面が全部消えた色、fewは一つだけ残る色。safeは、比べる推奨の牌がその人に当たらない理由
 */
export type Crowd = { suit: number; waits: Line["waits"][]; gone: number[]; few: number[]; safe: Exclude<Safety["by"], "NO_SHAPE"> | null };

/** ほかの二色を合わせても二つまでなので、三つ残れば必ず過半になり、「大半」と言える */
const CROWDED = 3;
const FEW = 1;

/** この牌が、残った両面の集まる色の牌で、その両面に当たるときだけ */
export function crowdOf({ lines }: RiichiRead, kind: TileKind): Omit<Crowd, "safe"> | null {
  const suitOf = (each: TileKind) => Math.floor(each / 9);
  const open = lines.filter(isOpen);
  const countOf = (suit: number) => open.filter(({ waits }) => suitOf(waits[0]) === suit).length;
  const suit = suitOf(kind);
  const waits = open.filter((line) => line.waits.includes(kind)).map((line) => line.waits);
  const others = [0, 1, 2].filter((each) => each !== suit);
  if (waits.length === 0 || countOf(suit) < CROWDED || others.some((each) => countOf(each) > FEW)) return null;
  return { suit, waits, gone: others.filter((each) => countOf(each) === 0), few: others.filter((each) => countOf(each) === FEW) };
}

import type { MeldSet, MeldShape } from "./melds";
import type { WaitPoints } from "./graph";
import { core } from "@core";
import type { NoWin, TileFace, TileKind, WinContext, WinValue } from "@contract";
import { faceOf } from "../tiles";

/** リーチで増える飜(一発、裏ドラ)が0、1、2のときの割合 */
const RIICHI_EXTRA = [0.57, 0.31, 0.12] as const;
const YAKUMAN_HAN = 13;

export type PointsInput = {
  seatWind: number;
  roundWind: WinContext["roundWind"];
  doraIndicators: TileFace[];
  /** 鳴いていない手にある赤五の牌の種類。その種類を持つあいだは赤とみなす */
  reds: ReadonlySet<TileKind>;
  /** もう晒した牌と今鳴く牌にある赤五の数。手から出す赤は数えない */
  calledReds: number;
  /** もう晒した牌の、種類ごとの枚数。これより多い分は、手から鳴きに出した牌とみなす */
  called: ArrayLike<number>;
  /** 決める前に手(副露を含む)にある枚数 */
  held: ArrayLike<number>;
  /** まだ見えていない五が、赤五である割合。[牌の種類] */
  redShare: ReadonlyMap<TileKind, number>;
};

function facesOf({ type, kind }: MeldShape): TileFace[] {
  if (type === "chi") return [0, 1, 2].map((offset) => faceOf(kind + offset));
  return new Array<TileFace>(type === "pon" ? 3 : 4).fill(faceOf(kind));
}

function scoreOf(han: number, fu: number, isDealer: boolean, isTsumo: boolean): number {
  const base = han >= 13 ? 8000 : han >= 11 ? 6000 : han >= 8 ? 4000 : han >= 6 ? 3000 : han >= 5 ? 2000 : Math.min(2000, fu * 2 ** (han + 2));
  const up = (points: number) => Math.ceil(points / 100) * 100;
  if (!isTsumo) return up(base * (isDealer ? 6 : 4));
  return isDealer ? up(base * 2) * 3 : up(base * 2) + up(base) * 2;
}

export function createWinPoints({ seatWind, roundWind, doraIndicators, reds, calledReds, called, held, redShare }: PointsInput) {
  const isDealer = seatWind === 0;
  return (concealed: Uint8Array, { melds, counts, isMenzen }: MeldSet, kind: TileKind): WaitPoints => {
    const tiles: TileFace[] = [];
    for (let each = 0; each < concealed.length; each++) for (let copy = 0; copy < concealed[each]!; copy++) {
      tiles.push(copy === 0 && reds.has(each) ? `0${faceOf(each)[1]}` as TileFace : faceOf(each));
    }
    const hand = { concealed: tiles, melds: melds.map((meld) => ({ type: meld.type, tiles: facesOf(meld), calledTile: null, from: null, seq: null })) };
    // これから引く五と鳴く五が赤い見込みの分だけ、一飜高い点を混ぜる。
    let redChance = 0;
    for (const [each, share] of redShare) redChance += share * Math.max(0, concealed[each]! + counts[each]! + Number(each === kind) - held[each]!);
    redChance = Math.min(1, redChance);
    // 晒した牌は種類だけで組み立てるので、その中の赤は飜に直接足す。
    let openReds = calledReds;
    for (const red of reds) openReds += Number(concealed[red] === 0 && counts[red]! > called[red]!);
    /** [ふつうの点、海底か河底の点] */
    const points = (method: "tsumo" | "ron", isRiichi: boolean): [number, number] => {
      const isTsumo = method === "tsumo";
      const evaluate = (lastTile: boolean) => core.evaluateWin(hand, faceOf(kind), {
        method, seatWind: seatWind as WinContext["seatWind"], roundWind, riichi: isRiichi ? "riichi" : "none", doraIndicators, uraIndicators: [],
        ippatsu: false, rinshan: false, chankan: false, lastTile, firstTurn: false,
      });
      const valueOf = (result: WinValue | NoWin, more: number): number => {
        if (!result.ok) return 0;
        if (result.yakuman > 0) return scoreOf(YAKUMAN_HAN, 0, isDealer, isTsumo) * result.yakuman;
        const han = result.han + openReds + more;
        const score = (extra: number) => (1 - redChance) * scoreOf(han + extra, result.fu, isDealer, isTsumo) + redChance * scoreOf(han + extra + 1, result.fu, isDealer, isTsumo);
        return isRiichi ? RIICHI_EXTRA.reduce((sum, share, extra) => sum + share * score(extra), 0) : score(0);
      };
      const result = evaluate(false);
      // 役があれば一飜増えるだけ。役がなければ、最後の一枚でだけアガれる。
      return [valueOf(result, 0), result.ok ? valueOf(result, 1) : valueOf(evaluate(true), 0)];
    };
    const none: [number, number] = [0, 0];
    const [tsumo, ron] = [points("tsumo", false), points("ron", false)];
    const [riichiTsumo, riichiRon] = isMenzen ? [points("tsumo", true), points("ron", true)] : [none, none];
    return [tsumo[0], ron[0], riichiTsumo[0], riichiRon[0], tsumo[1], ron[1], riichiTsumo[1], riichiRon[1]];
  };
}

import { OTHERS_END_BY_TURN, RIICHI_ENDS, RON_CHANCE, TYPICAL_UKEIRE, WAIT_AVAILABILITY } from "./constants";
import { currentTurn, drawsLeft } from "./evaluate";
import { discardOf } from "./reasons";
import type { Sight } from "./sight";
import type { Candidate, WinReason } from "./types";

type Pace = { shanten: number; ukeire: number; draws: number; turn: number; riichis: number };

/** 比べる元にする、ふつうの手と場。中盤に入る前のイーシャンテンで、リーチ者がいない */
const PLAIN = { shanten: 1, draws: 12, turn: 6 } as const;
/** 理由と呼べるのは、ふつうのときよりアガリ確率をこの倍率以上動かすもの */
const TELLING_RATIO = 1.25;
/** ツモが少ないと言うのは、残りがこの回数まで */
const FEW_DRAWS = 7;
/** 確率を下げるものを、高い確率の理由にしない。上げるものはその逆 */
const [LOW_MAX, HIGH_MIN] = [0.5, 0.3];

/** この局のアガリ確率を、いちばん大きく左右しているもの */
export function createOutlook({ view, unseenTotal, threats }: Sight) {
  /** 進み具合だけで見た、粗いアガリ確率。画面には出さず、条件を一つだけ替えたときの動きを比べるのに使う */
  function winAt({ shanten, ukeire, draws, turn, riichis }: Pace): number {
    const stages = Array.from({ length: shanten + 1 }, (_, left) => {
      const tiles = left === shanten ? ukeire : TYPICAL_UKEIRE[Math.min(left, TYPICAL_UKEIRE.length - 1)]!;
      return Math.min(1, (tiles / unseenTotal) * (left === 0 ? (1 + RON_CHANCE) * WAIT_AVAILABILITY : 1));
    });
    let at = stages.map((_, left): number => (left === shanten ? 1 : 0));
    let won = 0;
    for (let i = 0; i < draws; i++) {
      won += at[0]! * stages[0]!;
      const ends = riichis > 0 ? RIICHI_ENDS[riichis]! : OTHERS_END_BY_TURN[Math.min(turn + i, OTHERS_END_BY_TURN.length - 1)]!;
      at = at.map((share, left) => (1 - ends) * (share * (1 - stages[left]!) + (left < shanten ? at[left + 1]! * stages[left + 1]! : 0)));
    }
    return won;
  }

  /** isToldは、同じカードの別の文ですでに言ったもの */
  return function reasonOf(candidate: Candidate, isTold: (code: WinReason["code"]) => boolean): WinReason | null {
    const { shanten, forecast: { win }, ukeire: { total } } = candidate;
    const pace: Pace = { shanten, ukeire: total, draws: drawsLeft(view, discardOf(candidate) === null), turn: currentTurn(view), riichis: threats.length };
    const now = winAt(pace);
    if (now === 0) return null;
    const moved = (change: Partial<Pace>) => Math.log(winAt({ ...pace, ...change }) / now);
    const typical = TYPICAL_UKEIRE[Math.min(shanten, TYPICAL_UKEIRE.length - 1)]!;
    /** lowersは、ふつうのときよりどれだけ確率を下げているか */
    const found: { reason: WinReason; lowers: number }[] = [
      { reason: { code: "TILES", count: total, isWait: shanten === 0, isMany: total > typical }, lowers: moved({ ukeire: typical }) },
    ];
    if (shanten > PLAIN.shanten) found.push({ reason: { code: "DISTANCE", count: shanten }, lowers: moved({ shanten: PLAIN.shanten, ukeire: TYPICAL_UKEIRE[PLAIN.shanten] }) });
    if (pace.draws <= FEW_DRAWS) found.push({ reason: { code: "DRAWS", count: pace.draws }, lowers: moved({ draws: PLAIN.draws, turn: PLAIN.turn }) });
    if (threats.length > 0) found.push({ reason: { code: "RIICHI", player: threats.length === 1 ? threats[0]! : null }, lowers: moved({ riichis: 0 }) });
    const [main] = found
      .filter(({ reason: { code }, lowers }) => !isTold(code) && Math.abs(lowers) >= Math.log(TELLING_RATIO) && (lowers > 0 ? win < LOW_MAX : win >= HIGH_MIN))
      .sort((a, b) => Math.abs(b.lowers) - Math.abs(a.lowers));
    return main?.reason ?? null;
  };
}

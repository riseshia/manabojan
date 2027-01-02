import type { PlayerIndex, RoundResult, RoundSetup } from "@contract";

/** 局を始める条件。牌山だけは局ごとに積む */
export type RoundStart = Omit<RoundSetup, "wall">;
/** 1着から順に並ぶ */
export type Standing = { player: PlayerIndex; score: number };
export type MatchStep = { kind: "next"; start: RoundStart } | { kind: "end"; standings: Standing[]; deposits: number };

export const MATCH_MODES = ["single", "east"] as const;
/** singleは東1局だけの一局戦、eastは東風戦 */
export type MatchMode = (typeof MATCH_MODES)[number];
export type ModeStep = MatchStep | { kind: "singleEnd" };

export const FIRST_ROUND: RoundStart = {
  roundWind: 0,
  roundNumber: 1,
  honba: 0,
  deposits: 0,
  scores: [25000, 25000, 25000, 25000],
};
const RETURN_SCORE = 30000;
const RIICHI_STICK = 1000;

/** 同点なら東1局の席順で上の人が上位になる */
export function standingsOf(scores: RoundResult["scores"]): Standing[] {
  return ([0, 1, 2, 3] as const)
    .map((player) => ({ player, score: scores[player] }))
    .sort((a, b) => b.score - a.score || a.player - b.player);
}

function isOver({ roundWind, roundNumber }: RoundStart, { outcome, scores, dealerContinues }: RoundResult): boolean {
  if (scores.some((score) => score < 0)) return true;
  if (roundWind === 0 && roundNumber < 4) return false;
  if (dealerContinues) {
    const [first] = standingsOf(scores);
    return outcome.type !== "abort" && first!.player === roundNumber - 1 && first!.score >= RETURN_SCORE;
  }
  return scores.some((score) => score >= RETURN_SCORE) || (roundWind === 1 && roundNumber === 4);
}

function startAfter({ roundWind, roundNumber }: RoundStart, result: RoundResult): RoundStart {
  const { dealerContinues, nextHonba: honba, deposits, scores } = result;
  const stakes = { honba, deposits, scores };
  if (dealerContinues) return { roundWind, roundNumber, ...stakes };
  if (roundNumber === 4) return { roundWind: 1, roundNumber: 1, ...stakes };
  return { roundWind, roundNumber: (roundNumber + 1) as RoundStart["roundNumber"], ...stakes };
}

export function afterRound(start: RoundStart, result: RoundResult): MatchStep {
  if (!isOver(start, result)) return { kind: "next", start: startAfter(start, result) };
  const [first, ...others] = standingsOf(result.scores);
  const deposits = result.deposits * RIICHI_STICK;
  return { kind: "end", standings: [{ ...first!, score: first!.score + deposits }, ...others], deposits };
}

/** 対局に続きがあるか。今やめると、続きは打てなくなる。resultは、今の局が終わっていなければnull */
export function isUnfinished(mode: MatchMode, start: RoundStart, result: RoundResult | null): boolean {
  return !result || stepAfter(mode, start, result).kind === "next";
}

/** 一局戦は結果によらず1局で終わる。順位を付けないので、残った供託もだれの点数にも加えない */
export function stepAfter(mode: MatchMode, start: RoundStart, result: RoundResult): ModeStep {
  return mode === "single" ? { kind: "singleEnd" } : afterRound(start, result);
}

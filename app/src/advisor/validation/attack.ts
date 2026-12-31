import type { PlayerView, TileFace } from "@contract";
import { advise } from "../index";
import { quietPosition } from "./positions";
import { type CandidateResult, measureDiscards } from "./rollout";
import { simpleDiscard } from "./simple";
import { shantenOf } from "./fastHand";

export type AttackRecord = {
  seed: number;
  hand: string;
  turn: number;
  /** 最も良い打牌のあとのシャンテン */
  shanten: number;
  best: TileFace;
  engine: Choice;
  simple: Choice;
  results: { tile: TileFace; ev: number; winRate: number; averageWin: number; isShantenBack: boolean }[];
  /** シャンテンを戻さない打牌のうちの最善。戻すことが本当に必要な局面がどれだけあるかを見る */
  bestForward: Choice;
  elapsed: number;
};
/** lossは、最善の代わりにこの打牌を選んで失う、1局あたりの平均得点 */
type Choice = { tile: TileFace; loss: number; isShantenBack: boolean };

/**
 * 標本の半分で最善を選び、残りの半分で差を測る。同じ標本で選んで測ると、
 * たまたま高く出た候補が最善になり、損失がふくらむ。
 */
function lossOf(results: CandidateResult[], tile: TileFace): number {
  const chosen = results.find((result) => result.tile === tile)!;
  const half = (pick: 0 | 1, measure: 0 | 1) => {
    const best = results.reduce((a, b) => (b.halves[pick] > a.halves[pick] ? b : a));
    return best.halves[measure] - chosen.halves[measure];
  };
  return (half(0, 1) + half(1, 0)) / 2;
}

function shantenAfter(view: PlayerView, tile: TileFace): number {
  const counts = new Uint8Array(34);
  const kindOf = (face: TileFace) => "mpsz".indexOf(face[1]!) * 9 + (Number(face[0]) || 5) - 1;
  for (const held of [...view.hand.concealed, view.drawn!.tile]) counts[kindOf(held)]!++;
  counts[kindOf(tile)]!--;
  return shantenOf(counts);
}

export type Truth = { seed: number; results: CandidateResult[] };

/** エンジンと関係のない測定なので、ファイルに残して何度も採点に使う */
export function measureTruth(seed: number, samples: number): Truth | null {
  const view = quietPosition(seed);
  return view && { seed, results: measureDiscards(view, samples, seed) };
}

export function gradePosition({ seed, results }: Truth): AttackRecord | null {
  const view = quietPosition(seed)!;
  const shanten = Math.min(...results.map(({ tile }) => shantenAfter(view, tile)));
  const start = performance.now();
  const advice = advise(view)!;
  const elapsed = performance.now() - start;
  const top = advice.candidates.find(({ id }) => id === advice.ranking[0]!.candidateId)!.steps.at(-1)!;
  if (top.type !== "discard") return null;
  const choice = (tile: TileFace): Choice =>
    ({ tile, loss: lossOf(results, tile), isShantenBack: shantenAfter(view, tile) > shanten });
  const sorted = results
    .map(({ tile, halves, winRate, averageWin }) =>
      ({ tile, ev: (halves[0] + halves[1]) / 2, winRate, averageWin, isShantenBack: shantenAfter(view, tile) > shanten }))
    .sort((a, b) => b.ev - a.ev);
  return {
    seed, hand: `${view.hand.concealed.join(" ")} + ${view.drawn!.tile} (ドラ表 ${view.doraIndicators.join(" ")})`,
    turn: view.players[view.me].river.length + 1, shanten, best: sorted[0]!.tile, elapsed,
    engine: choice(top.tile), simple: choice(simpleDiscard(view)), results: sorted,
    bestForward: choice(sorted.find((result) => !result.isShantenBack)!.tile),
  };
}

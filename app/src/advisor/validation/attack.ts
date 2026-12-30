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
  /** 가장 좋은 타패 뒤의 샹텐 */
  shanten: number;
  best: TileFace;
  engine: Choice;
  simple: Choice;
  results: { tile: TileFace; ev: number; winRate: number; averageWin: number; isShantenBack: boolean }[];
  /** 샹텐을 되돌리지 않는 타패 가운데 최선. 후퇴가 정말 필요한 국면이 얼마나 있는지 본다 */
  bestForward: Choice;
  elapsed: number;
};
/** loss는 최선 대신 이 타패를 골라 잃는 국당 평균 득점 */
type Choice = { tile: TileFace; loss: number; isShantenBack: boolean };

/**
 * 표본 절반으로 최선을 고르고 나머지 절반으로 차이를 잰다. 같은 표본으로 고르고 재면
 * 우연히 높게 나온 후보가 최선이 되어 손실이 부풀려진다.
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

/** 엔진과 무관한 측정이라 파일에 남겨 두고 여러 번 채점에 쓴다 */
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

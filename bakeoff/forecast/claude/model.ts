import type { Action } from "../../contract/types.ts";
import type { SampleInput } from "../../../selfplay/src/samples.ts";
import { immediatePoints } from "./afterState.ts";
import { boardOf } from "./board.ts";
import { type CaseFeatures, type DangerModel, createCaseReader } from "./features.ts";
import { type Network, type PackedNetwork, run, unpack } from "./network.ts";

/** この行動をした後のこの局の結果。pointsは和了した場合の平均打点(本場と供託を除く) */
export type Prediction = { win: number; dealIn: number; points: number };
export type Model = { danger: DangerModel; outcome: Network[]; points: Network[] };
export type PackedModel = { tenpai: PackedNetwork; tile: PackedNetwork; outcome: PackedNetwork[]; points: PackedNetwork[] };

const POINTS_UNIT = 1000;

export function unpackModel({ tenpai, tile, outcome, points }: PackedModel): Model {
  return { danger: { tenpai: unpack(tenpai), tile: unpack(tile) }, outcome: outcome.map(unpack), points: points.map(unpack) };
}

function average(values: readonly number[]): number {
  return values.reduce((sum, value) => sum + value, 0) / values.length;
}

/** [和了、放銃、その他]のスコアを和了と放銃の確率に変える */
function sharesOf(network: Network, inputs: readonly number[]): Pick<Prediction, "win" | "dealIn"> {
  const scores = run(network, inputs);
  const highest = Math.max(...scores);
  const [win, dealIn, other] = Array.from(scores, (score) => Math.exp(score - highest)) as [number, number, number];
  const total = win + dealIn + other;
  return { win: win / total, dealIn: dealIn / total };
}

function predictOngoing({ outcome, points }: Model, { values, exposure }: CaseFeatures): Prediction {
  const inputs = Object.values(values);
  const later = outcome.map((network) => sharesOf(network, inputs));
  return {
    win: (1 - exposure) * average(later.map(({ win }) => win)),
    dealIn: exposure + (1 - exposure) * average(later.map(({ dealIn }) => dealIn)),
    points: average(points.map((network) => Math.exp(run(network, inputs)[0]!))) * POINTS_UNIT,
  };
}

/** 一局面の候補が相手の読みと手の読みを共有する */
export function createPredictor(model: Model, input: SampleInput): (action: Action) => Prediction {
  const read = createCaseReader(input, model.danger);
  return (action) => {
    if (action.type === "tsumo" || action.type === "ron") {
      return { win: 1, dealIn: 0, points: immediatePoints(boardOf(input), action.type) };
    }
    if (action.type === "kyuushu") return { win: 0, dealIn: 0, points: 0 };
    return predictOngoing(model, read(action));
  };
}

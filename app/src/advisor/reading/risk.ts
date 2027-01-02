import type { PlayerIndex, PlayerView } from "@contract";
import { LOSS_POINTS } from "../constants";
import { type Exposure, exposureTo } from "../dealIn";
import { sightOf } from "../sight";
import { KIND_COUNT, PLAYERS } from "../tiles";
import type { Risk } from "./model";

const HONBA_POINTS = 300;
const meanLoss = (loss: Exposure["loss"], isDealer: boolean): number =>
  LOSS_POINTS[loss][isDealer ? "dealer" : "nonDealer"].reduce((sum, [points, share]) => sum + points * share, 0);

/** その巡目に切ったときの、三人を合わせた危険。riichiの席は、これからリーチするものとして読む */
export function riskOf(view: PlayerView, turn: number, riichi: PlayerIndex | null): Risk {
  const players = view.players.map((each, player) =>
    (player === riichi ? { ...each, riichi: { ...each.riichi, status: "accepted" } } : each)) as PlayerView["players"];
  const sight = sightOf({ ...view, players });
  const exposures = PLAYERS.filter((player) => player !== view.me).map((player) => exposureTo(sight, player, turn));
  const rate = new Float64Array(KIND_COUNT);
  const loss = new Float64Array(KIND_COUNT);
  for (let kind = 0; kind < KIND_COUNT; kind++) {
    const each = exposures.map((exposureOf) => exposureOf(kind));
    const sum = each.reduce((total, exposure) => total + exposure.rate, 0);
    const lost = each.reduce((total, exposure) => total + exposure.rate * (meanLoss(exposure.loss, exposure.player === view.dealer) + view.honba * HONBA_POINTS), 0);
    rate[kind] = 1 - each.reduce((safe, exposure) => safe * (1 - exposure.rate), 1);
    loss[kind] = sum > 0 ? lost / sum : 0;
  }
  return { rate, loss };
}

export function averageOf(risks: Risk[]): Risk {
  const rate = new Float64Array(KIND_COUNT);
  const loss = new Float64Array(KIND_COUNT);
  for (let kind = 0; kind < KIND_COUNT; kind++) {
    const lost = risks.reduce((sum, each) => sum + each.rate[kind]! * each.loss[kind]!, 0);
    const rates = risks.reduce((sum, each) => sum + each.rate[kind]!, 0);
    rate[kind] = rates / risks.length;
    loss[kind] = rates > 0 ? lost / rates : 0;
  }
  return { rate, loss };
}

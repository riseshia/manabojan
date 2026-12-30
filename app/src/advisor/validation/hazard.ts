import { core } from "@core";
import type { PlayerIndex } from "@contract";
import { randomFrom } from "./rollout";
import { shuffledWall } from "./walls";

/** 타패 한 번과, 그다음 내 차례가 오기 전에 벌어진 일. 끝까지 미는 simpleCpu 넷의 국에서 센다 */
export type HazardRecord = { turn: number; threats: number; isRiichi: boolean; dealtIn: number; othersWon: number; lost: number }[];

export function measureHazard(seed: number): HazardRecord {
  let { state } = core.createRound({
    wall: shuffledWall(randomFrom(seed)), roundWind: 0, roundNumber: 1, honba: 0, deposits: 0, scores: [25000, 25000, 25000, 25000],
  });
  const records: HazardRecord = [];
  const latest = new Map<PlayerIndex, HazardRecord[number]>();
  while (!core.resultOf(state)) {
    const { player } = core.pendingDecisions(state)[0]!;
    const view = core.viewFor(state, player);
    const action = core.simpleCpu(view);
    if (action.type === "discard") {
      const threats = view.players.filter(({ riichi }, other) => other !== player && riichi.status !== "none").length;
      const isRiichi = action.riichi || view.players[player].riichi.status !== "none";
      const record = { turn: view.players[player].river.length + 1, threats, isRiichi, dealtIn: 0, othersWon: 0, lost: 0 };
      records.push(record);
      latest.set(player, record);
    }
    state = core.applyAction(state, player, action).state;
  }
  const { outcome, deltas } = core.resultOf(state)!;
  if (outcome.type !== "win") return records;
  for (const [player, record] of latest) {
    if (outcome.wins.some(({ from }) => from === player)) Object.assign(record, { dealtIn: 1, lost: -deltas[player] });
    else if (outcome.wins.every(({ winner }) => winner !== player)) record.othersWon = 1;
  }
  return records;
}

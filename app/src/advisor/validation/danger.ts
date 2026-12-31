import { core } from "@core";
import { dangerOf } from "../danger";
import { exposureTo } from "../dealIn";
import type { DangerByOpponent } from "../types";
import { sightOf } from "../sight";
import { kindOf } from "../tiles";
import { randomFrom } from "./rollout";
import { shuffledWall } from "./walls";

export type DangerRecord = {
  /** リーチ1人に捨てた牌ごとの、エンジンのラベルと予測、実際にその人に放銃したか */
  discards: { label: string; combinations: number; /** 形ごとの組み合わせの数 */ shapes: Record<string, number>; turn: number; predicted: number; actual: number }[];
  /** リーチした手のアガリ。ロンとツモの比から「相手3人の捨て牌」の分を求める */
  riichiWins: { isTsumo: boolean; hasRival: boolean }[];
};

function shapesOf({ shapes }: DangerByOpponent): Record<string, number> {
  const counts: Record<string, number> = {};
  for (const { shape, combinations } of shapes) counts[shape] = (counts[shape] ?? 0) + combinations;
  return counts;
}

export function measureDanger(seed: number): DangerRecord {
  let { state } = core.createRound({
    wall: shuffledWall(randomFrom(seed)), roundWind: 0, roundNumber: 1, honba: 0, deposits: 0, scores: [25000, 25000, 25000, 25000],
  });
  const discards: DangerRecord["discards"] = [];
  let latest: { player: number; threat: number; record: DangerRecord["discards"][number] } | null = null;
  while (!core.resultOf(state)) {
    const { player } = core.pendingDecisions(state)[0]!;
    const view = core.viewFor(state, player);
    const action = core.simpleCpu(view);
    if (action.type === "discard") {
      latest = null;
      const sight = sightOf(view);
      const [threat] = sight.threats;
      if (sight.threats.length === 1) {
        const danger = dangerOf(sight, threat!, kindOf(action.tile));
        const turn = view.players[player].river.length + 1;
        const record = { label: danger.label, combinations: danger.combinations, shapes: shapesOf(danger), turn, predicted: exposureTo(sight, threat!, turn)(kindOf(action.tile), danger).rate, actual: 0 };
        discards.push(record);
        latest = { player, threat: threat!, record };
      }
    }
    state = core.applyAction(state, player, action).state;
  }
  const { outcome } = core.resultOf(state)!;
  const wins = outcome.type === "win" ? outcome.wins : [];
  if (latest && wins.some(({ winner, from }) => winner === latest!.threat && from === latest!.player)) latest.record.actual = 1;
  const { players } = core.viewFor(state, 0);
  const isRiichi = (player: number) => players[player]!.riichi.status !== "none";
  return {
    discards,
    riichiWins: wins.filter(({ winner }) => isRiichi(winner)).map(({ winner, from }) => ({
      isTsumo: from === null, hasRival: players.some((_, player) => player !== winner && isRiichi(player)),
    })),
  };
}

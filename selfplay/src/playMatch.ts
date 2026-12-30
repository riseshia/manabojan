import { FIRST_ROUND, afterRound } from "../../app/src/match/match.ts";
import { shuffledWall } from "../../app/src/match/wall.ts";
import { type CoreEvent, core } from "../../bakeoff/claude/index.ts";
import { createRandom } from "../../bakeoff/claude/testing/random.ts";
import type { RoundResult, RoundSetup } from "../../bakeoff/contract/types.ts";
import type { Player } from "./players.ts";
import type { MatchRecord, RoundRecord } from "./record.ts";

type Seats<T> = [T, T, T, T];

async function playRound(setup: RoundSetup, players: Seats<Player>): Promise<{ record: RoundRecord; result: RoundResult }> {
  let { state, events } = core.createRound(setup);
  const all: CoreEvent[] = [...events];
  for (;;) {
    const result = core.resultOf(state);
    if (result) return { record: { events: all, unobserved: [] }, result };
    const asked = state;
    const answers = await Promise.all(
      core.pendingDecisions(asked).map(async ({ player }) => ({ player, action: await players[player](core.viewFor(asked, player)) })),
    );
    for (const { player, action } of answers) {
      ({ state, events } = core.applyAction(state, player, action));
      all.push(...events);
    }
  }
}

export async function playMatch(seed: number, players: Seats<Player>, names: Seats<string>): Promise<MatchRecord> {
  const random = createRandom(seed);
  const rounds: RoundRecord[] = [];
  let start = FIRST_ROUND;
  for (;;) {
    const { record, result } = await playRound({ ...start, wall: shuffledWall(random) }, players);
    rounds.push(record);
    const step = afterRound(start, result);
    if (step.kind === "end") return { id: `s${seed}`, source: "selfplay", players: names, rounds, standings: step.standings };
    start = step.start;
  }
}

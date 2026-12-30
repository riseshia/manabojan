import { isDeepStrictEqual } from "node:util";
import { type RoundState, core } from "../../bakeoff/claude/index.ts";
import { responseActions, turnActions } from "../../bakeoff/claude/legal.ts";
import { type PlayerState, perPlayer } from "../../bakeoff/claude/state.ts";
import { type Random, createRandom, shuffle } from "../../bakeoff/claude/testing/random.ts";
import { PLAYERS } from "../../bakeoff/claude/tiles.ts";
import type { PlayerIndex, TileFace } from "../../bakeoff/contract/types.ts";
import { decisionsOf, resultOf } from "./decisions.ts";
import { matchToMjai } from "./mjaiExport.ts";
import type { MjaiEvent } from "./mjaiFormat.ts";
import { matchFromMjai } from "./mjaiImport.ts";
import type { MatchRecord } from "./record.ts";
import { inputOf, samplesOf } from "./samples.ts";

export type Counts = Record<string, number>;

function add(counts: Counts, key: string, amount = 1): void {
  counts[key] = (counts[key] ?? 0) + amount;
}

function assertSame(actual: unknown, expected: unknown, message: string): void {
  if (!isDeepStrictEqual(actual, expected)) throw new Error(message);
}

/** mjai로 내보냈다가 읽어도 모든 결정의 네 시야, 고른 행동, 결과, 학습 표본이 같은가 */
export function checkRoundTrip(match: MatchRecord, counts: Counts): void {
  const exported = matchToMjai(match);
  const imported = matchFromMjai(JSON.parse(JSON.stringify(exported)) as MjaiEvent[], match.id);
  assertSame(matchToMjai(imported), exported, `${match.id}: 다시 내보낸 mjai가 다르다`);
  assertSame(imported.standings, match.standings, `${match.id}: 최종 순위가 다르다`);
  for (const [index, round] of match.rounds.entries()) {
    const name = `${match.id}:${index}`;
    const other = imported.rounds[index]!;
    const unobserved = new Set(other.unobserved);
    const decisions = [...decisionsOf(round)];
    const others = [...decisionsOf(other)];
    assertSame(others.length, decisions.length, `${name}: 결정 수가 다르다`);
    for (const [i, { state, player, action, eventIndex }] of decisions.entries()) {
      const twin = others[i]!;
      assertSame(PLAYERS.map((p) => core.viewFor(twin.state, p)), PLAYERS.map((p) => core.viewFor(state, p)), `${name}: ${i}번째 결정의 시야가 다르다`);
      if (!unobserved.has(eventIndex)) assertSame([twin.player, twin.action], [player, action], `${name}: ${i}번째 행동이 다르다`);
      add(counts, action.type);
      add(counts, "decisions");
    }
    assertSame(resultOf(other), resultOf(round), `${name}: 결과가 다르다`);
    const { outcome } = resultOf(round);
    add(counts, outcome.type === "abort" ? outcome.reason : outcome.type === "win" ? `${outcome.wins.length}win` : "exhaustive");
    add(counts, "unobserved", unobserved.size);
    add(counts, "rounds");
  }
  const originals = new Map([...samplesOf(match)].map((sample) => [sample.id, sample]));
  for (const sample of samplesOf(imported)) assertSame(sample, originals.get(sample.id), `${sample.id}: 표본이 다르다`);
}

/** 한 사람이 볼 수 없는 것을 모두 다른 값으로 바꾼 상태. 합법 행동도 바뀐 상태에서 다시 구한다 */
export function shuffleHidden(state: RoundState, viewer: PlayerIndex, random: Random): RoundState {
  const { setup, drawCount, kanCount, doraCount, players, phase } = state;
  const opponents = PLAYERS.filter((player) => player !== viewer);
  const liveNext = 52 + drawCount;
  const hiddenWall = setup.wall.flatMap((_, i) =>
    (i >= liveNext && i < 122) || (i >= 122 + kanCount && i < 126) || i >= 126 + doraCount ? [i] : []);
  const pool = shuffle(random, [
    ...hiddenWall.map((i) => setup.wall[i]!),
    ...opponents.flatMap((player) => [...players[player].concealed, ...(players[player].drawn ? [players[player].drawn.tile] : [])]),
  ]);
  const wall: TileFace[] = [...setup.wall];
  // 이미 뽑힌 자리는 누가 언제 뽑았는지를 담고 있어 함께 섞는다.
  shuffle(random, wall.slice(0, liveNext)).forEach((tile, i) => { wall[i] = tile; });
  for (const i of hiddenWall) wall[i] = pool.pop()!;
  const shuffled: RoundState = {
    ...state,
    setup: { ...setup, wall },
    players: perPlayer((player): PlayerState => {
      const current = players[player];
      if (player === viewer) return current;
      return {
        ...current,
        concealed: current.concealed.map(() => pool.pop()!),
        drawn: current.drawn && { ...current.drawn, tile: pool.pop()! },
        missedWin: { temporary: random() < 0.5, riichi: random() < 0.5 },
        decisionCount: Math.floor(random() * 50),
      };
    }),
    phase: phase.type === "response" ? { ...phase, responses: perPlayer((p) => (p === viewer ? null : { type: "pass" })) } : phase,
  };
  const legal = phase.type === "turn" ? turnActions(shuffled, viewer, phase.forbiddenKinds) : responseActions(shuffled, viewer);
  return { ...shuffled, decisions: [{ player: viewer, legal }] };
}

export function checkHiddenInfo(match: MatchRecord, counts: Counts): void {
  const random = createRandom(match.rounds.length);
  for (const [index, round] of match.rounds.entries()) {
    for (const { state, player } of decisionsOf(round)) {
      const shuffled = shuffleHidden(state, player, random);
      assertSame(
        inputOf(core.viewFor(shuffled, player)), inputOf(core.viewFor(state, player)), `${match.id}:${index}: 숨은 정보가 입력을 바꾼다`,
      );
      add(counts, "hiddenSwaps");
    }
  }
}

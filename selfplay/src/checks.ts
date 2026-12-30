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

/** mjaiに書き出して読み直しても、全決定の四視点、選んだ行動、結果、学習サンプルが同じか */
export function checkRoundTrip(match: MatchRecord, counts: Counts): void {
  const exported = matchToMjai(match);
  const imported = matchFromMjai(JSON.parse(JSON.stringify(exported)) as MjaiEvent[], match.id);
  assertSame(matchToMjai(imported), exported, `${match.id}: 再出力したmjaiが違う`);
  assertSame(imported.standings, match.standings, `${match.id}: 最終順位が違う`);
  for (const [index, round] of match.rounds.entries()) {
    const name = `${match.id}:${index}`;
    const other = imported.rounds[index]!;
    const unobserved = new Set(other.unobserved);
    const decisions = [...decisionsOf(round)];
    const others = [...decisionsOf(other)];
    assertSame(others.length, decisions.length, `${name}: 決定数が違う`);
    for (const [i, { state, player, action, eventIndex }] of decisions.entries()) {
      const twin = others[i]!;
      assertSame(PLAYERS.map((p) => core.viewFor(twin.state, p)), PLAYERS.map((p) => core.viewFor(state, p)), `${name}: ${i}番目の決定の視点が違う`);
      if (!unobserved.has(eventIndex)) assertSame([twin.player, twin.action], [player, action], `${name}: ${i}番目の行動が違う`);
      add(counts, action.type);
      add(counts, "decisions");
    }
    assertSame(resultOf(other), resultOf(round), `${name}: 結果が違う`);
    const { outcome } = resultOf(round);
    add(counts, outcome.type === "abort" ? outcome.reason : outcome.type === "win" ? `${outcome.wins.length}win` : "exhaustive");
    add(counts, "unobserved", unobserved.size);
    add(counts, "rounds");
  }
  const originals = new Map([...samplesOf(match)].map((sample) => [sample.id, sample]));
  for (const sample of samplesOf(imported)) assertSame(sample, originals.get(sample.id), `${sample.id}: サンプルが違う`);
}

/** 一人が見られないものをすべて別の値に変えた状態。合法行動も変えた状態から求め直す */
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
  // すでに引かれた位置は誰がいつ引いたかを持つので一緒に混ぜる。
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
        inputOf(core.viewFor(shuffled, player)), inputOf(core.viewFor(state, player)), `${match.id}:${index}: 隠し情報が入力を変える`,
      );
      add(counts, "hiddenSwaps");
    }
  }
}

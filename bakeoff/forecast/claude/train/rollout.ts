import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { Worker, isMainThread, workerData } from "node:worker_threads";
import { type RoundState, core } from "../../../claude/index.ts";
import { isSameAction } from "../../../claude/legal.ts";
import { createRandom, shuffle } from "../../../claude/testing/random.ts";
import type { Action, PlayerIndex } from "../../../contract/types.ts";
import { type Decision, decisionsOf } from "../../../../selfplay/src/decisions.ts";
import { type MatchRecord, filesIn, readJsonLines } from "../../../../selfplay/src/record.ts";
import { inputOf } from "../../../../selfplay/src/samples.ts";
import { handPoints } from "../afterState.ts";
import type { DangerModel } from "../features.ts";
import { type Network, unpack } from "../network.ts";
import { chooseLikeClone } from "./clone.ts";

type Phase = "turn" | "response";
type Job = { phase: Phase; files: string[]; out: string; index: number; states: number; repeats: number; seed: number };

const HELD_OUT_FOLD = 0;
const FOLDS = 5;
const CANDIDATE_LIMIT = 6;
const LIVE_WALL_START = 52;
const RINSHAN_START = 122;
const DORA_START = 126;
const URA_START = 131;

/** 実際の相手の手から出発し、まだ現れていない牌山だけ混ぜ直す */
function withShuffledWall(state: RoundState, random: () => number): RoundState {
  const isHidden = (index: number) =>
    (index >= LIVE_WALL_START + state.drawCount && index < RINSHAN_START) ||
    (index >= RINSHAN_START + state.kanCount && index < DORA_START) ||
    (index >= DORA_START + state.doraCount && index < URA_START) || index >= URA_START;
  const { wall } = state.setup;
  const hidden = shuffle(random, wall.filter((_, index) => isHidden(index)));
  let next = 0;
  return { ...state, setup: { ...state.setup, wall: wall.map((tile, index) => (isHidden(index) ? hidden[next++]! : tile)) } };
}

function playOut(start: RoundState, player: PlayerIndex, first: Action, danger: DangerModel, clone: Network) {
  let state = core.applyAction(start, player, first).state;
  for (let result = core.resultOf(state); ; result = core.resultOf(state)) {
    if (result) {
      const wins = result.outcome.type === "win" ? result.outcome.wins : [];
      const own = wins.find(({ winner }) => winner === player);
      return { win: own ? 1 : 0, dealIn: wins.some(({ from }) => from === player) ? 1 : 0, points: own ? handPoints(own.value) : 0 };
    }
    const { player: next } = core.pendingDecisions(state)[0]!;
    state = core.applyAction(state, next, chooseLikeClone(inputOf(core.viewFor(state, next)), danger, clone)).state;
  }
}

function runJob({ phase, files, out, index, states, repeats, seed: base }: Job): void {
  const packed = JSON.parse(readFileSync(join(out, `danger-${HELD_OUT_FOLD}.json`), "utf8"));
  const danger: DangerModel = { tenpai: unpack(packed.tenpai), tile: unpack(packed.tile) };
  const clone = unpack(JSON.parse(readFileSync(join(out, "clone.json"), "utf8")));
  const random = createRandom(base + index);
  const pool = files.flatMap((file) => readJsonLines<MatchRecord>(file))
    .filter(({ id }) => Number(id.slice(1)) % FOLDS === HELD_OUT_FOLD)
    .flatMap(({ id, rounds }) => rounds.map((round) => ({ seed: Number(id.slice(1)), round })));
  const rows: unknown[] = [];
  for (const { seed, round } of shuffle(random, pool).slice(0, states)) {
    // 最後まで進んだ局から決定が多く選ばれないよう、局ごとに一つだけ選ぶ。
    const choices: Decision[] = [...decisionsOf(round)].filter(({ state, player }) => {
      const legal = core.pendingDecisions(state).find((pending) => pending.player === player)!.legal;
      const isChoice = phase === "turn" ? legal.length > 4 : legal.some(({ type }) => type === "pon" || type === "chi");
      return state.phase.type === phase && isChoice && legal.every(({ type }) => type !== "tsumo" && type !== "ron" && type !== "kyuushu");
    });
    if (choices.length === 0) continue;
    const { state, player, action } = shuffle(random, choices)[0]!;
    const input = inputOf(core.viewFor(state, player));
    const others = shuffle(random, input.legalActions.filter((candidate) => !isSameAction(candidate, action)));
    const walls = Array.from({ length: repeats }, () => withShuffledWall(state, random));
    for (const [place, candidate] of [action, ...others].slice(0, CANDIDATE_LIMIT).entries()) {
      if (candidate.type === "tsumo" || candidate.type === "ron" || candidate.type === "kyuushu") continue;
      const results = walls.map((wall) => playOut(wall, player, candidate, danger, clone));
      rows.push({
        state: `${seed}:${rows.length - place}`, seed, isChosen: place === 0, input, action: candidate,
        wins: results.map(({ win }) => win), dealIns: results.map(({ dealIn }) => dealIn), points: results.map(({ points }) => points),
      });
    }
    writeFileSync(join(out, `rollout-${phase}-${index}.jsonl`), rows.map((row) => JSON.stringify(row)).join("\n"));
  }
}

if (isMainThread) {
  const [phase, records, out, states = "20", repeats = "40", workers = "5", seed = "1000"] = process.argv.slice(2);
  if ((phase !== "turn" && phase !== "response") || !records || !out) throw new Error("node rollout.ts turn|response <records> <out> [ワーカーごとの局面数] [候補ごとの反復] [workers] [seed]");
  const files = filesIn(records);
  for (let index = 0; index < Number(workers); index++) {
    const job: Job = {
      phase, files: files.filter((_, place) => place % Number(workers) === index), out, index, states: Number(states), repeats: Number(repeats), seed: Number(seed),
    };
    new Worker(new URL(import.meta.url), { workerData: job });
  }
} else {
  runJob(workerData as Job);
}

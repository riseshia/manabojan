import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { Worker, isMainThread, parentPort, workerData } from "node:worker_threads";
import { type RoundState, core } from "../../../claude/index.ts";
import { isSameAction } from "../../../claude/legal.ts";
import { furitenOf, handOf, winContextOf } from "../../../claude/state.ts";
import { faceOf, kindOf } from "../../../claude/tiles.ts";
import type { PlayerIndex } from "../../../contract/types.ts";
import { decisionsOf, resultOf } from "../../../../selfplay/src/decisions.ts";
import { type MatchRecord, filesIn, readJsonLines } from "../../../../selfplay/src/record.ts";
import { inputOf } from "../../../../selfplay/src/samples.ts";
import { handPoints } from "../afterState.ts";
import { boardOf } from "../board.ts";
import { threatFeatures, tileFeatures } from "../danger.ts";
import { createCaseReader } from "../features.ts";
import { type PackedNetwork, unpack } from "../network.ts";
import { candidatesOf } from "./clone.ts";

type Table = { names: string[]; rows: number[][] };
type Job = { mode: "danger" | "cases"; file: string; out: string; index: number };
type PackedDanger = { tenpai: PackedNetwork; tile: PackedNetwork };

const FOLDS = 5;
const DANGER_SAMPLING = 4;
const COMPARED_SAMPLING = 4;

const foldOf = (seed: number) => seed % FOLDS;

function save(out: string, name: string, index: number, { names, rows }: Table): void {
  writeFileSync(join(out, `${name}-${index}.bin`), Float32Array.from(rows.flat()));
  writeFileSync(join(out, `${name}.json`), JSON.stringify(names));
}

/** 相手の実際の手はラベル作りにのみ使う */
function ronKinds(state: RoundState, player: PlayerIndex): { isTenpai: boolean; canRon: (kind: number) => boolean } {
  const hand = handOf(state, player);
  const waits = core.waits(hand);
  const { discard, temporary, riichi } = furitenOf(state, player);
  const ctx = winContextOf(state, player, "ron");
  return {
    isTenpai: waits.length > 0,
    canRon: (kind) => waits.includes(kind) && !discard && !temporary && !riichi && core.evaluateWin(hand, faceOf(kind), ctx).ok,
  };
}

function extractDanger({ file, out, index }: Job): void {
  const threats: Table = { names: [], rows: [] };
  const tiles: Table = { names: [], rows: [] };
  let count = 0;
  for (const { id, rounds } of readJsonLines<MatchRecord>(file)) {
    const seed = Number(id.slice(1));
    for (const [roundIndex, round] of rounds.entries()) {
      for (const { player, state } of decisionsOf(round)) {
        if (state.phase.type !== "turn" || count++ % DANGER_SAMPLING !== 0) continue;
        const input = inputOf(core.viewFor(state, player));
        const board = boardOf(input);
        const held = new Set([...input.hand.concealed, ...(input.drawn ? [input.drawn.tile] : [])].map(kindOf));
        for (const opponent of board.opponents) {
          const { isTenpai, canRon } = ronKinds(state, opponent.player);
          const threat = threatFeatures(board, opponent);
          threats.names = ["seed", "round", "label", ...Object.keys(threat)];
          threats.rows.push([seed, roundIndex, isTenpai ? 1 : 0, ...Object.values(threat)]);
          for (const kind of held) {
            const label = canRon(kind);
            if (opponent.isSafe[kind]) {
              if (label) throw new Error(`安全なはずの牌でロンできる: ${id}:${roundIndex}`);
              continue;
            }
            const tile = tileFeatures(board, opponent, kind);
            tiles.names = ["seed", "round", "label", ...Object.keys(threat), ...Object.keys(tile)];
            tiles.rows.push([seed, roundIndex, label ? 1 : 0, ...Object.values(threat), ...Object.values(tile)]);
          }
        }
      }
    }
  }
  save(out, "threats", index, threats);
  save(out, "tiles", index, tiles);
}

function extractCases({ file, out, index }: Job): void {
  const models = Array.from({ length: FOLDS }, (_, fold) => {
    const packed = JSON.parse(readFileSync(join(out, `danger-${fold}.json`), "utf8")) as PackedDanger;
    return { tenpai: unpack(packed.tenpai), tile: unpack(packed.tile) };
  });
  const chosen: Table = { names: [], rows: [] };
  const compared: Table = { names: [], rows: [] };
  let decisionNumber = index * 100_000;
  for (const { id, rounds } of readJsonLines<MatchRecord>(file)) {
    const seed = Number(id.slice(1));
    for (const [roundIndex, round] of rounds.entries()) {
      const { outcome } = resultOf(round);
      const wins = outcome.type === "win" ? outcome.wins : [];
      const decisions = [...decisionsOf(round)];
      const lastOf = new Map(decisions.filter(({ action }) => action.type === "discard" || action.type === "kakan").map((d) => [d.player, d.eventIndex]));
      for (const { player, action, state, eventIndex } of decisions) {
        const input = inputOf(core.viewFor(state, player));
        if (input.legalActions.length < 2) continue;
        if (action.type === "tsumo" || action.type === "ron" || action.type === "kyuushu") continue;
        const own = wins.find(({ winner }) => winner === player);
        const isDealIn = wins.some(({ from }) => from === player);
        const model = models[foldOf(seed)]!;
        const { values } = createCaseReader(input, model)(action);
        const meta = {
          seed, round: roundIndex, player, decision: decisionNumber++, legal: input.legalActions.length,
          win: own ? 1 : 0, dealIn: isDealIn ? 1 : 0, winPoints: own ? handPoints(own.value) : 0,
          isImmediate: isDealIn && lastOf.get(player) === eventIndex ? 1 : 0,
        };
        chosen.names = [...Object.keys(meta), ...Object.keys(values)];
        chosen.rows.push([...Object.values(meta), ...Object.values(values)]);
        if (decisionNumber % COMPARED_SAMPLING !== 0) continue;
        for (const candidate of candidatesOf(input, model)) {
          compared.names = [...Object.keys(meta), "isChosen", ...Object.keys(candidate.features)];
          compared.rows.push([...Object.values(meta), isSameAction(candidate.action, action) ? 1 : 0, ...Object.values(candidate.features)]);
        }
      }
    }
  }
  save(out, "chosen", index, chosen);
  save(out, "compared", index, compared);
}

async function main(mode: Job["mode"], records: string, out: string, workerCount: number): Promise<void> {
  mkdirSync(out, { recursive: true });
  const queue = filesIn(records).map((file, index): Job => ({ mode, file, out, index }));
  await Promise.all(Array.from({ length: workerCount }, async () => {
    for (let job = queue.shift(); job; job = queue.shift()) {
      const worker = new Worker(new URL(import.meta.url), { workerData: job });
      await new Promise<void>((resolve, reject) => worker.on("error", reject).on("exit", () => resolve()));
      console.log(`${job.mode} ${job.index}`);
    }
  }));
}

if (isMainThread) {
  const [mode, records, out, workers = "5"] = process.argv.slice(2);
  if ((mode !== "danger" && mode !== "cases") || !records || !out) throw new Error("node extract.ts danger|cases <records> <out> [workers]");
  await main(mode, records, out, Number(workers));
} else {
  const job = workerData as Job;
  if (job.mode === "danger") extractDanger(job);
  else extractCases(job);
  parentPort!.close();
}

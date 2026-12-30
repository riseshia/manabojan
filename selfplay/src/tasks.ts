import { mkdirSync, statSync } from "node:fs";
import { basename, join } from "node:path";
import { type Counts, checkHiddenInfo, checkRoundTrip } from "./checks.ts";
import { checkDanger, dangerRowsOf } from "./danger.ts";
import { resultOf } from "./decisions.ts";
import { matchToMjai } from "./mjaiExport.ts";
import type { MjaiEvent } from "./mjaiFormat.ts";
import { matchFromMjai } from "./mjaiImport.ts";
import { playMatch } from "./playMatch.ts";
import { PLAYERS } from "./players.ts";
import { type MatchRecord, readJsonLines, writeJsonLines } from "./record.ts";
import { type Sample, samplesOf } from "./samples.ts";
import { type Table, tally } from "./tables.ts";

export type Task =
  | { kind: "generate"; seeds: number[]; player: string; out: string }
  | { kind: "check"; file: string }
  | { kind: "toMjai"; file: string; out: string }
  | { kind: "fromMjai"; files: string[]; out: string; name: string }
  | { kind: "samples"; file: string; out: string }
  | { kind: "danger"; file: string; out: string }
  | { kind: "tables"; file: string };
export type TaskResult = { counts: Counts; table?: Table; rejected?: string[] };

async function generate({ seeds, player: name, out }: Extract<Task, { kind: "generate" }>): Promise<TaskResult> {
  const player = PLAYERS[name];
  if (!player) throw new Error(`存在しないプレイヤー: ${name}。ある名前: ${Object.keys(PLAYERS).join(", ")}`);
  const cpuBefore = process.threadCpuUsage();
  const startedAt = performance.now();
  const matches: MatchRecord[] = [];
  for (const seed of seeds) matches.push(await playMatch(seed, [player, player, player, player], [name, name, name, name]));
  const elapsed = performance.now() - startedAt;
  const { user, system } = process.threadCpuUsage(cpuBefore);

  const file = `records-${String(seeds[0]).padStart(8, "0")}.jsonl.gz`;
  writeJsonLines(out, file, matches);
  const outcomes = matches.flatMap(({ rounds }) => rounds.map((round) => resultOf(round).outcome));
  const wins = outcomes.flatMap((outcome) => (outcome.type === "win" ? outcome.wins : []));
  return {
    counts: {
      matches: matches.length, rounds: outcomes.length,
      winRounds: outcomes.filter(({ type }) => type === "win").length,
      exhaustive: outcomes.filter(({ type }) => type === "exhaustive").length,
      abort: outcomes.filter(({ type }) => type === "abort").length,
      wins: wins.length, rons: wins.filter(({ from }) => from !== null).length,
      milliseconds: elapsed, cpuMilliseconds: (user + system) / 1000, bytes: statSync(join(out, file)).size,
      rawBytes: matches.reduce((sum, match) => sum + JSON.stringify(match).length, 0),
    },
  };
}

function check(file: string): TaskResult {
  const counts: Counts = {};
  for (const match of readJsonLines<MatchRecord>(file)) {
    checkRoundTrip(match, counts);
    checkHiddenInfo(match, counts);
  }
  return { counts };
}

function toMjai(file: string, out: string): TaskResult {
  mkdirSync(out, { recursive: true });
  const matches = readJsonLines<MatchRecord>(file);
  for (const match of matches) writeJsonLines(out, `${match.id}.jsonl.gz`, matchToMjai(match));
  return { counts: { matches: matches.length } };
}

function fromMjai({ files, out, name }: Extract<Task, { kind: "fromMjai" }>): TaskResult {
  const rejected: string[] = [];
  const matches = files.flatMap((file) => {
    const id = basename(file).replace(/\.(jsonl|mjson|json)(\.gz)?$/, "");
    try {
      return [matchFromMjai(readJsonLines<MjaiEvent>(file), id)];
    } catch (error) {
      rejected.push(`${basename(file)}: ${error instanceof Error ? error.message : String(error)}`);
      return [];
    }
  });
  if (matches.length > 0) writeJsonLines(out, name, matches);
  return { counts: { matches: matches.length, rejected: rejected.length }, rejected };
}

function extract(file: string, out: string): TaskResult {
  const samples = readJsonLines<MatchRecord>(file).flatMap((match) => [...samplesOf(match)]);
  const name = basename(file).replace("records-", "");
  writeJsonLines(join(out, "inputs"), name, samples.map(({ id, input }) => ({ id, input })));
  writeJsonLines(join(out, "labels"), name, samples.map(({ id, label }) => ({ id, label })));
  return {
    counts: {
      samples: samples.length,
      inputBytes: statSync(join(out, "inputs", name)).size, labelBytes: statSync(join(out, "labels", name)).size,
    },
  };
}

function danger(file: string, out: string): TaskResult {
  const matches = readJsonLines<MatchRecord>(file);
  const counts: Counts = {};
  for (const match of matches) for (const round of match.rounds) checkDanger(round, counts);
  const rows = matches.flatMap((match) => [...dangerRowsOf(match)]);
  const name = basename(file).replace("records-", "");
  writeJsonLines(out, name, rows);
  return { counts: { ...counts, rows: rows.length, bytes: statSync(join(out, name)).size } };
}

function tabulate(file: string): TaskResult {
  const labels = new Map(readJsonLines<Pick<Sample, "id" | "label">>(file.replace("/inputs/", "/labels/")).map(({ id, label }) => [id, label]));
  const samples = readJsonLines<Pick<Sample, "id" | "input">>(file).map(({ id, input }): Sample => ({ id, input, label: labels.get(id)! }));
  return { counts: { samples: samples.length }, table: tally(samples) };
}

export async function runTask(task: Task): Promise<TaskResult> {
  switch (task.kind) {
    case "generate": return generate(task);
    case "check": return check(task.file);
    case "toMjai": return toMjai(task.file, task.out);
    case "fromMjai": return fromMjai(task);
    case "samples": return extract(task.file, task.out);
    case "danger": return danger(task.file, task.out);
    case "tables": return tabulate(task.file);
  }
}

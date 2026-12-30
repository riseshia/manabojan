import { availableParallelism } from "node:os";
import { join } from "node:path";
import { parseArgs } from "node:util";
import type { Counts } from "./checks.ts";
import { runAll } from "./pool.ts";
import { filesIn } from "./record.ts";
import { mergeTables, toMarkdown } from "./tables.ts";
import type { Task, TaskResult } from "./tasks.ts";

/** 파일 하나에 담는 대국 수. 작업자 수와 무관하게 고정해 같은 시드면 같은 파일이 나온다 */
const MATCHES_PER_FILE = 50;

const { positionals: [command], values } = parseArgs({
  allowPositionals: true,
  options: {
    in: { type: "string" }, out: { type: "string" }, from: { type: "string", default: "1" },
    matches: { type: "string", default: "100" }, player: { type: "string", default: "simpleCpu" }, workers: { type: "string", default: "6" },
  },
});

function required(name: "in" | "out"): string {
  const value = values[name];
  if (!value) throw new Error(`--${name}이 필요하다`);
  return value;
}

function chunk<T>(items: T[]): T[][] {
  return Array.from({ length: Math.ceil(items.length / MATCHES_PER_FILE) }, (_, i) => items.slice(i * MATCHES_PER_FILE, (i + 1) * MATCHES_PER_FILE));
}

function tasksFor(name: string | undefined): Task[] {
  switch (name) {
    case "generate": {
      const seeds = Array.from({ length: Number(values.matches) }, (_, i) => Number(values.from) + i);
      return chunk(seeds).map((part) => ({ kind: "generate", seeds: part, player: values.player, out: required("out") }));
    }
    case "check":
      return filesIn(required("in")).map((file) => ({ kind: "check", file }));
    case "to-mjai":
      return filesIn(required("in")).map((file) => ({ kind: "toMjai", file, out: required("out") }));
    case "from-mjai":
      return chunk(filesIn(required("in"))).map((files, i) => (
        { kind: "fromMjai", files, out: required("out"), name: `records-${String(i + 1).padStart(8, "0")}.jsonl.gz` }
      ));
    case "samples":
      return filesIn(required("in")).map((file) => ({ kind: "samples", file, out: required("out") }));
    case "danger":
      return filesIn(required("in")).map((file) => ({ kind: "danger", file, out: required("out") }));
    case "tables":
      return filesIn(join(required("in"), "inputs")).map((file) => ({ kind: "tables", file }));
    default:
      throw new Error("명령: generate, check, to-mjai, from-mjai, samples, danger, tables");
  }
}

function sumCounts(results: TaskResult[]): Counts {
  const total: Counts = {};
  for (const { counts } of results) for (const [key, count] of Object.entries(counts)) total[key] = (total[key] ?? 0) + count;
  return total;
}

const startedAt = performance.now();
const workerCount = Math.min(Number(values.workers), Math.max(1, Math.floor(availableParallelism() / 2)));
const results = await runAll(tasksFor(command), workerCount);
if (command === "tables") console.log(toMarkdown(mergeTables(results.flatMap(({ table }) => (table ? [table] : [])))));
for (const reason of results.flatMap(({ rejected }) => rejected ?? [])) console.error(reason);
console.error(JSON.stringify({ workers: workerCount, seconds: (performance.now() - startedAt) / 1000, ...sumCounts(results) }, null, 2));

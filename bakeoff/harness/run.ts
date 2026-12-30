import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { availableParallelism } from "node:os";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { parseArgs } from "node:util";
import { Worker } from "node:worker_threads";
import type { CheckId, Failure, Shard } from "./check.ts";
import { CHECKS } from "./checks/index.ts";
import type { WorkerInput, WorkerOutput } from "./worker.ts";

const USAGE = `node harness/run.ts <claude|codex|구현 파일 경로>... [--quick] [--check 이름,...] [--seed N --count N]
  대상 하나: 계약 7장의 1~9. 대상 둘: 각각 1~9와, 둘을 비교하는 10.
  검사: ${Object.values(CHECKS).map(({ id, contractItems }) => `${id}(${contractItems})`).join(" ")}
  --seed/--count: 그 구간만 돌려 실패를 다시 본다. --check와 함께 쓴다.`;
const OUTPUT_DIRECTORY = resolve(import.meta.dirname, "output");
/** 조각 하나가 이보다 오래 걸리면 무한 반복으로 본다. */
const SHARD_TIMEOUT_MS = 300_000;

type Job = { input: WorkerInput; name: string };
type Summary = { checked: number; failureCount: number; failures: Failure[]; coverage: Record<string, number>; milliseconds: number };

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: { quick: { type: "boolean", default: false }, check: { type: "string" }, seed: { type: "string" }, count: { type: "string" } },
});
const requested = values.check?.split(",") ?? Object.keys(CHECKS);
const isValid = positionals.length >= 1 && positionals.length <= 2 && requested.every((id) => id in CHECKS)
  && ((values.seed === undefined && values.count === undefined) || values.check !== undefined);
if (!isValid) {
  console.error(USAGE);
  process.exit(2);
}

function targetPath(target: string): string {
  return target.endsWith(".ts") ? resolve(target) : resolve(import.meta.dirname, "..", target, "index.ts");
}
for (const target of positionals) {
  if (existsSync(targetPath(target))) continue;
  console.error(`구현이 없음: ${targetPath(target)}`);
  process.exit(2);
}
const targetUrls = Object.fromEntries(positionals.map((target) => [target, pathToFileURL(targetPath(target)).href]));

const mode = values.quick ? "quick" : "full";
const isPartial = values.seed !== undefined || values.count !== undefined;

function shardsOf(checkId: CheckId): Shard[] {
  const { total, shardSize } = CHECKS[checkId];
  const start = Number(values.seed ?? 0);
  const end = start + (values.count !== undefined ? Number(values.count) : isPartial ? 1 : total[mode]);
  const shards: Shard[] = [];
  for (let seed = start; seed < end; seed += shardSize[mode]) shards.push({ seed, count: Math.min(shardSize[mode], end - seed) });
  return shards;
}

const jobs: Job[] = (requested as CheckId[]).flatMap((checkId) => {
  const targetGroups = checkId === "pairwise" ? (positionals.length === 2 ? [positionals] : []) : positionals.map((target) => [target]);
  return targetGroups.flatMap((targets) =>
    shardsOf(checkId).map((shard) => ({ input: { checkId, targets, shard }, name: `${targets.join(" ↔ ")} / ${checkId}` })));
});
if (jobs.length === 0) {
  console.error("돌릴 검사가 없음. pairwise는 대상이 둘이어야 함");
  process.exit(2);
}

const summaries = new Map<string, Summary>();
for (const { name } of jobs) summaries.set(name, { checked: 0, failureCount: 0, failures: [], coverage: {}, milliseconds: 0 });

function record({ name, input }: Job, output: WorkerOutput): void {
  const summary = summaries.get(name)!;
  if (!output.ok) {
    summary.failureCount++;
    summary.failures.push({ kind: "조각 실행 실패", message: output.message, reproduction: input.shard });
    return;
  }
  const { report, milliseconds } = output;
  summary.checked += report.checked;
  summary.milliseconds += milliseconds;
  summary.failures.push(...report.failures);
  for (const [key, amount] of Object.entries(report.coverage)) {
    if (key === "실패") summary.failureCount += amount;
    else summary.coverage[key] = (summary.coverage[key] ?? 0) + amount;
  }
}

function runShard(worker: Worker, input: WorkerInput): Promise<WorkerOutput> {
  return new Promise((settle) => {
    const finish = (output: WorkerOutput) => {
      clearTimeout(timer);
      worker.off("message", finish).off("error", onError).off("exit", onExit);
      settle(output);
    };
    const timer = setTimeout(() => finish({ ok: false, message: `${SHARD_TIMEOUT_MS / 1000}초 안에 끝나지 않음` }), SHARD_TIMEOUT_MS);
    const onError = (error: unknown) => finish({ ok: false, message: String(error) });
    const onExit = (code: number) => finish({ ok: false, message: `작업자가 종료됨 (${code})` });
    worker.on("message", finish).on("error", onError).on("exit", onExit);
    worker.postMessage(input);
  });
}

async function drain(queue: Job[]): Promise<void> {
  const start = () => new Worker(new URL("./worker.ts", import.meta.url), { workerData: targetUrls });
  let worker = start();
  for (let job = queue.shift(); job; job = queue.shift()) {
    const output = await runShard(worker, job.input);
    record(job, output);
    if (!output.ok) {
      await worker.terminate();
      worker = start();
    }
  }
  await worker.terminate();
}

const startedAt = performance.now();
const queue = [...jobs];
await Promise.all(Array.from({ length: Math.min(availableParallelism(), jobs.length) }, () => drain(queue)));

const outputDirectory = resolve(OUTPUT_DIRECTORY, positionals.map((target) => target.replace(/\W+/g, "_")).join("-"));
let hasFailed = false;
for (const [name, summary] of summaries) {
  const checkId = name.split(" / ")[1] as CheckId;
  const { title, contractItems, minimumCoverage } = CHECKS[checkId];
  const missing = isPartial ? [] : Object.entries(minimumCoverage)
    .filter(([key, minimum]) => (summary.coverage[key] ?? 0) < minimum[mode])
    .map(([key, minimum]) => `${key} ${summary.coverage[key] ?? 0} < ${minimum[mode]}`);
  const status = summary.failureCount > 0 ? "불합격" : missing.length > 0 ? "표본 부족" : "합격";
  if (status !== "합격") hasFailed = true;
  console.log(`[${status}] ${name} — ${contractItems}. ${title}: ${summary.checked}건, 실패 ${summary.failureCount}, 계산 ${(summary.milliseconds / 1000).toFixed(1)}초`);
  if (missing.length > 0) console.log(`    표본 부족: ${missing.join(", ")}`);
  const firstOfKind = summary.failures.filter(({ kind }, index) => summary.failures.findIndex((other) => other.kind === kind) === index);
  for (const { kind, message } of firstOfKind) console.log(`    ${kind}\n      ${message.split("\n").slice(0, 3).join("\n      ")}`);
  mkdirSync(outputDirectory, { recursive: true });
  writeFileSync(resolve(outputDirectory, `${name.replace(/\W+/g, "_")}.json`), JSON.stringify(summary, null, 2));
}
console.log(`${((performance.now() - startedAt) / 1000).toFixed(1)}초. 대조 횟수와 실패의 시드·행동 목록: ${outputDirectory}`);
process.exitCode = hasFailed ? 1 : 0;

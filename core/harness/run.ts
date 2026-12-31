import { mkdirSync, writeFileSync } from "node:fs";
import { availableParallelism } from "node:os";
import { resolve } from "node:path";
import { parseArgs } from "node:util";
import { Worker } from "node:worker_threads";
import type { CheckId, Failure, Shard } from "./check.ts";
import { CHECKS } from "./checks/index.ts";
import type { WorkerInput, WorkerOutput } from "./worker.ts";

const USAGE = `node harness/run.ts [--quick] [--check 名前,...] [--seed N --count N]
    検査(括弧内はdocs/core-contract.mdの7章の番号): ${Object.values(CHECKS).map(({ id, contractItems }) => `${id}(${contractItems})`).join(" ")}
    --seed/--count: その区間だけ実行して失敗を再確認する。--checkと併用する。`;
const OUTPUT_DIRECTORY = resolve(import.meta.dirname, "output");
/** シャード一つがこれより長くかかれば無限ループとみなす。 */
const SHARD_TIMEOUT_MS = 300_000;

type Summary = { checked: number; failureCount: number; failures: Failure[]; coverage: Record<string, number>; milliseconds: number };

const { values } = parseArgs({
  options: { quick: { type: "boolean", default: false }, check: { type: "string" }, seed: { type: "string" }, count: { type: "string" } },
});
const requested = values.check?.split(",") ?? Object.keys(CHECKS);
const isValid = requested.every((id) => id in CHECKS)
  && ((values.seed === undefined && values.count === undefined) || values.check !== undefined);
if (!isValid) {
  console.error(USAGE);
  process.exit(2);
}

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

const jobs: WorkerInput[] = (requested as CheckId[]).flatMap((checkId) => shardsOf(checkId).map((shard) => ({ checkId, shard })));

const summaries = new Map<CheckId, Summary>();
for (const { checkId } of jobs) summaries.set(checkId, { checked: 0, failureCount: 0, failures: [], coverage: {}, milliseconds: 0 });

function record({ checkId, shard }: WorkerInput, output: WorkerOutput): void {
  const summary = summaries.get(checkId)!;
  if (!output.ok) {
    summary.failureCount++;
    summary.failures.push({ kind: "シャード実行失敗", message: output.message, reproduction: shard });
    return;
  }
  const { report, milliseconds } = output;
  summary.checked += report.checked;
  summary.milliseconds += milliseconds;
  summary.failures.push(...report.failures);
  for (const [key, amount] of Object.entries(report.coverage)) {
    if (key === "失敗") summary.failureCount += amount;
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
    const timer = setTimeout(() => finish({ ok: false, message: `${SHARD_TIMEOUT_MS / 1000}秒以内に終わらない` }), SHARD_TIMEOUT_MS);
    const onError = (error: unknown) => finish({ ok: false, message: String(error) });
    const onExit = (code: number) => finish({ ok: false, message: `ワーカーが終了した (${code})` });
    worker.on("message", finish).on("error", onError).on("exit", onExit);
    worker.postMessage(input);
  });
}

async function drain(queue: WorkerInput[]): Promise<void> {
  const start = () => new Worker(new URL("./worker.ts", import.meta.url));
  let worker = start();
  for (let job = queue.shift(); job; job = queue.shift()) {
    const output = await runShard(worker, job);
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

mkdirSync(OUTPUT_DIRECTORY, { recursive: true });
let hasFailed = false;
for (const [checkId, summary] of summaries) {
  const { title, contractItems, minimumCoverage } = CHECKS[checkId];
  const missing = isPartial ? [] : Object.entries(minimumCoverage)
    .filter(([key, minimum]) => (summary.coverage[key] ?? 0) < minimum[mode])
    .map(([key, minimum]) => `${key} ${summary.coverage[key] ?? 0} < ${minimum[mode]}`);
  const status = summary.failureCount > 0 ? "不合格" : missing.length > 0 ? "サンプル不足" : "合格";
  if (status !== "合格") hasFailed = true;
  console.log(`[${status}] ${checkId} — ${contractItems}. ${title}: ${summary.checked}件、失敗 ${summary.failureCount}、計算 ${(summary.milliseconds / 1000).toFixed(1)}秒`);
  if (missing.length > 0) console.log(`    サンプル不足: ${missing.join(", ")}`);
  const firstOfKind = summary.failures.filter(({ kind }, index) => summary.failures.findIndex((other) => other.kind === kind) === index);
  for (const { kind, message } of firstOfKind) console.log(`    ${kind}\n      ${message.split("\n").slice(0, 3).join("\n      ")}`);
  writeFileSync(resolve(OUTPUT_DIRECTORY, `${checkId}.json`), JSON.stringify(summary, null, 2));
}
console.log(`${((performance.now() - startedAt) / 1000).toFixed(1)}秒。照合回数と失敗のシード・行動一覧: ${OUTPUT_DIRECTORY}`);
process.exitCode = hasFailed ? 1 : 0;

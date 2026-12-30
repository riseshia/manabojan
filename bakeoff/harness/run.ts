import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { availableParallelism } from "node:os";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { parseArgs } from "node:util";
import { Worker } from "node:worker_threads";
import type { CheckId, Failure, Shard } from "./check.ts";
import { CHECKS } from "./checks/index.ts";
import type { WorkerInput, WorkerOutput } from "./worker.ts";

const USAGE = `node harness/run.ts <claude|codex|実装ファイルのパス>... [--quick] [--check 名前,...] [--seed N --count N]
    対象一つ: 契約7章の1〜9。対象二つ: それぞれ1〜9と、二つを比較する10。
    検査: ${Object.values(CHECKS).map(({ id, contractItems }) => `${id}(${contractItems})`).join(" ")}
    --seed/--count: その区間だけ実行して失敗を再確認する。--checkと併用する。`;
const OUTPUT_DIRECTORY = resolve(import.meta.dirname, "output");
/** シャード一つがこれより長くかかれば無限ループとみなす。 */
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
  console.error(`実装がない: ${targetPath(target)}`);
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
  console.error("実行する検査がない。pairwiseは対象が二つ必要");
  process.exit(2);
}

const summaries = new Map<string, Summary>();
for (const { name } of jobs) summaries.set(name, { checked: 0, failureCount: 0, failures: [], coverage: {}, milliseconds: 0 });

function record({ name, input }: Job, output: WorkerOutput): void {
  const summary = summaries.get(name)!;
  if (!output.ok) {
    summary.failureCount++;
    summary.failures.push({ kind: "シャード実行失敗", message: output.message, reproduction: input.shard });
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
  const status = summary.failureCount > 0 ? "不合格" : missing.length > 0 ? "サンプル不足" : "合格";
  if (status !== "合格") hasFailed = true;
  console.log(`[${status}] ${name} — ${contractItems}. ${title}: ${summary.checked}件、失敗 ${summary.failureCount}、計算 ${(summary.milliseconds / 1000).toFixed(1)}秒`);
  if (missing.length > 0) console.log(`    サンプル不足: ${missing.join(", ")}`);
  const firstOfKind = summary.failures.filter(({ kind }, index) => summary.failures.findIndex((other) => other.kind === kind) === index);
  for (const { kind, message } of firstOfKind) console.log(`    ${kind}\n      ${message.split("\n").slice(0, 3).join("\n      ")}`);
  mkdirSync(outputDirectory, { recursive: true });
  writeFileSync(resolve(outputDirectory, `${name.replace(/\W+/g, "_")}.json`), JSON.stringify(summary, null, 2));
}
console.log(`${((performance.now() - startedAt) / 1000).toFixed(1)}秒。照合回数と失敗のシード・行動一覧: ${outputDirectory}`);
process.exitCode = hasFailed ? 1 : 0;

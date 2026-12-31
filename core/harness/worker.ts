import { parentPort } from "node:worker_threads";
import { core } from "../index.ts";
import type { CheckId, Report, Shard } from "./check.ts";
import { errorMessage } from "./check.ts";
import { CHECKS } from "./checks/index.ts";
import type { AnyCore } from "./round.ts";

export type WorkerInput = { checkId: CheckId; shard: Shard };
export type WorkerOutput = { ok: true; report: Report; milliseconds: number } | { ok: false; message: string };

parentPort!.on("message", ({ checkId, shard }: WorkerInput) => {
  let output: WorkerOutput;
  try {
    const start = performance.now();
    output = { ok: true, report: CHECKS[checkId].run(core as AnyCore, shard), milliseconds: performance.now() - start };
  } catch (error) {
    output = { ok: false, message: errorMessage(error) };
  }
  parentPort!.postMessage(output);
});

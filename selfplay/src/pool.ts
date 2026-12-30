import { once } from "node:events";
import { Worker } from "node:worker_threads";
import type { Task, TaskResult } from "./tasks.ts";

export async function runAll(tasks: Task[], workerCount: number): Promise<TaskResult[]> {
  const queue = [...tasks];
  const results: TaskResult[] = [];
  const workers = Array.from({ length: Math.min(workerCount, tasks.length) }, () => new Worker(new URL("./worker.ts", import.meta.url)));
  try {
    await Promise.all(workers.map(async (worker) => {
      for (let task = queue.shift(); task; task = queue.shift()) {
        worker.postMessage(task);
        const [result] = (await once(worker, "message")) as [TaskResult];
        results.push(result);
      }
    }));
  } finally {
    await Promise.all(workers.map((worker) => worker.terminate()));
  }
  return results;
}

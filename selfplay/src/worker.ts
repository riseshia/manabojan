import { parentPort } from "node:worker_threads";
import { type Task, runTask } from "./tasks.ts";

parentPort!.on("message", async (task: Task) => parentPort!.postMessage(await runTask(task)));

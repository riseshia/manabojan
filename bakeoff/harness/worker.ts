import { registerHooks } from "node:module";
import { parentPort, workerData } from "node:worker_threads";
import type { CheckId, Report, Shard } from "./check.ts";
import { errorMessage } from "./check.ts";
import { CHECKS } from "./checks/index.ts";
import type { AnyCore } from "./round.ts";

export type WorkerInput = { checkId: CheckId; targets: string[]; shard: Shard };
export type WorkerOutput = { ok: true; report: Report; milliseconds: number } | { ok: false; message: string };

// tsconfig의 bundler 해석은 확장자 없는 import를 허용하지만 node는 허용하지 않는다.
registerHooks({
  resolve(specifier, context, nextResolve) {
    const isExtensionless = specifier.startsWith(".") && !/\.[cm]?[jt]s$/.test(specifier) && !context.parentURL?.includes("/node_modules/");
    return nextResolve(isExtensionless ? `${specifier}.ts` : specifier, context);
  },
});

const targetUrls = workerData as Record<string, string>;
const cores = new Map<string, AnyCore>();

async function loadCore(target: string): Promise<AnyCore> {
  const loaded = cores.get(target);
  if (loaded) return loaded;
  const module = (await import(targetUrls[target]!)) as { core?: AnyCore };
  if (!module.core) throw new Error(`${target}이 core를 내보내지 않음`);
  cores.set(target, module.core);
  return module.core;
}

parentPort!.on("message", async ({ checkId, targets, shard }: WorkerInput) => {
  let output: WorkerOutput;
  try {
    const loaded = await Promise.all(targets.map(loadCore));
    const start = performance.now();
    output = { ok: true, report: CHECKS[checkId].run(loaded, shard), milliseconds: performance.now() - start };
  } catch (error) {
    output = { ok: false, message: errorMessage(error) };
  }
  parentPort!.postMessage(output);
});

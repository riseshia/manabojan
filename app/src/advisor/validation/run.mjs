// 使い方: 先に正解を測り、そのファイルでエンジンを採点する
//   node src/advisor/validation/run.mjs truth --from 1 --count 80 --samples 400 --out <ファイル>
//   node src/advisor/validation/run.mjs attack --from 1 --count 80 --truth <ファイル>
// 対局: node src/advisor/validation/run.mjs match --from 1 --count 400 --players engine,simple,cpu --out <ファイル>
// 保存した結果を合わせる: node src/advisor/validation/run.mjs match --merge <ファイル>,<ファイル>
import { spawn } from "node:child_process";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { createServer } from "vite";

const root = fileURLToPath(new URL("../../..", import.meta.url));
const [mode, ...rest] = process.argv.slice(2);
const options = Object.fromEntries(rest.flatMap((word, i) => (word.startsWith("--") ? [[word.slice(2), rest[i + 1]]] : [])));

async function load(path) {
  const cacheDir = mkdtempSync(join(tmpdir(), "advisor-validation-"));
  const server = await createServer({
    root, cacheDir, logLevel: "error", appType: "custom", server: { middlewareMode: true, hmr: false, ws: false, watch: null },
  });
  return { module: await server.ssrLoadModule(path), close: () => server.close() };
}

if (options.part !== undefined) {
  const { module, close } = await load("/src/advisor/validation/worker.ts");
  const seeds = Array.from({ length: Number(options.count) }, (_, i) => Number(options.from) + i)
    .filter((_, i) => i % Number(options.jobs) === Number(options.part));
  module.run(mode, seeds, options);
  await close();
} else {
  const jobs = Number(options.jobs ?? 8);
  const defaults = { from: "1", count: "80", ...options, jobs: String(jobs) };
  const flags = Object.entries(defaults).flatMap(([key, value]) => [`--${key}`, value]);
  const saved = options.merge?.split(",").flatMap((file) => JSON.parse(readFileSync(file, "utf8")));
  const outputs = saved ? [] : await Promise.all(Array.from({ length: jobs }, (_, part) => new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [fileURLToPath(import.meta.url), mode, ...flags, "--part", String(part)], { cwd: root });
    let output = "";
    child.stdout.on("data", (chunk) => (output += chunk));
    child.stderr.on("data", (chunk) => process.stderr.write(chunk));
    child.on("close", (code) => (code === 0 ? resolve(output) : reject(new Error(`조각 ${part} 실패`))));
  })));
  const records = saved ?? outputs.join("").split("\n").filter((line) => line.startsWith("@")).map((line) => JSON.parse(line.slice(1)));
  if (options.out) writeFileSync(options.out, JSON.stringify(records));
  const { module, close } = await load("/src/advisor/validation/report.ts");
  module.report(mode, records, options);
  await close();
}

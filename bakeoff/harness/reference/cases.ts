import { RULE_CASES } from "./bakeoff/harness/ruleCases/index.ts";
const { core } = await import(process.argv[2] ?? "./index.ts");
for (const c of RULE_CASES) { try { c.run(core as any); console.log("ok ", c.title); } catch (e: any) { console.log("NG ", c.title, "\n     ", (e.stack ?? "").split("\n").filter((l: string) => !l.includes("node:")).slice(0, /期待/.test(e.message) ? 1 : 6).join("\n").slice(0, 900)); } }

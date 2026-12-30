import { registerHooks } from "node:module";
registerHooks({ resolve: (s, c, n) => n(s.startsWith(".") && !/\.[cm]?[jt]s$/.test(s) && !c.parentURL?.includes("node_modules") ? s + ".ts" : s, c) });
const base = "../../"; const { core: L } = await import(base + "claude/index.ts"), { core: C } = await import(base + "codex/index.ts");
const { randomWinCase } = await import(base + "harness/hands.ts"), { createRandom } = await import(base + "harness/random.ts"); const { evaluateAll } = await import("./calc.ts");
const f = (v: any) => JSON.stringify([v.fuItems.map((i: any) => `${i.id}:${i.fu}:${i.kind}`).sort(), v.yaku.map((y: any) => y.id + y.han).sort()]); const n: any = { total: 0, tied: 0, claude: 0, codex: 0 };
for (let i = 200000; i < 300000; i++) { const w = randomWinCase(createRandom(i)); const all = evaluateAll(w.hand, w.tile, w.context); if (!all) continue; n.total++; const ok = new Set(all.map(f)); if (ok.size > 1) n.tied++; for (const [k, c] of [["claude", L], ["codex", C]] as any) { const v = c.evaluateWin(w.hand, w.tile, w.context); if (!v.yakuman && !ok.has(f(v))) { n[k]++; if (n[k] < 3) console.log(k, i, f(v), [...ok]); } } }
console.log(n);

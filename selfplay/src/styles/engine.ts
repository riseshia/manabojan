import type { Action, PlayerIndex, PlayerView } from "../../../bakeoff/contract/types.ts";
import { existsSync } from "node:fs";
import { registerHooks } from "node:module";
import { join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

/** 推薦エンジンのあるリポジトリのフォルダ。固定した版を使うには`git archive`で切り出したフォルダを渡す */
export const ENGINE_DIR = resolve(process.env.ENGINE_DIR ?? fileURLToPath(new URL("../../..", import.meta.url)));
const ALIASES: Record<string, string> = {
  "@core": new URL("./fastCore.ts", import.meta.url).href,
  "@contract": pathToFileURL(join(ENGINE_DIR, "bakeoff/contract/types.ts")).href,
};

// エンジンはバンドラに合わせ拡張子なしで読み込む。Nodeがそのまま読めるようここでだけ補う。
registerHooks({
  resolve(specifier, context, next) {
    const alias = ALIASES[specifier];
    if (alias) return { url: alias, shortCircuit: true };
    if (context.parentURL?.startsWith("file:") && /^\.\.?\//.test(specifier) && !/\.\w+$/.test(specifier)) {
      const base = fileURLToPath(new URL(specifier, context.parentURL));
      const found = [`${base}.ts`, join(base, "index.ts")].find(existsSync);
      if (found) return { url: pathToFileURL(found).href, shortCircuit: true };
    }
    return next(specifier, context);
  },
});

const load = <T>(name: string) => import(pathToFileURL(join(ENGINE_DIR, "app/src/advisor", name)).href) as Promise<T>;

// エンジンの型は`@core`エイリアスがないと読めないので、ここで使う分だけ書く。名前が変われば実行時にすぐ止まる。
type EngineModules = {
  candidates: { createDrafts: (sight: Sight, graph: unknown) => Draft[] };
  constants: { BASE_WOBBLE: unknown; MIN_WALL_FOR_RIICHI: number };
  evaluate: { createEvaluator: (sight: Sight) => Evaluator };
  handGraph: { createHandGraph: (sight: Sight, canRiichi: boolean) => unknown };
  ranking: { evaluateAll: (evaluator: Evaluator, drafts: Draft[], scenario: unknown) => Evaluation[] };
  sight: { sightOf: (view: PlayerView) => Sight };
  types: { NORMAL_STYLE: unknown };
};
type Sight = { view: PlayerView; threats: PlayerIndex[] };
type Draft = { candidate: { id: string; steps: Action[]; shanten: number }; input: { id: string } };
type Evaluator = { evaluate: (input: Draft["input"], scenario: unknown, isDetailed?: boolean) => Evaluation };
type Evaluation = { id: string; total: number; plan: string; dealInNow: number; forecast: Forecast | null };
export type Forecast = { win: number; dealIn: number; dealInNow: number; points: number | null; han: number | null; top: number };
/** 良い順。gapは1位との差(順位価値) */
export type Option = { steps: Action[]; shanten: number; plan: string; gap: number; forecast: () => Forecast };

const { createDrafts } = await load<EngineModules["candidates"]>("candidates.ts");
const { BASE_WOBBLE, MIN_WALL_FOR_RIICHI } = await load<EngineModules["constants"]>("constants.ts");
const { createEvaluator } = await load<EngineModules["evaluate"]>("evaluate.ts");
const { createHandGraph } = await load<EngineModules["handGraph"]>("handGraph.ts");
const { evaluateAll } = await load<EngineModules["ranking"]>("ranking.ts");
const { sightOf } = await load<EngineModules["sight"]>("sight.ts");
const { NORMAL_STYLE } = await load<EngineModules["types"]>("types.ts");

/** adviseと同じ順位。理由と条件の計算を省き、予測は問われたときのみ求める */
export function optionsOf(view: PlayerView): Option[] {
  const sight = sightOf(view);
  const drafts = createDrafts(sight, createHandGraph(sight, view.scores[view.me] >= 1000 && view.wallCount >= MIN_WALL_FOR_RIICHI));
  const evaluator = createEvaluator(sight);
  const scenario = { style: NORMAL_STYLE, standing: view, wobble: BASE_WOBBLE, extraWaits: 0 };
  const evaluations = evaluateAll(evaluator, drafts, scenario);
  return evaluations.map(({ id, total, plan }) => {
    const { candidate, input } = drafts.find((draft) => draft.input.id === id)!;
    return {
      steps: candidate.steps, shanten: candidate.shanten, plan, gap: evaluations[0]!.total - total,
      forecast: () => evaluator.evaluate(input, scenario, true).forecast!,
    };
  });
}

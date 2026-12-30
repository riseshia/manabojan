import type { Action, PlayerIndex, PlayerView } from "../../../bakeoff/contract/types.ts";
import { existsSync } from "node:fs";
import { registerHooks } from "node:module";
import { join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

/** 추천 엔진이 든 저장소 폴더. 고정한 판을 쓰려면 `git archive`로 떼어 둔 폴더를 준다 */
export const ENGINE_DIR = resolve(process.env.ENGINE_DIR ?? fileURLToPath(new URL("../../..", import.meta.url)));
const ALIASES: Record<string, string> = {
  "@core": new URL("./fastCore.ts", import.meta.url).href,
  "@contract": pathToFileURL(join(ENGINE_DIR, "bakeoff/contract/types.ts")).href,
};

// 엔진은 번들러에 맞춰 확장자 없이 불러온다. Node가 바로 읽을 수 있게 여기서만 채운다.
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

// 엔진의 타입은 `@core` 별칭이 있어야 읽히므로, 여기서 쓰는 만큼만 적는다. 이름이 바뀌면 실행할 때 바로 멈춘다.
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
/** 좋은 순. gap은 1위와의 차이(순위 가치) */
export type Option = { steps: Action[]; shanten: number; plan: string; gap: number; forecast: () => Forecast };

const { createDrafts } = await load<EngineModules["candidates"]>("candidates.ts");
const { BASE_WOBBLE, MIN_WALL_FOR_RIICHI } = await load<EngineModules["constants"]>("constants.ts");
const { createEvaluator } = await load<EngineModules["evaluate"]>("evaluate.ts");
const { createHandGraph } = await load<EngineModules["handGraph"]>("handGraph.ts");
const { evaluateAll } = await load<EngineModules["ranking"]>("ranking.ts");
const { sightOf } = await load<EngineModules["sight"]>("sight.ts");
const { NORMAL_STYLE } = await load<EngineModules["types"]>("types.ts");

/** advise와 같은 순위. 이유와 조건 계산을 빼고, 예측은 물어볼 때만 구한다 */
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

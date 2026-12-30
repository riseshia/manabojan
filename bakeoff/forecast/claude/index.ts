import type { Action } from "../../contract/types.ts";
import type { SampleInput } from "../../../selfplay/src/samples.ts";
import { type Prediction, createPredictor, unpackModel } from "./model.ts";
import { WEIGHTS } from "./weights.ts";

export type { Prediction };

const MODEL = unpackModel(WEIGHTS);

export async function predict(cases: { input: SampleInput; action: Action }[]): Promise<Prediction[]> {
  const predictors = new Map<SampleInput, ReturnType<typeof createPredictor>>();
  return cases.map(({ input, action }) => {
    let predictor = predictors.get(input);
    if (!predictor) {
      predictor = createPredictor(MODEL, input);
      predictors.set(input, predictor);
    }
    return predictor(action);
  });
}

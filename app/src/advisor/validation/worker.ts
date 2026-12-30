import { readFileSync } from "node:fs";
import { type Truth, gradePosition, measureTruth } from "./attack";
import { measureDanger } from "./danger";
import { measureConsistency } from "./consistency";
import { measureForecast, measurePlace } from "./forecast";
import { measureHazard } from "./hazard";
import { measureRound } from "./match";
import { measureShape } from "./shape";

/** run.mjs가 조각마다 프로세스 하나로 띄운다. 결과는 한 줄에 하나씩 JSON으로 낸다 */
export function run(mode: string, seeds: number[], options: Record<string, string>): void {
  const truths = mode === "attack" ? (JSON.parse(readFileSync(options.truth!, "utf8")) as Truth[]) : [];
  const measure = (seed: number): unknown => {
    if (mode === "truth") return measureTruth(seed, Number(options.samples ?? 400));
    if (mode === "match") return measureRound(seed, (options.players ?? "engine,simple,cpu").split(","));
    if (mode === "shape") return measureShape(seed);
    if (mode === "consistency") return measureConsistency(seed);
    if (mode === "forecast") return measureForecast(seed);
    if (mode === "place") return measurePlace(seed);
    if (mode === "danger") return measureDanger(seed);
    if (mode === "hazard") return measureHazard(seed);
    const truth = truths.find((each) => each.seed === seed);
    return truth ? gradePosition(truth) : null;
  };
  for (const seed of seeds) {
    const record = measure(seed);
    if (record) process.stdout.write(`@${JSON.stringify(record)}\n`);
  }
}

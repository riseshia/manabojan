import { readFileSync } from "node:fs";
import { basename, join } from "node:path";
import { filesIn, readJsonLines } from "../../../../selfplay/src/record.ts";
import type { Sample } from "../../../../selfplay/src/samples.ts";
import { type PackedModel, createPredictor, unpackModel } from "../model.ts";

const FOLDS = 5;

/** 束ごとにその束を除いて学習したモデルでsamplesを予測し、学習コードの予測と比べ、採点方式どおりに損失を測る */
const [samples, out, fileLimit = "20"] = process.argv.slice(2);
if (!samples || !out) throw new Error("node check.ts <samples> <out> [ファイル数]");
const models = Array.from({ length: FOLDS }, (_, fold) =>
  unpackModel(JSON.parse(readFileSync(join(out, `model-${fold}.json`), "utf8")) as PackedModel));
const bytes = readFileSync(join(out, "validation.bin"));
const trained = new Float32Array(bytes.buffer, bytes.byteOffset, bytes.length / 4);

const worst = { win: 0, dealIn: 0, points: 0 };
const losses = { win: 0, dealIn: 0, count: 0 };
const winErrors: number[] = [];
const logLoss = (happened: boolean, chance: number) => -Math.log(Math.max(1e-6, Math.min(1 - 1e-6, happened ? chance : 1 - chance)));
let row = 0;
for (const file of filesIn(join(samples, "inputs")).slice(0, Number(fileLimit))) {
  const labels = new Map(readJsonLines<Pick<Sample, "id" | "label">>(join(samples, "labels", basename(file))).map(({ id, label }) => [id, label]));
  for (const { id, input } of readJsonLines<Pick<Sample, "id" | "input">>(file)) {
    if (input.legalActions.length < 2) continue;
    const { action, win, dealIn } = labels.get(id)!;
    const match = id.split(":")[0]!;
    const predicted = createPredictor(models[Number(match.slice(1)) % FOLDS]!, input)(action);
    if (action.type === "tsumo" || action.type === "ron") {
      if (win) winErrors.push(predicted.points - win.points);
    } else if (action.type !== "kyuushu") {
      worst.win = Math.max(worst.win, Math.abs(predicted.win - trained[row * 3]!));
      worst.dealIn = Math.max(worst.dealIn, Math.abs(predicted.dealIn - trained[row * 3 + 1]!));
      worst.points = Math.max(worst.points, Math.abs(predicted.points - trained[row * 3 + 2]!));
      row++;
    }
    losses.win += logLoss(win !== null, predicted.win);
    losses.dealIn += logLoss(dealIn !== null, predicted.dealIn);
    losses.count++;
  }
}
const mean = (values: number[]) => values.reduce((sum, value) => sum + value, 0) / values.length;
console.log("学習コードとの最大差", worst, "比較した決定", row);
console.log("和了の選択まで含めた損失", { win: losses.win / losses.count, dealIn: losses.dealIn / losses.count, count: losses.count });
console.log("和了を選んだ瞬間の打点", { count: winErrors.length, bias: mean(winErrors), error: mean(winErrors.map(Math.abs)) });

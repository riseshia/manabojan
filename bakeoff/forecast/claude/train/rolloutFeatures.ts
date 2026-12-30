import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { Action } from "../../../contract/types.ts";
import { filesIn, readJsonLines } from "../../../../selfplay/src/record.ts";
import type { SampleInput } from "../../../../selfplay/src/samples.ts";
import type { OngoingAction } from "../afterState.ts";
import { createCaseReader } from "../features.ts";
import { unpack } from "../network.ts";

/** 分岐は時間がかかるので、特徴量を変えたら結果はそのままに特徴量だけ計算し直す */
const [phase, out] = process.argv.slice(2);
if (!phase || !out) throw new Error("node rolloutFeatures.ts turn|response <out>");
const { tenpai, tile } = JSON.parse(readFileSync(join(out, "danger-0.json"), "utf8"));
const danger = { tenpai: unpack(tenpai), tile: unpack(tile) };
const files = filesIn(out).filter((file) => file.includes(`rollout-${phase}-`));
const rows = files.flatMap((file) => readJsonLines<{ input: SampleInput; action: Action }>(file));
const features = rows.map(({ input, action }) => createCaseReader(input, danger)(action as OngoingAction).values);
writeFileSync(join(out, `rollout-${phase}.json`), JSON.stringify(features));
console.log(phase, features.length);

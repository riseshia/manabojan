import { mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { gunzipSync, gzipSync } from "node:zlib";
import type { Standing } from "../../app/src/match/match.ts";
import type { CoreEvent } from "../../bakeoff/claude/index.ts";

export type RoundRecord = {
  /** 先頭から何個切ってcore.replayに入れても、その時点の局面になる */
  events: CoreEvent[];
  /** 牌譜に残らずパスで埋めた応答のevents位置。自分で打った牌譜では空 */
  unobserved: number[];
};
export type MatchRecord = {
  id: string;
  /** mjaiなら、誰も引かなかった牌山と公開されなかった裏ドラは残り牌で任意に埋めた値 */
  source: "selfplay" | "mjai";
  players: string[];
  rounds: RoundRecord[];
  standings: Standing[];
};

export function readJsonLines<T>(file: string): T[] {
  const bytes = readFileSync(file);
  const text = (file.endsWith(".gz") ? gunzipSync(bytes) : bytes).toString("utf8");
  return text.split("\n").filter((line) => line.trim() !== "").map((line) => JSON.parse(line) as T);
}

export function writeJsonLines(directory: string, name: string, rows: readonly unknown[]): void {
  mkdirSync(directory, { recursive: true });
  writeFileSync(join(directory, name), gzipSync(rows.map((row) => `${JSON.stringify(row)}\n`).join("")));
}

export function filesIn(directory: string): string[] {
  return readdirSync(directory).filter((name) => /\.(jsonl|mjson|json)(\.gz)?$/.test(name)).sort().map((name) => join(directory, name));
}

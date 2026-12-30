import { mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { gunzipSync, gzipSync } from "node:zlib";
import type { Standing } from "../../app/src/match/match.ts";
import type { CoreEvent } from "../../bakeoff/claude/index.ts";

export type RoundRecord = {
  /** 앞에서부터 몇 개를 잘라 core.replay에 넣어도 그 시점의 국면이 된다 */
  events: CoreEvent[];
  /** 기보에 남지 않아 패스로 채운 응답의 events 위치. 직접 둔 기보에서는 비어 있다 */
  unobserved: number[];
};
export type MatchRecord = {
  id: string;
  /** mjai면 아무도 뽑지 않은 패산과 공개되지 않은 뒷도라는 남은 패로 임의로 채운 값이다 */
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

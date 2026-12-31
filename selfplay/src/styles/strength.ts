// 使い方: node src/styles/strength.ts <shownかplay --soloを実行したフォルダ>…。スタイルごとの成績と、同じ卓のほかの席との差、合否を出す
import { existsSync } from "node:fs";
import { join } from "node:path";
import { filesIn, readJsonLines } from "../record.ts";
import type { StyleMatch } from "./run.ts";
import { type StyleReport, readMatches, report } from "./stats.ts";

const COLUMNS: [metric: string, label: string][] = [
  ["rank", "平均順位"], ["place1", "1位率"], ["place4", "4位率"], ["winRate", "和了率"], ["dealInRate", "放銃率"], ["riichiRate", "リーチ率"], ["callRate", "副露率"],
  ["winPoints", "平均打点"], ["lossPoints", "平均放銃点"], ["damaRate", "ダマの局"], ["damaShare", "門前テンパイ中のダマ"], ["gain", "局収支"], ["deviation", "違う選択"],
];
const RAW = ["rank", "winPoints", "lossPoints", "gain"];
/** docs/brief.mdの合否の目安 */
const [MAX_RANK, MAX_FOURTH] = [2.7, 0.32];

function matchesIn(directory: string): StyleMatch[] {
  if (existsSync(join(directory, "play"))) return readMatches(join(directory, "play"));
  return filesIn(join(directory, "shown")).flatMap((file) => readJsonLines<StyleMatch>(file).map(({ id, source, players, rounds, standings }) => ({ id, source, players, rounds, standings, tallies: [], deviations: [] })));
}

/** 区間がまるごと目安の内か外にあるときだけ決める */
function verdictOf({ metrics: { rank, place4 } }: StyleReport): string {
  if (rank!.high <= MAX_RANK && place4!.high <= MAX_FOURTH) return "合格";
  return rank!.low > MAX_RANK || place4!.low > MAX_FOURTH ? "不合格" : "まだ言えない";
}

const cellOf = (metric: string, { metrics }: StyleReport) => {
  const found = metrics[metric];
  if (!found || found.of === 0) return "-";
  const show = (value: number) => (metric === "rank" ? value.toFixed(2) : RAW.includes(metric) ? value.toFixed(0) : (value * 100).toFixed(1));
  const mark = found.differs === "up" ? " ↑" : found.differs === "down" ? " ↓" : "";
  return `${show(found.value)} (${show(found.low)}〜${show(found.high)})${mark}`;
};

console.log("括弧は対局単位の95%区間。↑↓は同じ卓の推奨エンジンとの差の99%区間が0を外れたもの。割合は%\n");
console.log(`| フォルダ | スタイル | 対局 | 局 | ${COLUMNS.map(([, label]) => label).join(" | ")} | 合否 |\n|---|---|---:|---:|${COLUMNS.map(() => "---:|").join("")}---|`);
for (const directory of process.argv.slice(2)) {
  const matches = matchesIn(directory);
  // 同じ牌山を性向ごとに使い回すので、性向を一つずつ分けて同じ卓の中だけで比べる。
  const soloOf = ({ players }: StyleMatch) => players.find((name) => players.filter((each) => each === name).length === 1) ?? "base";
  for (const solo of new Set(matches.map(soloOf))) {
    const own = matches.filter((match) => soloOf(match) === solo);
    for (const style of report(own).styles) {
      const isJudged = style.style === solo && own[0]!.players.includes("base") && solo !== "base";
      console.log(`| ${directory.split("/").at(-1)} | ${style.style} | ${own.length} | ${style.metrics.winRate!.of} | ${COLUMNS.map(([metric]) => cellOf(metric, style)).join(" | ")} | ${isJudged ? verdictOf(style) : "-"} |`);
    }
  }
}

// 使い方: node src/styles/gauge.ts <shownを実行したフォルダ>。推奨が見せた値と実際の結果を範囲ごとに比べる
import { join } from "node:path";
import { filesIn, readJsonLines } from "../record.ts";
import type { ShownMatch } from "./shown.ts";

type Row = ShownMatch["shown"][number] & { match: number };
type Pair = { match: number; predicted: number; actual: number };

const rows = filesIn(join(process.argv[2]!, "shown")).flatMap((file) => readJsonLines<ShownMatch>(file)).flatMap(({ shown }, match) => shown.map((row): Row => ({ ...row, match })));

/** 実際 - 予測と、対局単位の標準誤差。同じ局の判断は結果を分け合っているため */
function gapOf(pairs: Pair[]) {
  const mean = (of: (pair: Pair) => number) => pairs.reduce((sum, pair) => sum + of(pair), 0) / pairs.length;
  const [predicted, actual] = [mean((pair) => pair.predicted), mean((pair) => pair.actual)];
  const sums = new Map<number, number>();
  for (const pair of pairs) sums.set(pair.match, (sums.get(pair.match) ?? 0) + pair.actual - pair.predicted - (actual - predicted));
  return { predicted, actual, error: Math.sqrt([...sums.values()].reduce((sum, value) => sum + value ** 2, 0)) / pairs.length, matches: sums.size };
}

const MIN_MATCHES = 30;
function table(title: string, pairs: Pair[], edges: number[], unit: "%" | "点"): void {
  const show = (value: number) => (unit === "%" ? (value * 100).toFixed(value < 0.1 && edges[1]! <= 0.01 ? 2 : 1) : value.toFixed(0));
  const line = (label: string, group: Pair[]) => {
    const { predicted, actual, error, matches } = gapOf(group);
    if (matches < MIN_MATCHES) return;
    const diff = actual - predicted;
    console.log(`| ${label} | ${show(predicted)} | ${show(actual)} | ${diff > 0 ? "+" : "-"}${show(Math.abs(diff))}±${show(1.96 * error)}${Math.abs(diff) > 2.576 * error ? " *" : ""} | ${(actual / predicted).toFixed(2)} | ${group.length} |`);
  };
  console.log(`\n#### ${title}\n\n| 見せた値 (${unit}) | 予測の平均 | 実際 | 差 | 実際÷予測 | 数 |\n|---|---:|---:|---:|---:|---:|`);
  if (pairs.length === 0) return;
  line("全体", pairs);
  for (const [index, low] of edges.slice(0, -1).entries()) {
    const high = edges[index + 1]!;
    const group = pairs.filter(({ predicted }) => predicted >= low && predicted < high);
    if (group.length > 0) line(`${show(low)}〜${show(Math.min(high, unit === "%" ? 1 : high))}`, group);
  }
}

const WIN = [0, 0.05, 0.1, 0.2, 0.3, 0.4, 0.5, 0.6, 0.7, 1.01];
const DEAL_IN = [0, 0.05, 0.1, 0.15, 0.2, 0.3, 1.01];
const NOW = [0, 0.0025, 0.005, 0.01, 0.02, 0.03, 0.05, 0.08, 0.12, 0.2, 1.01];
const POINTS = [0, 2500, 4000, 5500, 7500, 10000, 99999];
const TOP = [0, 0.1, 0.2, 0.3, 0.4, 0.5, 0.7, 1.01];

const wins = (group: Row[]) => group.map(({ match, win, wonPoints }): Pair => ({ match, predicted: win, actual: Number(wonPoints !== null) }));
const PLANS = [["build", "リーチ者なし"], ["push", "押し"], ["detour", "回し打ち"], ["fold", "オリ"]] as const;

console.log(`### ${process.argv[2]!.split("/").at(-1)}: 判断 ${rows.length}件。±は対局単位の95%区間の幅、*は差が99%区間で0を外れたもの`);
table("アガリ確率", wins(rows), WIN, "%");
for (const [plan, label] of PLANS) table(`アガリ確率: ${label}`, wins(rows.filter((row) => row.plan === plan)), WIN, "%");
for (const shanten of [0, 1, 2, 3]) table(`アガリ確率: リーチ者なし、${shanten === 3 ? "3シャンテン以上" : shanten === 0 ? "テンパイ" : `${shanten}シャンテン`}`, wins(rows.filter((row) => row.riichis === 0 && (shanten === 3 ? row.shanten >= 3 : row.shanten === shanten))), WIN, "%");

const deals = (group: Row[]) => group.map(({ match, dealIn, dealtIn }): Pair => ({ match, predicted: dealIn, actual: Number(dealtIn) }));
table("この局の放銃率", deals(rows), DEAL_IN, "%");
for (const [plan, label] of PLANS) table(`この局の放銃率: ${label}`, deals(rows.filter((row) => row.plan === plan)), DEAL_IN, "%");

const tiles = (group: Row[]) => group.flatMap(({ match, tiles: shown, rons }) => Object.entries(shown).map(([tile, predicted]): Pair => ({ match, predicted, actual: Number(tile in rons) })));
for (const [label, group] of [["リーチ者なし", rows.filter(({ riichis }) => riichis === 0)], ["リーチ者1人", rows.filter(({ riichis }) => riichis === 1)], ["リーチ者2人以上", rows.filter(({ riichis }) => riichis >= 2)]] as const) {
  table(`その牌の放銃率(手牌の全部の牌): ${label}`, tiles(group), NOW, "%");
}

table("アガったときの点数", rows.flatMap(({ match, points, wonPoints }): Pair[] => (points === null || wonPoints === null ? [] : [{ match, predicted: points, actual: wonPoints }])), POINTS, "点");
table("1位の確率", rows.map(({ match, top, topped }) => ({ match, predicted: top, actual: Number(topped) })), TOP, "%");

console.log("\n#### テンパイまでの枚数\n\n推奨の打牌のあとの枚数。割合は、その局のうちに一度でもテンパイした割合。巡数は、届いた局だけの平均\n\n| 枚数 | 巡目 | 届いた割合 (%) | 届くまでの巡数 | 数 |\n|---:|---|---:|---:|---:|");
for (const shanten of [1, 2, 3, 4]) for (const [from, to] of [[1, 3], [4, 6], [7, 9], [10, 12], [13, 18]] as const) {
  const group = rows.filter((row) => !row.isCall && row.shanten === shanten && row.turn >= from && row.turn <= to && (row.tenpaiTurn === null || row.tenpaiTurn > row.turn));
  const pairs = group.map(({ match, tenpaiTurn }): Pair => ({ match, predicted: 0, actual: Number(tenpaiTurn !== null) }));
  if (pairs.length === 0) continue;
  const { actual, error, matches } = gapOf(pairs);
  const reached = group.filter(({ tenpaiTurn }) => tenpaiTurn !== null);
  if (matches >= MIN_MATCHES) console.log(`| ${shanten} | ${from}〜${to} | ${(actual * 100).toFixed(1)}±${(196 * error).toFixed(1)} | ${(reached.reduce((sum, { turn, tenpaiTurn }) => sum + tenpaiTurn! - turn, 0) / reached.length).toFixed(1)} | ${group.length} |`);
}

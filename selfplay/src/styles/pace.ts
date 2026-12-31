// 使い方: node src/styles/pace.ts <play --solo --rival cast~… か shown を実行したフォルダ>…。baseの一人をプレイヤー役、ほかの三人を相手と見て、相手の強さと速さをフォルダごとに並べる
import { existsSync } from "node:fs";
import { join } from "node:path";
import { createRandom } from "../../../core/testing/random.ts";
import type { PlayerIndex } from "../../../core/contract.ts";
import { stateAfter } from "../decisions.ts";
import { type MatchRecord, type RoundRecord, filesIn, readJsonLines } from "../record.ts";
import { core } from "./fastCore.ts";
import { pointsOf } from "./stats.ts";

const PLAYERS = [0, 1, 2, 3] as const;
const RESAMPLES = 1000;
const LABELS = {
  rank: "プレイヤー役の平均順位", heroTenpai: "プレイヤー役がテンパイした局", heroTurn: "プレイヤー役のテンパイの巡目", heroWin: "プレイヤー役の和了率", heroDealIn: "プレイヤー役の放銃率",
  win: "相手の和了率", dealIn: "放銃率", call: "副露率", riichi: "リーチ率", tenpai: "テンパイした局", turn: "テンパイの巡目", winPoints: "平均打点",
  anyRiichi: "相手のだれかがリーチした局", turns: "局の長さ(巡)", exhaustive: "流局",
} as const;
type Metric = keyof typeof LABELS;
type Sums = Record<Metric, [sum: number, of: number]>;
const RAW: Metric[] = ["rank", "heroTurn", "turn", "winPoints", "turns"];

function factsOf({ events }: RoundRecord) {
  const facts = PLAYERS.map(() => ({ riichi: false, called: false, turns: 0, tenpaiAt: null as number | null }));
  let state: ReturnType<typeof stateAfter> | null = null;
  for (const event of events) {
    state = stateAfter(state, event);
    if (event.type === "called") facts[event.player]!.called = true;
    if (event.type !== "discarded") continue;
    const fact = facts[event.player]!;
    fact.turns++;
    if (event.riichi) fact.riichi = true;
    const { concealed, melds } = state.players[event.player];
    if (fact.tenpaiAt === null && core.shanten({ concealed, melds }).min === 0) fact.tenpaiAt = fact.turns;
  }
  return facts;
}

function sumsOf({ players, rounds, standings }: MatchRecord): Sums {
  const sums = Object.fromEntries(Object.keys(LABELS).map((metric) => [metric, [0, 0]])) as Sums;
  const add = (metric: Metric, value: number | boolean) => {
    sums[metric][0] += Number(value);
    sums[metric][1]++;
  };
  const hero = Math.max(0, players.indexOf("base")) as PlayerIndex;
  add("rank", standings.findIndex(({ player }) => player === hero) + 1);
  for (const round of rounds) {
    const facts = factsOf(round);
    const last = round.events.at(-1)!;
    if (last.type !== "roundEnded") throw new Error("終了していない局");
    const { outcome } = last.result;
    const wins = outcome.type === "win" ? outcome.wins : [];
    add("anyRiichi", facts.some(({ riichi }, player) => player !== hero && riichi));
    add("turns", Math.max(...facts.map(({ turns }) => turns)));
    add("exhaustive", outcome.type === "exhaustive");
    for (const player of PLAYERS) {
      const { riichi, called, tenpaiAt } = facts[player]!;
      const win = wins.find(({ winner }) => winner === player);
      const isDealIn = wins.some(({ from }) => from === player);
      if (player === hero) {
        add("heroTenpai", tenpaiAt !== null);
        if (tenpaiAt !== null) add("heroTurn", tenpaiAt);
        add("heroWin", !!win);
        add("heroDealIn", isDealIn);
        continue;
      }
      add("win", !!win);
      if (win) add("winPoints", pointsOf(win));
      add("dealIn", isDealIn);
      add("call", called);
      add("riichi", riichi);
      add("tenpai", tenpaiAt !== null);
      if (tenpaiAt !== null) add("turn", tenpaiAt);
    }
  }
  return sums;
}

/** 対局ごとに引き直した95%区間 */
function rangeOf(matches: Sums[], metric: Metric): string {
  const meanOf = (of: Sums[]) => of.reduce((sum, each) => sum + each[metric][0], 0) / of.reduce((sum, each) => sum + each[metric][1], 0);
  const random = createRandom(1);
  const means = Array.from({ length: RESAMPLES }, () => meanOf(matches.map(() => matches[Math.floor(random() * matches.length)]!))).sort((a, b) => a - b);
  const show = (value: number) => (metric === "winPoints" ? value.toFixed(0) : RAW.includes(metric) ? value.toFixed(2) : (value * 100).toFixed(1));
  return `${show(meanOf(matches))} (${show(means[RESAMPLES * 0.025]!)}〜${show(means[RESAMPLES * 0.975]!)})`;
}

const directories = process.argv.slice(2);
const tables = directories.map((directory) => {
  const folder = ["play", "shown"].map((kind) => join(directory, kind)).find(existsSync)!;
  return filesIn(folder).flatMap((file) => readJsonLines<MatchRecord>(file).map(sumsOf));
});
console.log(`| 括弧は対局単位の95%区間。割合は% | ${directories.map((directory) => directory.split("/").at(-1)).join(" | ")} |\n|---|${directories.map(() => "---:|").join("")}`);
console.log(`| 対局 / 局 | ${tables.map((matches) => `${matches.length} / ${matches.reduce((sum, each) => sum + each.heroWin[1], 0)}`).join(" | ")} |`);
for (const metric of Object.keys(LABELS) as Metric[]) console.log(`| ${LABELS[metric]} | ${tables.map((matches) => rangeOf(matches, metric)).join(" | ")} |`);

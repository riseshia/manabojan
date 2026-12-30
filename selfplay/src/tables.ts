import { core } from "../../bakeoff/claude/index.ts";
import type { Sample, SampleInput, SampleLabel } from "./samples.ts";

export type Cell = {
  decisions: number;
  /** 異なる(局, 人)の数。一局から出た決定は結果が同じなので、誤差はこの数で見る */
  hands: number;
  wins: number; winPoints: number; dealIns: number; lostPoints: number;
};
export type Table = Record<string, Cell>;

const TURN_STEPS = [
  { from: 13, name: "13+" }, { from: 10, name: "10-12" }, { from: 7, name: "7-9" }, { from: 4, name: "4-6" }, { from: 0, name: "0-3" },
];
const HAND_NAMES = ["テンパイ", "1シャンテン", "2シャンテン", "3シャンテン", "4シャンテン以上"];
const COLUMNS = [false, true].flatMap((isThreatened) => TURN_STEPS.map(({ name }) => ({ isThreatened, name })));

function handName({ hand, drawn, players, me }: SampleInput): string {
  if (players[me].riichi.status === "accepted") return "自分がリーチ中";
  const { min } = core.shanten(drawn ? { ...hand, concealed: [...hand.concealed, drawn.tile] } : hand);
  return min < 0 ? "和了形" : HAND_NAMES[Math.min(min, HAND_NAMES.length - 1)]!;
}

function cellName(input: SampleInput): string {
  const { players, me, wallCount } = input;
  const isThreatened = players.some(({ riichi }, player) => player !== me && riichi.status !== "none");
  const turns = Math.floor(wallCount / 4);
  return [handName(input), isThreatened, TURN_STEPS.find(({ from }) => turns >= from)!.name].join("|");
}

function mergeCell(table: Table, name: string, cell: Cell): void {
  const known = table[name];
  if (!known) table[name] = { ...cell };
  else for (const key of Object.keys(cell) as (keyof Cell)[]) known[key] += cell[key];
}

export function mergeTables(tables: Table[]): Table {
  const merged: Table = {};
  for (const table of tables) for (const [name, cell] of Object.entries(table)) mergeCell(merged, name, cell);
  return merged;
}

/** 自分の手番の決定だけ数える。応答の番は鳴けるときにしか生じず、サンプルが偏る */
export function tally(samples: Iterable<Sample>): Table {
  const table: Table = {};
  const seen = new Set<string>();
  for (const { id, input, label } of samples) {
    if (input.respondingTo) continue;
    const name = cellName(input);
    const hand = `${id.slice(0, id.lastIndexOf(":"))}|${name}`;
    mergeCell(table, name, { decisions: 1, hands: seen.has(hand) ? 0 : 1, ...outcomeCounts(label) });
    seen.add(hand);
  }
  return table;
}

function outcomeCounts({ win, dealIn }: SampleLabel): Omit<Cell, "decisions" | "hands"> {
  return { wins: win ? 1 : 0, winPoints: win?.points ?? 0, dealIns: dealIn ? 1 : 0, lostPoints: dealIn?.lost ?? 0 };
}

const percent = (count: number, total: number) => (total === 0 ? "-" : `${((count / total) * 100).toFixed(1)}%`);
const average = (sum: number, count: number) => (count === 0 ? "-" : String(Math.round(sum / count)));
const MEASURES: { title: string; valueOf: (cell: Cell) => string }[] = [
  { title: "和了率", valueOf: ({ wins, decisions }) => percent(wins, decisions) },
  { title: "放銃率", valueOf: ({ dealIns, decisions }) => percent(dealIns, decisions) },
  { title: "和了時の平均打点", valueOf: ({ winPoints, wins }) => average(winPoints, wins) },
  { title: "放銃時の平均失点", valueOf: ({ lostPoints, dealIns }) => average(lostPoints, dealIns) },
  { title: "決定数 / 異なる(局, 人)の数", valueOf: ({ decisions, hands }) => `${decisions} / ${hands}` },
];

export function toMarkdown(table: Table): string {
  const header = `| 手 | ${COLUMNS.map(({ isThreatened, name }) => `${isThreatened ? "リーチあり" : "リーチなし"} ${name}`).join(" | ")} |`;
  const line = `|---|${COLUMNS.map(() => "---:").join("|")}|`;
  return MEASURES.map(({ title, valueOf }) => {
    const rows = ["自分がリーチ中", ...HAND_NAMES].map((name) => {
      const cells = COLUMNS.map((column) => {
        const cell = table[[name, column.isThreatened, column.name].join("|")];
        return cell ? valueOf(cell) : "-";
      });
      return `| ${name} | ${cells.join(" | ")} |`;
    });
    return [`### ${title}`, "", header, line, ...rows].join("\n");
  }).join("\n\n");
}

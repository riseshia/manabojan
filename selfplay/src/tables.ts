import { core } from "../../bakeoff/claude/index.ts";
import type { Sample, SampleInput, SampleLabel } from "./samples.ts";

export type Cell = {
  decisions: number;
  /** 서로 다른 (국, 사람)의 수. 한 국에서 나온 결정들은 결과가 같으므로 오차는 이 수로 본다 */
  hands: number;
  wins: number; winPoints: number; dealIns: number; lostPoints: number;
};
export type Table = Record<string, Cell>;

const TURN_STEPS = [
  { from: 13, name: "13+" }, { from: 10, name: "10-12" }, { from: 7, name: "7-9" }, { from: 4, name: "4-6" }, { from: 0, name: "0-3" },
];
const HAND_NAMES = ["텐파이", "1샹텐", "2샹텐", "3샹텐", "4샹텐 이상"];
const COLUMNS = [false, true].flatMap((isThreatened) => TURN_STEPS.map(({ name }) => ({ isThreatened, name })));

function handName({ hand, drawn, players, me }: SampleInput): string {
  if (players[me].riichi.status === "accepted") return "내가 리치 중";
  const { min } = core.shanten(drawn ? { ...hand, concealed: [...hand.concealed, drawn.tile] } : hand);
  return min < 0 ? "화료 모양" : HAND_NAMES[Math.min(min, HAND_NAMES.length - 1)]!;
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

/** 내 차례에 받은 결정만 센다. 응답 차례는 울 수 있을 때만 생겨 표본이 치우친다 */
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
  { title: "화료율", valueOf: ({ wins, decisions }) => percent(wins, decisions) },
  { title: "방총률", valueOf: ({ dealIns, decisions }) => percent(dealIns, decisions) },
  { title: "화료했을 때 평균 타점", valueOf: ({ winPoints, wins }) => average(winPoints, wins) },
  { title: "방총했을 때 평균 손실", valueOf: ({ lostPoints, dealIns }) => average(lostPoints, dealIns) },
  { title: "결정 수 / 서로 다른 (국, 사람) 수", valueOf: ({ decisions, hands }) => `${decisions} / ${hands}` },
];

export function toMarkdown(table: Table): string {
  const header = `| 손 | ${COLUMNS.map(({ isThreatened, name }) => `${isThreatened ? "리치 있음" : "리치 없음"} ${name}`).join(" | ")} |`;
  const line = `|---|${COLUMNS.map(() => "---:").join("|")}|`;
  return MEASURES.map(({ title, valueOf }) => {
    const rows = ["내가 리치 중", ...HAND_NAMES].map((name) => {
      const cells = COLUMNS.map((column) => {
        const cell = table[[name, column.isThreatened, column.name].join("|")];
        return cell ? valueOf(cell) : "-";
      });
      return `| ${name} | ${cells.join(" | ")} |`;
    });
    return [`### ${title}`, "", header, line, ...rows].join("\n");
  }).join("\n\n");
}

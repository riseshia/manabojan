import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { loadavg, setPriority } from "node:os";
import { join } from "node:path";
import { parseArgs } from "node:util";
import { Worker, isMainThread, parentPort } from "node:worker_threads";
import { gzipSync } from "node:zlib";
import { createRandom, shuffle } from "../../../core/testing/random.ts";
import type { PlayerIndex, PlayerView } from "../../../core/contract.ts";
import { playMatch } from "../playMatch.ts";
import type { MatchRecord } from "../record.ts";
import { CHARACTERS, ENGINE_DIR, type Forecast, type Option, castFor, optionsOf } from "./engine.ts";
import { scenesOf } from "./scenes.ts";
import { type Shown, type ShownMatch, recorder, withOutcomes } from "./shown.ts";
import { readMatches } from "./stats.ts";
import { CANDIDATES, type Deviation, type Leaning, type Tally, idOf, lean, seat, styleOf } from "./styles.ts";

export type StyleMatch = MatchRecord & { tallies: Tally[]; deviations: Deviation[] };
export type Offer = { style: string; width: number; decisions: number; changed: number; cost: number };

/** 基準エンジンの局面で、二つのスタイルのどちらかでもエンジンと違う選択をした決定数と、うち二つが同じ選択をした数 */
export type Overlap = { a: string; b: string; either: number; same: number };

const KINDS = ["play", "tune", "overlap", "scenes", "shown"] as const;
type Task = { kind: (typeof KINDS)[number]; block: number; from: number; out: string; styles: string[]; isSolo: boolean; /** 一人で座るスタイルの相手三人 */ rival: string };

const WIDTHS = [0.05, 0.1, 0.2, 0.3, 0.5, 0.8, 1.2, 2, 3];
/** スタイルを円に並べ、これだけ離れた三つを一卓に座らせる。七つなら一ブロックで全ペアが一度ずつ当たる */
const TABLE_OFFSETS = [0, 1, 3];
const [MIN_WORKERS, LOAD_LIMIT] = [8, 18];
const SHOWN_MATCHES = 5;

const fileOf = ({ kind, block, out }: Task) => join(out, kind, `${kind}-${String(block).padStart(5, "0")}.jsonl.gz`);

const leaningsOf = (styles: string[]) => styles.flatMap((name): [string, Leaning][] => {
  const style = styleOf(name);
  return style.kind === "leaning" ? [[name, style]] : [];
});

/** `cast~casual`なら、ゲームと同じ選び方の三人を、その強さで座らせる。シードが同じなら三人も同じ */
function rivalsOf(rival: string, seed: number, me: PlayerIndex): string[] {
  const [name, skill] = rival.split("~");
  if (name !== "cast") return [0, 1, 2, 3].map(() => rival);
  return castFor(me, createRandom(seed)).map((id) => (id ? `${CHARACTERS[id]!.taste}~${skill ?? CHARACTERS[id]!.skill}` : ""));
}

/**
 * 一ブロック分の卓。混ぜて座らせると卓ごとに一席が基準エンジンで、各スタイルは三回座る。
 * 一人で座らせる(solo)と残り三人がrivalで、全スタイルが同じ牌山と同じ席で打つ。
 */
function tablesOf({ block, from, styles, isSolo, rival }: Task): { seed: number; names: string[] }[] {
  if (isSolo) {
    const seed = from + block;
    const rivals = rivalsOf(rival, seed, (block % 4) as PlayerIndex);
    return styles.map((style) => ({ seed, names: rivals.map((name, seat) => (seat === block % 4 ? style : name)) }));
  }
  const guests = shuffle(createRandom(from + block), styles);
  return guests.map((_, table) => {
    const names = TABLE_OFFSETS.map((offset) => guests[(table + offset) % guests.length]!);
    names.splice((block + table) % 4, 0, "base");
    return { seed: from + block * guests.length + table, names };
  });
}

async function play(task: Task): Promise<StyleMatch[]> {
  const matches: StyleMatch[] = [];
  for (const { seed, names } of tablesOf(task)) {
    const deviations: Deviation[] = [];
    const seats = names.map((name, player) => seat(name, player as PlayerIndex, deviations, seed));
    const match = await playMatch(seed, seats.map((s) => s.play) as Parameters<typeof playMatch>[1], names as Parameters<typeof playMatch>[2]);
    const id = task.isSolo ? `${match.id}-${names[task.block % 4]}` : match.id;
    matches.push({ ...match, id, tallies: seats.map((s) => s.tally), deviations });
  }
  return matches;
}

function remembered(options: Option[]): Option[] {
  return options.map((option) => {
    let forecast: Forecast | null = null;
    return { ...option, forecast: () => (forecast ??= option.forecast()) };
  });
}

/** 基準エンジン四人の局面で、幅ごとにスタイルが違う選択をする割合とその値を数える */
async function tune({ block, from, styles }: Task): Promise<Offer[]> {
  const leanings = leaningsOf(styles);
  const offers = leanings.flatMap(([style]) => WIDTHS.map((width): Offer => ({ style, width, decisions: 0, changed: 0, cost: 0 })));
  const base = (view: PlayerView) => {
    if (view.legalActions.length === 1) return view.legalActions[0]!;
    const options = remembered(optionsOf(view));
    for (const offer of offers) {
      const { prefer } = styleOf(offer.style) as Leaning;
      const option = lean(options, { width: offer.width, prefer }, view);
      offer.decisions++;
      if (idOf(option.steps) !== idOf(options[0]!.steps)) offer.changed++;
      offer.cost += option.gap;
    }
    return options[0]!.steps[0]!;
  };
  await playMatch(from + block, [base, base, base, base], ["base", "base", "base", "base"]);
  return offers;
}

async function overlap({ block, from, styles }: Task): Promise<Overlap[]> {
  const leanings = leaningsOf(styles);
  const pairs = leanings.flatMap(([a], i) => leanings.slice(i + 1).map(([b]): Overlap => ({ a, b, either: 0, same: 0 })));
  const base = (view: PlayerView) => {
    if (view.legalActions.length === 1) return view.legalActions[0]!;
    const options = remembered(optionsOf(view));
    const top = idOf(options[0]!.steps);
    const picks = new Map(leanings.map(([name, style]) => [name, idOf(lean(options, style, view).steps)]));
    for (const pair of pairs) {
      const [a, b] = [picks.get(pair.a), picks.get(pair.b)];
      if (a === top && b === top) continue;
      pair.either++;
      if (a === b) pair.same++;
    }
    return options[0]!.steps[0]!;
  };
  await playMatch(from + block, [base, base, base, base], ["base", "base", "base", "base"]);
  return pairs;
}

/** 基準エンジンの席ごとに、判断のたびに見せた値と実際の結果を残す。rivalがbaseなら四人とも残り、`cast~casual`ならゲームと同じ三人を相手にする */
async function shown({ block, from, rival }: Task): Promise<ShownMatch[]> {
  const matches: ShownMatch[] = [];
  for (let index = 0; index < SHOWN_MATCHES; index++) {
    const seed = from + block * SHOWN_MATCHES + index;
    const names = rivalsOf(rival, seed, (seed % 4) as PlayerIndex).map((name, seat) => (seat === seed % 4 ? "base" : name));
    const notes: Shown[] = [];
    const seats = names.map((name, player) => (name === "base" ? recorder(player as PlayerIndex, notes) : seat(name, player as PlayerIndex, [], seed).play));
    const match = await playMatch(seed, seats as Parameters<typeof playMatch>[1], names as Parameters<typeof playMatch>[2]);
    matches.push(withOutcomes(match, notes));
  }
  return matches;
}

const RUNS: Record<Task["kind"], (task: Task) => Promise<readonly unknown[]>> = {
  play, tune, overlap, shown, scenes: ({ block, out, styles }) => scenesOf(readMatches(join(out, "play")), styles[block]!),
};

if (isMainThread) {
  const { positionals: [command], values } = parseArgs({
    allowPositionals: true,
    options: {
      styles: { type: "string", default: CANDIDATES.join() }, solo: { type: "boolean", default: false },
      out: { type: "string" }, from: { type: "string" }, blocks: { type: "string" }, start: { type: "string", default: "0" },
      rival: { type: "string", default: "base" }, workers: { type: "string", default: "14" },
    },
  });
  const kind = KINDS.find((name) => name === command);
  const { out } = values;
  if (!kind || !out) throw new Error("使い方: play|tune|overlap|shown --from <最初のシード> --blocks <ブロック数> [--start <最初のブロック>] [--styles call,dama@1] [--solo] [--rival simpleCpu|cast~casual] [--workers <最大数>] --out <フォルダ>、scenes [--styles …] --out <playを実行したフォルダ>");
  const styles = values.styles.split(",");
  [...styles, ...(values.rival.startsWith("cast") ? [] : [values.rival])].forEach(styleOf);
  if (kind === "play" && !values.solo && styles.length < 4) throw new Error("混ぜて座らせるにはスタイルが4つ以上必要。少なければ--soloで実行する");
  const blocks = kind === "scenes" ? styles.length : Number(values.blocks);
  mkdirSync(join(out, kind), { recursive: true });
  // 設定の違うブロックが一つのフォルダに混ざると後で区別できない。
  const settings = JSON.stringify({ engine: ENGINE_DIR, from: values.from, styles, isSolo: values.solo, ...(values.rival === "base" ? {} : { rival: values.rival }) });
  const settingsFile = join(out, `${kind}.settings.json`);
  if (existsSync(settingsFile) && readFileSync(settingsFile, "utf8") !== settings) throw new Error(`違う設定で実行した結果がある: ${settingsFile}`);
  writeFileSync(settingsFile, settings);
  setPriority(10);
  const queue = Array.from({ length: blocks }, (_, i): Task => ({ kind, block: Number(values.start) + i, from: Number(values.from), out, styles, isSolo: values.solo, rival: values.rival }))
    .filter((task) => !existsSync(fileOf(task)));
  console.error(`エンジン ${ENGINE_DIR}、残りブロック ${queue.length}`);
  let running = 0;
  const startedAt = performance.now();
  /** 他の作業の負荷にこの作業を足して上限を超えない分だけ増やす */
  const allowed = () => Math.min(Number(values.workers), Math.max(MIN_WORKERS, Math.floor(LOAD_LIMIT - (loadavg()[0]! - running))));
  function fill(): void {
    while (queue.length > 0 && running < allowed()) launch(queue.shift()!);
  }
  function launch(task: Task): void {
    running++;
    const worker = new Worker(new URL(import.meta.url));
    worker.once("error", (error) => { throw error; });
    worker.once("message", async () => {
      await worker.terminate();
      running--;
      console.error(`ブロック ${task.block} 完了。残り ${queue.length}、実行中 ${running}、負荷 ${loadavg()[0]!.toFixed(0)}、${((performance.now() - startedAt) / 60000).toFixed(1)}分`);
      fill();
    });
    worker.postMessage(task);
  }
  fill();
} else {
  parentPort!.on("message", async (task: Task) => {
    const rows = await RUNS[task.kind](task);
    // 途中で切れたファイルを完了ブロックと誤認しないよう、書き終えてから改名する。
    const file = fileOf(task);
    writeFileSync(`${file}.part`, gzipSync(rows.map((row) => `${JSON.stringify(row)}\n`).join("")));
    renameSync(`${file}.part`, file);
    parentPort!.postMessage("done");
  });
}

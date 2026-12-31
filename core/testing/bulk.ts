// 時間のかかる大量検査の一片。例: node testing/bulk.ts play 0 2000
import { core } from "../index.ts";
import {
  type Mode, checkConservation, checkHiddenHands, checkPurity, checkReplay, checkResponseOrder, checkUnseenWall,
  playRound,
} from "./play.ts";
import { createRandom, pick } from "./random.ts";
import { compareShanten, compareWin, isConsistent, randomContext, randomHand, randomWin } from "./reference.ts";

type Counts = Record<string, number>;

function add(counts: Counts, key: string, amount = 1): void {
  counts[key] = (counts[key] ?? 0) + amount;
}

/** 和了で終わる局も十分に混ざるようにする */
function mixedMode(seed: number): Mode {
  return seed % 3 === 0 ? "cpu" : randomMode(seed);
}

function randomMode(seed: number): Mode {
  return seed % 2 === 0 ? "uniform" : "winFirst";
}

const CHECKS: Record<string, (seed: number, counts: Counts) => void> = {
  cpu: (seed, counts) => play(seed, "cpu", counts),
  play: (seed, counts) => play(seed, randomMode(seed), counts),
  replay(seed, counts) {
    for (const snapshot of playRound(seed, mixedMode(seed))) {
      checkReplay(snapshot);
      add(counts, "points");
    }
  },
  purity(seed, counts) {
    const random = createRandom(seed);
    for (const snapshot of playRound(seed, mixedMode(seed))) {
      checkPurity(snapshot);
      add(counts, "points");
      add(counts, "responseOrders", checkResponseOrder(random, snapshot));
    }
  },
  hidden(seed, counts) {
    const random = createRandom(seed);
    const snapshots = [...playRound(seed, pick(random, ["cpu", "uniform", "winFirst"] as const))].slice(0, -1);
    checkUnseenWall(random, pick(random, snapshots));
    add(counts, "unseenWall");
    for (let i = 0; i < 10; i++) {
      const snapshot = pick(random, snapshots);
      const { player } = pick(random, core.pendingDecisions(snapshot.state));
      add(counts, checkHiddenHands(random, snapshot, player) ? "hiddenHands" : "discardedAttempts");
    }
  },
  shanten(seed, counts) {
    const hand = randomHand(createRandom(seed));
    if (!compareShanten(hand)) throw new Error(JSON.stringify(hand));
    add(counts, `shanten${core.shanten(hand).min}`);
  },
  win(seed, counts) {
    const random = createRandom(seed);
    const { hand, tile } = randomWin(random);
    const ctx = randomContext(random, hand, tile);
    const { isSame, yaku, detail } = compareWin(hand, tile, ctx);
    if (!isSame) throw new Error(JSON.stringify(detail));
    const value = core.evaluateWin(hand, tile, ctx);
    if (value.ok && !isConsistent(value, ctx)) throw new Error(JSON.stringify(detail));
    for (const id of yaku.length > 0 ? yaku : ["noYaku"]) add(counts, id);
  },
};

function play(seed: number, mode: Mode, counts: Counts): void {
  for (const snapshot of playRound(seed, mode)) {
    checkConservation(snapshot);
    const result = core.resultOf(snapshot.state);
    if (!result) continue;
    const { outcome } = result;
    add(counts, outcome.type === "abort" ? outcome.reason : outcome.type);
  }
}

export function runBulk(name: string, start: number, count: number): Counts {
  const check = CHECKS[name];
  if (!check) throw new Error(`存在しない検査: ${name}`);
  const counts: Counts = {};
  for (let seed = start; seed < start + count; seed++) {
    try {
      check(seed, counts);
    } catch (error) {
      throw new Error(`${name} シード ${seed}`, { cause: error });
    }
  }
  return counts;
}

if (import.meta.main) {
  const [name = "", start = "0", count = "1000"] = process.argv.slice(2);
  console.log(JSON.stringify(runBulk(name, Number(start), Number(count))));
}

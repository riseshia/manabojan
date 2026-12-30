import type { PlayerIndex, PlayerView, RoundSetup, TileFace } from "../../contract/types.ts";
import type { Check } from "../check.ts";
import { errorKind, errorMessage, Recorder } from "../check.ts";
import { describeDifference, isSame } from "../compare.ts";
import type { Random } from "../random.ts";
import { createRandom } from "../random.ts";
import type { AnyCore, Step } from "../round.ts";
import { describeSteps, normalizeView, playRandomRound, PLAYERS, randomSetup } from "../round.ts";
import { DEAL_END, DORA_START, LIVE_END, URA_START, WALL_SIZE } from "../tiles.ts";

type Point = {
  stepCount: number;
  pending: PlayerIndex[];
  views: PlayerView[];
  /** 各自が今手に持つ牌の牌山上の位置 */
  held: number[][];
};

const range = (start: number, end: number) => Array.from({ length: Math.max(0, end - start) }, (_, offset) => start + offset);
const viewsOf = (core: AnyCore, state: unknown) => PLAYERS.map((player) => normalizeView(core.viewFor(state, player)));

function drawCounts(views: readonly PlayerView[]): { wall: number; rinshan: number } {
  const [view] = views;
  const claimed = views.find(({ respondingTo }) => respondingTo?.kind === "kakan")?.respondingTo?.seq;
  // 槍槓待ちの加槓は副露に見えるが、まだ嶺上牌を引いていない。
  const rinshan = view!.players.flatMap(({ melds }) => melds).filter(({ tiles, seq }) => tiles.length === 4 && (seq === null || seq !== claimed)).length;
  return { wall: LIVE_END - DEAL_END - rinshan - view!.wallCount, rinshan };
}

function unseenPositions(views: readonly PlayerView[]): number[] {
  const { wall, rinshan } = drawCounts(views);
  return [
    ...range(DEAL_END + wall, LIVE_END),
    ...range(LIVE_END + rinshan, DORA_START),
    ...range(DORA_START + views[0]!.doraIndicators.length, URA_START),
    ...range(URA_START, WALL_SIZE),
  ];
}

function dealtPositions(setup: RoundSetup): number[][] {
  return PLAYERS.map((player) => {
    const start = ((player - setup.roundNumber + 5) % 4) * 13;
    return range(start, start + 13);
  });
}

/**
 * 手から出た牌の位置を消す。同じ名前の牌が複数あればどれが出たかは分からないが、
 * 残す側を入れ替えて消した側をそのままにしても同じ牌が出せるので、どれを選んでもよい。
 */
function dropMissing(held: readonly number[], wall: readonly TileFace[], view: PlayerView, isLatestFirst: boolean): number[] {
  const faces = [...view.hand.concealed, ...(view.drawn ? [view.drawn.tile] : [])];
  const kept = new Set<number>();
  for (const position of isLatestFirst ? held : [...held].reverse()) {
    const index = faces.indexOf(wall[position]!);
    if (index < 0) continue;
    faces.splice(index, 1);
    kept.add(position);
  }
  return held.filter((position) => kept.has(position));
}

function recordRound(core: AnyCore, setup: RoundSetup, random: Random, steps: Step[]): Point[] {
  const points: Point[] = [];
  let held = dealtPositions(setup);
  let drawn = { wall: 0, rinshan: 0 };
  playRandomRound(core, setup, random, "winFirst", steps, {
    onState(state) {
      if (core.resultOf(state) !== null) return;
      const views = viewsOf(core, state);
      const last = steps.at(-1)?.action;
      const isTsumogiri = last?.type === "discard" && last.tsumogiri;
      const counts = drawCounts(views);
      const drawer = views.findIndex((view) => view.drawn !== null);
      const isNewDraw = drawer >= 0 && (counts.wall > drawn.wall || counts.rinshan > drawn.rinshan);
      held = held.map((positions, player) => {
        const isDrawer = isNewDraw && player === drawer;
        const position = views[player]!.drawn?.from === "rinshan" ? LIVE_END + counts.rinshan - 1 : DEAL_END + counts.wall - 1;
        // 新しく引いた牌を入れる前に先の打牌を反映しないと、ツモ切りした位置を正確に消せない。
        const before = dropMissing(positions, setup.wall, isDrawer ? { ...views[player]!, drawn: null } : views[player]!, isTsumogiri);
        return isDrawer ? [...before, position] : before;
      });
      if (isNewDraw) drawn = counts;
      points.push({ stepCount: steps.length, pending: core.pendingDecisions(state).map(({ player }) => player), views, held });
    },
  });
  return points;
}

function permute(wall: readonly TileFace[], positions: readonly number[], random: Random): TileFace[] {
  const permuted = [...wall];
  random.shuffle(positions).forEach((source, index) => { permuted[positions[index]!] = wall[source]!; });
  return permuted;
}

type ReplayOutcome = { type: "reached"; state: unknown } | { type: "diverged" } | { type: "leaked"; message: string };

/** 相手の伏せた手が変わった局で同じ公開行動を再現する。 */
function replayPublicly(core: AnyCore, setup: RoundSetup, steps: readonly Step[], points: readonly Point[], viewer: PlayerIndex): ReplayOutcome {
  let { state } = core.createRound(setup);
  const passNewResponses = (expected: readonly PlayerIndex[]) => {
    for (const { player, legal } of core.pendingDecisions(state)) {
      if (player === viewer || expected.includes(player) || !legal.some(({ type }) => type === "pass")) continue;
      state = core.applyAction(state, player, { type: "pass" }).state;
    }
  };
  for (const [index, { player, action }] of steps.entries()) {
    passNewResponses(points[index]!.pending);
    if (core.resultOf(state) !== null) return { type: "diverged" };
    const isPending = core.pendingDecisions(state).some((decision) => decision.player === player);
    if (!isPending && action.type === "pass" && player !== viewer) continue;
    try {
      ({ state } = core.applyAction(state, player, action));
    } catch (error) {
      if (player !== viewer) return { type: "diverged" };
      return { type: "leaked", message: `同じ公開情報なのに${player}の行動が拒否された: ${errorMessage(error)}` };
    }
  }
  passNewResponses(points[steps.length]!.pending);
  return { type: "reached", state };
}

function swapOpponents(core: AnyCore, setup: RoundSetup, steps: readonly Step[], points: readonly Point[], random: Random, recorder: Recorder, seed: number): void {
  const deciding = points.filter(({ pending }) => pending.length > 0);
  if (deciding.length === 0) return;
  const point = random.pick(deciding);
  // 相手だけが応答を待つ点は相手の手次第で局がさらに進みうるので、自分の決定点でのみ比べる。
  const viewer = random.pick(point.pending);
  const view = point.views[viewer]!;
  const opponents = PLAYERS.filter((player) => player !== viewer);
  // リーチした相手の手を変えると、ほぼ常に宣言が非合法になり試行が捨てられる。
  const swapped = opponents.filter((player) => random.next() < (view.players[player].riichi.status === "none" ? 0.8 : 0.1));
  const hidden = swapped.flatMap((player) => point.held[player]!);
  if (hidden.length === 0) return;
  const wall = permute(setup.wall, [...hidden, ...unseenPositions(point.views)], random);
  const prefix = steps.slice(0, point.stepCount);
  const outcome = replayPublicly(core, { ...setup, wall }, prefix, points, viewer);
  if (outcome.type === "diverged") { recorder.cover("相手の手の交換: 捨てた試行"); return; }
  recorder.cover("相手の手の交換: 有効な試行");
  const reproduction = { seed, viewer, setup, changedWall: wall, steps: describeSteps(prefix) };
  if (outcome.type === "leaked") { recorder.fail("相手の手が行動可否に影響", outcome.message, reproduction); return; }
  const changed = normalizeView(core.viewFor(outcome.state, viewer));
  if (!isSame(view, changed)) recorder.fail("相手の手が視点に現れた", describeDifference(view, changed), reproduction);
}

function shuffleWall(core: AnyCore, setup: RoundSetup, steps: readonly Step[], points: readonly Point[], random: Random, recorder: Recorder, seed: number): void {
  const point = random.pick(points);
  const wall = permute(setup.wall, unseenPositions(point.views), random);
  const prefix = steps.slice(0, point.stepCount);
  const reproduction = { seed, setup, changedWall: wall, steps: describeSteps(prefix) };
  recorder.cover("牌山シャッフル: 試行");
  try {
    let { state } = core.createRound({ ...setup, wall });
    for (const { player, action } of prefix) ({ state } = core.applyAction(state, player, action));
    const views = viewsOf(core, state);
    if (!isSame(point.views, views)) recorder.fail("牌山が視点に現れた", describeDifference(point.views, views), reproduction);
  } catch (error) {
    recorder.fail("牌山が行動可否に影響", errorMessage(error), reproduction);
  }
}

export const hiddenInfo: Check = {
  id: "hiddenInfo",
  contractItems: "6",
  title: "隠し情報が視点にない",
  total: { full: 2000, quick: 60 },
  shardSize: { full: 25, quick: 6 },
  minimumCoverage: {
    "牌山シャッフル: 試行": { full: 1000, quick: 50 },
    "相手の手の交換: 有効な試行": { full: 1000, quick: 20 },
  },
  run([core], { seed, count }) {
    const recorder = new Recorder();
    for (let index = seed; index < seed + count; index++) {
      const random = createRandom(index);
      const setup = randomSetup(random);
      const steps: Step[] = [];
      try {
        const points = recordRound(core!, setup, random, steps);
        if (points.length > 0) {
          shuffleWall(core!, setup, steps, points, random, recorder, index);
          for (let trial = 0; trial < 3; trial++) swapOpponents(core!, setup, steps, points, random, recorder, index);
        }
      } catch (error) {
        recorder.fail(errorKind(error), errorMessage(error), { seed: index, setup, steps: describeSteps(steps) });
      }
      recorder.report.checked++;
    }
    return recorder.report;
  },
};

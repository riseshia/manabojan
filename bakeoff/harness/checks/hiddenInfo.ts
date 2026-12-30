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
  /** 각자가 지금 손에 든 패의 패산 위치 */
  held: number[][];
};

const range = (start: number, end: number) => Array.from({ length: Math.max(0, end - start) }, (_, offset) => start + offset);
const viewsOf = (core: AnyCore, state: unknown) => PLAYERS.map((player) => normalizeView(core.viewFor(state, player)));

function drawCounts(views: readonly PlayerView[]): { wall: number; rinshan: number } {
  const [view] = views;
  const claimed = views.find(({ respondingTo }) => respondingTo?.kind === "kakan")?.respondingTo?.seq;
  // 창깡을 기다리는 가깡은 후로에 보이지만 아직 영상패를 뽑지 않았다.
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
 * 손에서 나간 패의 위치를 지운다. 같은 이름의 패가 여럿이면 어느 것이 나갔는지 알 수 없지만,
 * 남은 쪽을 바꾸고 지운 쪽을 그대로 두면 같은 패를 낼 수 있으므로 아무거나 골라도 된다.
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
        // 새로 뽑은 패를 넣기 전에 앞선 버림을 반영해야 쯔모기리한 위치를 정확히 지운다.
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

/** 상대의 숨은 손이 바뀐 국에서 같은 공개 행동을 재현한다. */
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
      return { type: "leaked", message: `같은 공개 정보인데 ${player}의 행동이 거부됨: ${errorMessage(error)}` };
    }
  }
  passNewResponses(points[steps.length]!.pending);
  return { type: "reached", state };
}

function swapOpponents(core: AnyCore, setup: RoundSetup, steps: readonly Step[], points: readonly Point[], random: Random, recorder: Recorder, seed: number): void {
  const deciding = points.filter(({ pending }) => pending.length > 0);
  if (deciding.length === 0) return;
  const point = random.pick(deciding);
  // 상대만 응답을 기다리는 지점은 상대의 손에 따라 국이 더 나아갈 수 있어, 자기 결정 지점에서만 비교한다.
  const viewer = random.pick(point.pending);
  const view = point.views[viewer]!;
  const opponents = PLAYERS.filter((player) => player !== viewer);
  // 리치한 상대의 손을 바꾸면 거의 언제나 선언이 불법이 되어 시도가 버려진다.
  const swapped = opponents.filter((player) => random.next() < (view.players[player].riichi.status === "none" ? 0.8 : 0.1));
  const hidden = swapped.flatMap((player) => point.held[player]!);
  if (hidden.length === 0) return;
  const wall = permute(setup.wall, [...hidden, ...unseenPositions(point.views)], random);
  const prefix = steps.slice(0, point.stepCount);
  const outcome = replayPublicly(core, { ...setup, wall }, prefix, points, viewer);
  if (outcome.type === "diverged") { recorder.cover("상대 손 교체: 버린 시도"); return; }
  recorder.cover("상대 손 교체: 유효한 시도");
  const reproduction = { seed, viewer, setup, changedWall: wall, steps: describeSteps(prefix) };
  if (outcome.type === "leaked") { recorder.fail("상대 손이 행동 가능 여부에 영향", outcome.message, reproduction); return; }
  const changed = normalizeView(core.viewFor(outcome.state, viewer));
  if (!isSame(view, changed)) recorder.fail("상대 손이 시야에 드러남", describeDifference(view, changed), reproduction);
}

function shuffleWall(core: AnyCore, setup: RoundSetup, steps: readonly Step[], points: readonly Point[], random: Random, recorder: Recorder, seed: number): void {
  const point = random.pick(points);
  const wall = permute(setup.wall, unseenPositions(point.views), random);
  const prefix = steps.slice(0, point.stepCount);
  const reproduction = { seed, setup, changedWall: wall, steps: describeSteps(prefix) };
  recorder.cover("패산 섞기: 시도");
  try {
    let { state } = core.createRound({ ...setup, wall });
    for (const { player, action } of prefix) ({ state } = core.applyAction(state, player, action));
    const views = viewsOf(core, state);
    if (!isSame(point.views, views)) recorder.fail("패산이 시야에 드러남", describeDifference(point.views, views), reproduction);
  } catch (error) {
    recorder.fail("패산이 행동 가능 여부에 영향", errorMessage(error), reproduction);
  }
}

export const hiddenInfo: Check = {
  id: "hiddenInfo",
  contractItems: "6",
  title: "숨은 정보가 시야에 없음",
  total: { full: 2000, quick: 60 },
  shardSize: { full: 25, quick: 6 },
  minimumCoverage: {
    "패산 섞기: 시도": { full: 1000, quick: 50 },
    "상대 손 교체: 유효한 시도": { full: 1000, quick: 20 },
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

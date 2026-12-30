import type { Action, PendingDecision, PlayerIndex, PlayerView, RoundSetup, TileFace } from "../../contract/types.ts";
import { type CoreEvent, type RoundState, core } from "../index.ts";
import { PLAYERS, removeTiles, sortTiles } from "../tiles.ts";
import { type Random, createRandom, pick, randomSetup, shuffle } from "./random.ts";

export type Mode = "cpu" | "uniform" | "winFirst";
export type Step = { player: PlayerIndex; action: Action };
export type Snapshot = { state: RoundState; steps: Step[]; events: CoreEvent[] };

export function assert(condition: boolean, message: string): asserts condition {
  if (!condition) throw new Error(message);
}

function same(a: unknown, b: unknown): boolean {
  return JSON.stringify(a) === JSON.stringify(b);
}

function chooseAction(random: Random, mode: Mode, state: RoundState, { player, legal }: PendingDecision): Action {
  if (mode === "cpu") return core.simpleCpu(core.viewFor(state, player));
  const sorted = [...legal].sort((a, b) => (JSON.stringify(a) < JSON.stringify(b) ? -1 : 1));
  const win = sorted.find(({ type }) => type === "ron" || type === "tsumo");
  return mode === "winFirst" && win ? win : pick(random, sorted);
}

/** 국을 끝까지 두며 모든 결정 지점을 넘겨준다. 마지막 스냅샷은 끝난 국이다. */
export function* playRound(seed: number, mode: Mode, given?: RoundSetup): Generator<Snapshot> {
  const random = createRandom(seed);
  const setup = given ?? randomSetup(random);
  const started = core.createRound(setup);
  const steps: Step[] = [];
  const events = [...started.events];
  let { state } = started;
  yield { state, steps: [], events: [...events] };
  while (!core.resultOf(state)) {
    const decision = pick(random, core.pendingDecisions(state));
    const action = chooseAction(random, mode, state, decision);
    const next = core.applyAction(state, decision.player, action);
    state = next.state;
    steps.push({ player: decision.player, action });
    events.push(...next.events);
    assert(steps.length < 1000, "국이 끝나지 않는다");
    yield { state, steps: [...steps], events: [...events] };
  }
}

function viewsOf(state: RoundState): PlayerView[] {
  return PLAYERS.map((player) => core.viewFor(state, player));
}

export function checkConservation({ state }: Snapshot): void {
  const { wall } = state.setup;
  assert(same(sortTiles(core.auditTiles(state)), sortTiles(wall)), "패가 보존되지 않는다");
  const result = core.resultOf(state);
  assert((result === null) === core.pendingDecisions(state).length > 0, "결정도 결과도 없거나 둘 다 있다");
  if (!result) return;
  assert(result.scores.reduce((a, b) => a + b) + result.deposits * 1000 === 100000, "점수가 보존되지 않는다");
  assert(result.scores.every((score, i) => score === state.setup.scores[i]! + result.deltas[i]!), "증감이 어긋난다");
}

export function checkReplay({ state, events }: Snapshot): void {
  const replayed = core.replay(JSON.parse(JSON.stringify(events)) as CoreEvent[]);
  assert(same(replayed, state), "복원한 상태가 다르다");
  assert(same(viewsOf(replayed), viewsOf(state)), "복원한 시야가 다르다");
}

function deepFreeze<T>(value: T): T {
  if (typeof value === "object" && value !== null && !Object.isFrozen(value)) {
    Object.freeze(value);
    Object.values(value).forEach(deepFreeze);
  }
  return value;
}

export function checkPurity({ state }: Snapshot): void {
  deepFreeze(state);
  const before = JSON.stringify(state);
  for (const { player, legal } of core.pendingDecisions(state)) {
    const view = deepFreeze(core.viewFor(state, player));
    assert(same(core.simpleCpu(view), core.simpleCpu(view)), "CPU가 결정적이지 않다");
    const keys = legal.map((action) => JSON.stringify(action));
    assert(new Set(keys).size === keys.length, "같은 행동이 두 번 들어 있다");
    for (const action of legal) {
      assert(same(core.applyAction(state, player, action), core.applyAction(state, player, action)), "호출마다 다르다");
    }
  }
  for (const player of PLAYERS) {
    const isAsked = core.pendingDecisions(state).some((decision) => decision.player === player);
    const illegal: Action[] = [{ type: "discard", tile: "9x", tsumogiri: false, riichi: false }];
    if (!isAsked) illegal.push({ type: "pass" });
    for (const action of illegal) {
      let isThrown = false;
      try {
        core.applyAction(state, player, action);
      } catch {
        isThrown = true;
      }
      assert(isThrown, "불법 행동을 받아들였다");
    }
  }
  assert(JSON.stringify(state) === before, "입력이 바뀌었다");
}

function permutations<T>(items: readonly T[]): T[][] {
  if (items.length <= 1) return [[...items]];
  return items.flatMap((item, i) => permutations(items.filter((_, j) => j !== i)).map((rest) => [item, ...rest]));
}

/** 확인한 응답 묶음의 수를 돌려준다 */
export function checkResponseOrder(random: Random, { state }: Snapshot): number {
  const decisions = core.pendingDecisions(state);
  if (decisions.length < 2) return 0;
  const chosen = decisions.map(({ player, legal }): Step => ({ player, action: pick(random, legal) }));
  const outcomes = permutations(chosen).map((steps) =>
    JSON.stringify(steps.reduce((current, { player, action }) => core.applyAction(current, player, action).state, state)),
  );
  assert(new Set(outcomes).size === 1, "응답 순서에 따라 결과가 다르다");
  return 1;
}

function unseenPositions({ drawCount, kanCount, doraCount }: RoundState): number[] {
  return Array.from({ length: 136 }, (_, i) => i).filter(
    (i) => (i >= 52 + drawCount && i < 122) || (i >= 122 + kanCount && i < 126) || i >= 126 + doraCount,
  );
}

function shufflePositions(random: Random, wall: TileFace[], positions: number[]): TileFace[] {
  const shuffled = shuffle(random, positions);
  const result = [...wall];
  positions.forEach((position, i) => { result[position] = wall[shuffled[i]!]!; });
  return result;
}

/** 아직 나오지 않은 패를 섞어도 네 명의 시야가 같아야 한다 */
export function checkUnseenWall(random: Random, { state, steps }: Snapshot): void {
  const wall = shufflePositions(random, state.setup.wall, unseenPositions(state));
  const replayed = steps.reduce(
    (current, { player, action }) => core.applyAction(current, player, action).state,
    core.createRound({ ...state.setup, wall }).state,
  );
  assert(same(viewsOf(replayed), viewsOf(state)), "아직 나오지 않은 패가 시야에 새어 나온다");
}

/** 상대가 아직 손에 쥔 패의 패산 위치 */
function hiddenHandPositions({ state, events }: Snapshot, viewer: PlayerIndex): number[] {
  const { wall, roundNumber } = state.setup;
  const held = PLAYERS.map((player) => {
    const start = ((player - roundNumber + 5) % 4) * 13;
    return Array.from({ length: 13 }, (_, i) => start + i);
  });
  const release = (player: PlayerIndex, tiles: TileFace[]) => {
    for (const tile of tiles) held[player]!.splice(held[player]!.findIndex((position) => wall[position] === tile), 1);
  };
  let draws = 0;
  let kans = 0;
  for (const event of events) {
    if (event.type === "drawn") held[event.player]!.push(event.from === "wall" ? 52 + draws++ : 122 + kans++);
    if (event.type === "discarded" && event.tsumogiri) held[event.player]!.pop();
    if (event.type === "discarded" && !event.tsumogiri) release(event.player, [event.tile]);
    if (event.type === "kakanDeclared") release(event.player, [event.tile]);
    if (event.type === "called") release(event.player, removeTiles(event.meld.tiles, [event.meld.calledTile!]));
    if (event.type === "ankanDeclared") {
      release(event.player, state.players[event.player].melds.find(
        (meld) => meld.type === "ankan" && removeTiles(meld.tiles, []).every((tile) => sameKind(tile, event.kind)),
      )!.tiles);
    }
  }
  return PLAYERS.filter((player) => player !== viewer).flatMap((player) => held[player]!);
}

function sameKind(tile: TileFace, kind: number): boolean {
  const rank = tile[0] === "0" ? 5 : Number(tile[0]);
  return "mpsz".indexOf(tile[1]!) * 9 + rank - 1 === kind;
}

function publicSteps({ events }: Snapshot): Step[] {
  return events.flatMap((event): Step[] => {
    switch (event.type) {
      case "discarded": {
        const { player, tile, tsumogiri, riichi } = event;
        return [{ player, action: { type: "discard", tile, tsumogiri, riichi } }];
      }
      case "ankanDeclared":
        return [{ player: event.player, action: { type: "ankan", kind: event.kind } }];
      case "kakanDeclared":
        return [{ player: event.player, action: { type: "kakan", tile: event.tile } }];
      case "called": {
        const { type, tiles, calledTile } = event.meld;
        const action = type === "minkan" ? { type } : { type, use: removeTiles(tiles, [calledTile!]) };
        return [{ player: event.player, action: action as Action }];
      }
      default:
        return [];
    }
  });
}

function passUntil(state: RoundState, isReached: (state: RoundState) => boolean): RoundState | null {
  let current = state;
  while (!isReached(current)) {
    const decision = core.pendingDecisions(current).find(({ legal }) => legal.some(({ type }) => type === "pass"));
    if (!decision) return null;
    current = core.applyAction(current, decision.player, { type: "pass" }).state;
  }
  return current;
}

/** 상대의 숨은 손패까지 바꿔도 보는 사람의 시야가 같아야 한다. 진행이 달라진 시도는 false */
export function checkHiddenHands(random: Random, snapshot: Snapshot, viewer: PlayerIndex): boolean {
  const { state } = snapshot;
  const positions = [...hiddenHandPositions(snapshot, viewer), ...unseenPositions(state)];
  // 전부 섞으면 공개 행동이 거의 불법이 되므로 몇 장만 바꾼다.
  const moved = shuffle(random, positions).slice(0, 2 + Math.floor(random() * 10));
  const wall = shufflePositions(random, state.setup.wall, moved);
  let current: RoundState | null = core.createRound({ ...state.setup, wall }).state;
  for (const { player, action } of publicSteps(snapshot)) {
    const isLegal = (candidate: RoundState) =>
      core.pendingDecisions(candidate).some((d) => d.player === player && d.legal.some((legal) => same(legal, action)));
    current = passUntil(current, isLegal);
    if (!current) return false;
    current = core.applyAction(current, player, action).state;
  }
  const expected = core.viewFor(state, viewer);
  current = passUntil(current, (candidate) => core.viewFor(candidate, viewer).decisionId === expected.decisionId);
  if (!current) return false;
  assert(same(core.viewFor(current, viewer), expected), `상대의 손패가 시야에 새어 나온다: ${viewer}`);
  return true;
}

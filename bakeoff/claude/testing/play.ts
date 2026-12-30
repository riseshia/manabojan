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

/** 局を最後まで打ち、すべての決定点を渡す。最後のスナップショットは終了した局。 */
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
    assert(steps.length < 1000, "局が終わらない");
    yield { state, steps: [...steps], events: [...events] };
  }
}

function viewsOf(state: RoundState): PlayerView[] {
  return PLAYERS.map((player) => core.viewFor(state, player));
}

export function checkConservation({ state }: Snapshot): void {
  const { wall } = state.setup;
  assert(same(sortTiles(core.auditTiles(state)), sortTiles(wall)), "牌が保存されていない");
  const result = core.resultOf(state);
  assert((result === null) === core.pendingDecisions(state).length > 0, "決定も結果もないか、両方ある");
  if (!result) return;
  assert(result.scores.reduce((a, b) => a + b) + result.deposits * 1000 === 100000, "点数が保存されていない");
  assert(result.scores.every((score, i) => score === state.setup.scores[i]! + result.deltas[i]!), "増減が合わない");
}

export function checkReplay({ state, events }: Snapshot): void {
  const replayed = core.replay(JSON.parse(JSON.stringify(events)) as CoreEvent[]);
  assert(same(replayed, state), "復元した状態が違う");
  assert(same(viewsOf(replayed), viewsOf(state)), "復元した視点が違う");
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
    assert(same(core.simpleCpu(view), core.simpleCpu(view)), "CPUが決定的でない");
    const keys = legal.map((action) => JSON.stringify(action));
    assert(new Set(keys).size === keys.length, "同じ行動が二度含まれる");
    for (const action of legal) {
      assert(same(core.applyAction(state, player, action), core.applyAction(state, player, action)), "呼び出しごとに違う");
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
      assert(isThrown, "非合法な行動を受け入れた");
    }
  }
  assert(JSON.stringify(state) === before, "入力が変わった");
}

function permutations<T>(items: readonly T[]): T[][] {
  if (items.length <= 1) return [[...items]];
  return items.flatMap((item, i) => permutations(items.filter((_, j) => j !== i)).map((rest) => [item, ...rest]));
}

/** 確認した応答の組の数を返す */
export function checkResponseOrder(random: Random, { state }: Snapshot): number {
  const decisions = core.pendingDecisions(state);
  if (decisions.length < 2) return 0;
  const chosen = decisions.map(({ player, legal }): Step => ({ player, action: pick(random, legal) }));
  const outcomes = permutations(chosen).map((steps) =>
    JSON.stringify(steps.reduce((current, { player, action }) => core.applyAction(current, player, action).state, state)),
  );
  assert(new Set(outcomes).size === 1, "応答順で結果が違う");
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

/** まだ出ていない牌を混ぜても四人の視点は同じでなければならない */
export function checkUnseenWall(random: Random, { state, steps }: Snapshot): void {
  const wall = shufflePositions(random, state.setup.wall, unseenPositions(state));
  const replayed = steps.reduce(
    (current, { player, action }) => core.applyAction(current, player, action).state,
    core.createRound({ ...state.setup, wall }).state,
  );
  assert(same(viewsOf(replayed), viewsOf(state)), "まだ出ていない牌が視点に漏れている");
}

/** 相手がまだ手に持つ牌の牌山上の位置 */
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

/** 相手の伏せた手牌まで変えても、見る人の視点は同じでなければならない。進行が変わった試行はfalse */
export function checkHiddenHands(random: Random, snapshot: Snapshot, viewer: PlayerIndex): boolean {
  const { state } = snapshot;
  const positions = [...hiddenHandPositions(snapshot, viewer), ...unseenPositions(state)];
  // 全部混ぜると公開行動がほぼ非合法になるので数枚だけ変える。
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
  assert(same(core.viewFor(current, viewer), expected), `相手の手牌が視点に漏れている: ${viewer}`);
  return true;
}

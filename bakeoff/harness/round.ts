import type { Action, CoreApi, PendingDecision, PlayerIndex, PlayerView, RoundResult, RoundSetup, TileFace } from "../contract/types.ts";
import { canonical, sortActions, sortPending } from "./compare.ts";
import type { Random } from "./random.ts";
import { DEAL_END, FULL_SET, kindOf } from "./tiles.ts";

export type AnyCore = CoreApi<unknown, unknown>;
export type Step = { player: PlayerIndex; action: Action };
export type Policy = "uniform" | "winFirst";
export const PLAYERS = [0, 1, 2, 3] as const;
/** ツモ70回と応答を全部足しても遠く及ばない数。終わらない実装を止めるための値。 */
export const MAX_STEPS = 1000;

/** 似た牌が一人に集まるようにし、均等に混ぜた牌山では稀なカン、複数ロン、染め手が出るようにする。 */
function clusteredWall(random: Random): TileFace[] {
  const spread = random.pick([4, 8, 14]);
  const clustered = FULL_SET
    .map((face) => ({ face, order: kindOf(face) + random.next() * spread }))
    .sort((a, b) => a.order - b.order)
    .map(({ face }) => face);
  const start = random.int(clustered.length - DEAL_END);
  const rest = [...clustered.slice(0, start), ...clustered.slice(start + DEAL_END)];
  return [...clustered.slice(start, start + DEAL_END), ...random.shuffle(rest)];
}

export function randomSetup(random: Random): RoundSetup {
  const deposits = random.pick([0, 0, 0, 1, 2]);
  const scores: RoundSetup["scores"] = [25000, 25000, 25000, 25000];
  scores[0] -= deposits * 1000;
  for (let transfer = 0; transfer < 6; transfer++) {
    const from = random.pick(PLAYERS);
    const amount = Math.min(scores[from], random.int(120) * 100);
    scores[from] -= amount;
    scores[random.pick(PLAYERS)] += amount;
  }
  return {
    wall: random.next() < 0.3 ? clusteredWall(random) : random.shuffle(FULL_SET),
    roundWind: random.pick([0, 0, 0, 1] as const),
    roundNumber: random.pick([1, 2, 3, 4] as const),
    honba: random.pick([0, 0, 1, 2, 3]),
    deposits,
    scores,
  };
}

export function chooseAction(core: AnyCore, state: unknown, decision: PendingDecision, random: Random, policy: Policy): Action {
  const legal = sortActions(decision.legal);
  if (policy === "uniform") return random.pick(legal);
  const win = legal.find(({ type }) => type === "tsumo" || type === "ron");
  if (win) return random.next() < 0.9 ? win : random.pick(legal);
  if (random.next() < 0.1) return random.pick(legal);
  const pass = legal.find(({ type }) => type === "pass");
  if (pass) return random.next() < 0.5 ? pass : random.pick(legal);
  const kans = legal.filter(({ type }) => type === "ankan" || type === "kakan");
  if (kans.length > 0 && random.next() < 0.7) return random.pick(kans);
  const riichi = legal.filter((action) => action.type === "discard" && action.riichi);
  if (riichi.length > 0 && random.next() < 0.8) return random.pick(riichi);
  return closestToWin(core, state, decision.player, legal, random);
}

/** 一様に選ぶと和了とリーチがほとんど出ない。対象のshantenが誤っていても進行の偏りが変わるだけで、判定には使わない。 */
function closestToWin(core: AnyCore, state: unknown, player: PlayerIndex, legal: readonly Action[], random: Random): Action {
  const { hand, drawn } = core.viewFor(state, player);
  const tiles = [...hand.concealed, ...(drawn ? [drawn.tile] : [])];
  const discards = legal.flatMap((action) => {
    if (action.type !== "discard" || action.riichi) return [];
    const index = tiles.indexOf(action.tile);
    const concealed = tiles.filter((_, other) => other !== index);
    return [{ action, shanten: core.shanten({ concealed, melds: hand.melds }).min }];
  });
  if (discards.length === 0) return random.pick(legal);
  const best = Math.min(...discards.map(({ shanten }) => shanten));
  return random.pick(discards.filter(({ shanten }) => shanten === best)).action;
}

export function firstPending(core: AnyCore, state: unknown): PendingDecision {
  const pending = sortPending(core.pendingDecisions(state));
  if (pending.length === 0) throw new Error("局が終わっていないのに決定がない");
  return pending[0]!;
}

export function isFinished(core: AnyCore, state: unknown): boolean {
  return core.resultOf(state) !== null;
}

export type Snapshot = {
  pending: PendingDecision[];
  views: PlayerView[];
  result: ReturnType<AnyCore["resultOf"]>;
};

export function normalizeView(view: PlayerView): PlayerView {
  return { ...view, legalActions: sortActions(view.legalActions) };
}

/** 順序に意味のない配列を整列する。 */
export function normalizeResult(result: RoundResult | null): RoundResult | null {
  if (result?.outcome.type !== "win") return result;
  const byContent = (a: unknown, b: unknown) => (canonical(a) < canonical(b) ? -1 : 1);
  const wins = result.outcome.wins.map((win) => ({
    ...win,
    value: { ...win.value, yaku: [...win.value.yaku].sort(byContent), fuItems: [...win.value.fuItems].sort(byContent) },
  }));
  return { ...result, outcome: { type: "win", wins } };
}

export function snapshotOf(core: AnyCore, state: unknown): Snapshot {
  return {
    pending: sortPending(core.pendingDecisions(state)),
    views: PLAYERS.map((player) => normalizeView(core.viewFor(state, player))),
    result: normalizeResult(core.resultOf(state)),
  };
}

export type RoundVisitor = {
  onState?(state: unknown, steps: readonly Step[], events: readonly unknown[]): void;
};

/** 失敗を再現できるよう、例外が出てもそこまでの行動がstepsに残る。 */
export function playRandomRound(
  core: AnyCore,
  setup: RoundSetup,
  random: Random,
  policy: Policy,
  steps: Step[],
  visitor: RoundVisitor = {},
): unknown {
  const created = core.createRound(setup);
  let { state } = created;
  const events = [...created.events];
  visitor.onState?.(state, steps, events);
  while (!isFinished(core, state)) {
    if (steps.length >= MAX_STEPS) throw new Error(`${MAX_STEPS}回の行動後も終わらない`);
    const decision = firstPending(core, state);
    const { player } = decision;
    const action = chooseAction(core, state, decision, random, policy);
    steps.push({ player, action });
    const applied = core.applyAction(state, player, action);
    state = applied.state;
    events.push(...applied.events);
    visitor.onState?.(state, steps, events);
  }
  return state;
}

export function describeSteps(steps: readonly Step[]): string[] {
  return steps.map(({ player, action }) => `${player}:${canonical(action)}`);
}

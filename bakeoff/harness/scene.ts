import type { Action, PlayerIndex, PlayerView, RoundResult, RoundSetup, TileFace } from "../contract/types.ts";
import { canonical, isSame } from "./compare.ts";
import type { AnyCore } from "./round.ts";
import type { WallPlan } from "./tiles.ts";
import { buildWall, DEFAULT_SETUP } from "./tiles.ts";

export class ExpectationError extends Error {}

export function expectEqual(actual: unknown, expected: unknown, label: string): void {
  if (!isSame(actual, expected)) throw new ExpectationError(`${label}: ${canonical(actual)} (期待: ${canonical(expected)})`);
}

type DiscardOptions = { riichi?: boolean; tsumogiri?: boolean };

/** 配牌とツモを決めた局を一手ずつ進める。指示のない応答はすべて見送る。 */
export class Scene {
  readonly core: AnyCore;
  #state: unknown;

  constructor(core: AnyCore, plan: WallPlan, overrides: Partial<Omit<RoundSetup, "wall">> = {}) {
    this.core = core;
    this.#state = core.createRound({ ...DEFAULT_SETUP, ...overrides, wall: buildWall(plan) }).state;
  }

  legal(player: PlayerIndex): readonly Action[] {
    return this.core.pendingDecisions(this.#state).find((decision) => decision.player === player)?.legal ?? [];
  }
  can(player: PlayerIndex, type: Action["type"]): boolean {
    return this.legal(player).some((action) => action.type === type);
  }
  canRiichi(player: PlayerIndex): boolean {
    return this.legal(player).some((action) => action.type === "discard" && action.riichi);
  }
  view(player: PlayerIndex): PlayerView {
    return this.core.viewFor(this.#state, player);
  }
  result(): RoundResult {
    const result = this.core.resultOf(this.#state);
    if (!result) throw new ExpectationError("局が終わらない");
    return result;
  }
  isFinished(): boolean {
    return this.core.resultOf(this.#state) !== null;
  }
  deciders(): PlayerIndex[] {
    return this.core.pendingDecisions(this.#state).map(({ player }) => player).sort();
  }

  act(player: PlayerIndex, action: Action): this {
    if (!this.legal(player).some((legal) => isSame(legal, action))) {
      throw new ExpectationError(`${player}の${canonical(action)}が一覧にない: ${canonical(this.legal(player))}`);
    }
    this.#state = this.core.applyAction(this.#state, player, action).state;
    return this;
  }
  passAll(): this {
    for (;;) {
      const waiting = this.core.pendingDecisions(this.#state).find(({ legal }) => legal.some(({ type }) => type === "pass"));
      if (!waiting) return this;
      this.act(waiting.player, { type: "pass" });
    }
  }
  discard(player: PlayerIndex, tile: TileFace, { riichi = false, tsumogiri = false }: DiscardOptions = {}): this {
    this.passAll();
    return this.act(player, { type: "discard", tile, tsumogiri, riichi });
  }
  /** 手番ごとに引いた牌をそのまま切りながらturns回進める。 */
  idle(turns = 1): this {
    for (let turn = 0; turn < turns; turn++) {
      this.passAll();
      if (this.isFinished()) return this;
      const [player] = this.deciders();
      const drawn = this.view(player!).drawn;
      if (!drawn) throw new ExpectationError(`${player}に引いた牌がない`);
      this.discard(player!, drawn.tile, { tsumogiri: true });
    }
    return this;
  }
  /** 最後の打牌への応答まで済ませる。 */
  idleToEnd(): this {
    while (!this.isFinished()) this.idle();
    return this;
  }
}

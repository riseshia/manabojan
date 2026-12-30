import type { Action, PlayerIndex, PlayerView, RoundResult, RoundSetup, TileFace } from "../contract/types.ts";
import { canonical, isSame } from "./compare.ts";
import type { AnyCore } from "./round.ts";
import type { WallPlan } from "./tiles.ts";
import { buildWall, DEFAULT_SETUP } from "./tiles.ts";

export class ExpectationError extends Error {}

export function expectEqual(actual: unknown, expected: unknown, label: string): void {
  if (!isSame(actual, expected)) throw new ExpectationError(`${label}: ${canonical(actual)} (기대: ${canonical(expected)})`);
}

type DiscardOptions = { riichi?: boolean; tsumogiri?: boolean };

/** 배패와 쯔모를 정해 둔 국을 한 수씩 진행한다. 지시하지 않은 응답은 모두 넘긴다. */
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
    if (!result) throw new ExpectationError("국이 끝나지 않음");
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
      throw new ExpectationError(`${player}의 ${canonical(action)}가 목록에 없음: ${canonical(this.legal(player))}`);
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
  /** 차례마다 뽑은 패를 그대로 버리며 turns번 진행한다. */
  idle(turns = 1): this {
    for (let turn = 0; turn < turns; turn++) {
      this.passAll();
      if (this.isFinished()) return this;
      const [player] = this.deciders();
      const drawn = this.view(player!).drawn;
      if (!drawn) throw new ExpectationError(`${player}에게 뽑은 패가 없음`);
      this.discard(player!, drawn.tile, { tsumogiri: true });
    }
    return this;
  }
  /** 마지막 버림에 대한 응답까지 넘긴다. */
  idleToEnd(): this {
    while (!this.isFinished()) this.idle();
    return this;
  }
}

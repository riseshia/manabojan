import type { Action, PlayerIndex, PlayerView, RoundResult, RoundSetup, TileFace } from "../../contract/types.ts";
import { type RoundState, core } from "../index.ts";
import { planWall, setup } from "./tiles.ts";

type Responses = Partial<Record<PlayerIndex, Action>>;

/** 지정한 패산으로 한 국을 손으로 두는 테스트용 탁자. 따로 적지 않은 응답은 모두 패스한다. */
export class Table {
  state: RoundState;

  constructor(plan: Parameters<typeof planWall>[0], change: Partial<RoundSetup> = {}) {
    this.state = core.createRound(setup(planWall(plan), change)).state;
  }

  act(player: PlayerIndex, action: Action): this {
    this.state = core.applyAction(this.state, player, action).state;
    return this;
  }

  discard(player: PlayerIndex, tile: TileFace, responses: Responses = {}, isRiichi = false): this {
    const tsumogiri = this.view(player).drawn?.tile === tile;
    return this.act(player, { type: "discard", tile, tsumogiri, riichi: isRiichi }).respond(responses);
  }

  riichi(player: PlayerIndex, tile: TileFace, responses: Responses = {}): this {
    return this.discard(player, tile, responses, true);
  }

  respond(responses: Responses = {}): this {
    while (this.isResponding()) {
      const { player } = core.pendingDecisions(this.state)[0]!;
      this.act(player, responses[player] ?? { type: "pass" });
    }
    return this;
  }

  tsumogiri(times = 1): this {
    for (let i = 0; i < times; i++) {
      const { player } = core.pendingDecisions(this.state)[0]!;
      this.discard(player, this.view(player).drawn!.tile);
    }
    return this;
  }

  isResponding(): boolean {
    const [decision] = core.pendingDecisions(this.state);
    return decision !== undefined && this.view(decision.player).respondingTo !== null;
  }

  turn(): PlayerIndex | undefined {
    return this.isResponding() ? undefined : core.pendingDecisions(this.state)[0]?.player;
  }

  view(player: PlayerIndex): PlayerView {
    return core.viewFor(this.state, player);
  }

  legal(player: PlayerIndex, type?: Action["type"]): Action[] {
    return this.view(player).legalActions.filter((action) => type === undefined || action.type === type);
  }

  get result(): RoundResult | null {
    return core.resultOf(this.state);
  }
}

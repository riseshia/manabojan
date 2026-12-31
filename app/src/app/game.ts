import { core } from "@core";
import type { Action, PlayerIndex, TileFace } from "@contract";
import type { Move } from "../history/record";
import { FIRST_ROUND, type RoundStart } from "../match/match";
import { shuffledWall } from "../match/wall";
import { sceneOf, type Hands, type Reveals, type Identity } from "./scene";

const randomSeat = () => Math.floor(Math.random() * 4) as PlayerIndex;

export function newGame(start: RoundStart = FIRST_ROUND, me: PlayerIndex = randomSeat()) {
  return frame(
    core.createRound({ ...start, wall: shuffledWall(Math.random) }).state,
    me,
    { keys: Array.from({ length: 136 }, () => crypto.randomUUID()) },
    {},
  );
}

/** 打ち終えた局や、途中の局をそのまま開く */
export const openGame = (state: Parameters<typeof frame>[0], me: PlayerIndex) => frame(state, me, { keys: Array.from({ length: 136 }, (_, i) => `open-${i}`) }, {});

function frame(
  state: ReturnType<typeof core.createRound>["state"],
  me: PlayerIndex,
  identity: Identity,
  added: Record<number, TileFace>,
  /** ここまでに全員が選んだ行動 */
  moves: Move[] = [],
) {
  const view = core.viewFor(state, me);
  const result = core.resultOf(state);
  const outcome = result?.outcome;
  const reveals: Reveals = {};
  for (const player of [0, 1, 2, 3] as const) {
    if (player === me) continue;
    const win = outcome?.type === "win" && outcome.wins.find((w) => w.winner === player);
    if (win || (outcome?.type === "exhaustive" && outcome.tenpai[player])) {
      const hand = core.viewFor(state, player).hand.concealed;
      reveals[player] = { hand, drawn: win && win.from === null ? win.tile : undefined };
    }
  }
  const scene = sceneOf(view, result ? reveals : undefined, added, identity);
  /** 振り返りで開く、いまの全員の手牌 */
  const handsNow = (): Hands => ([0, 1, 2, 3] as const).map((player) => core.viewFor(state, player).hand.concealed);
  function play(action?: Action, selected?: string) {
    let next = state;
    const played = [...moves];
    function apply(player: PlayerIndex, action: Action) {
      played.push({ player, action });
      next = core.applyAction(next, player, action).state;
    }
    if (action) apply(me, action);
    // Resolve simultaneous CPU reactions together so passes don't add visible delays.
    while (!core.resultOf(next)) {
      const pending = core.pendingDecisions(next);
      if (pending.some((d) => d.player === me)) break;
      const player = pending[0]!.player;
      const cpu = core.viewFor(next, player);
      if (!cpu.respondingTo && (action || next !== state)) break;
      apply(player, core.simpleCpu(cpu));
    }
    const additions = { ...added };
    core.viewFor(next, me).players.forEach((p, i) =>
      p.melds.forEach((m, j) => {
        if (m.seq === null || additions[m.seq]) return;
        const tiles = [...m.tiles];
        for (const tile of view.players[i as PlayerIndex].melds[j]!.tiles)
          tiles.splice(tiles.indexOf(tile), 1);
        additions[m.seq] = tiles[0]!;
      }),
    );
    return frame(next, me, { keys: identity.keys, previous: scene, selected }, additions, played);
  }
  return { view, result, scene, previous: identity.previous, handsNow, log: { wall: state.setup.wall, moves }, play };
}

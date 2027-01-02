import { core } from "@core";
import type { Action, PlayerIndex, PlayerView, TileFace } from "@contract";
import { type Opponents, opponentsOf, castFor, type CharacterId } from "../cpu/characters";
import type { Move, RoundLog } from "../history/record";
import { FIRST_ROUND, type RoundStart } from "../match/match";
import { shuffledWall } from "../match/wall";
import { REPLAY_KEYS, sceneOf, type Hands, type Reveals, type Identity } from "./scene";

const randomSeat = () => Math.floor(Math.random() * 4) as PlayerIndex;

export function newGame(start: RoundStart = FIRST_ROUND, me: PlayerIndex = randomSeat(), opponents: Opponents = opponentsOf(castFor(me))) {
  return frame(
    core.createRound({ ...start, wall: shuffledWall(Math.random) }).state,
    me,
    opponents,
    Math.floor(Math.random() * 2 ** 32),
    { keys: Array.from({ length: 136 }, () => crypto.randomUUID()) },
    {},
  );
}

/** 打ち終えた局や、途中の局をそのまま開く */
export const openGame = (state: Parameters<typeof frame>[0], me: PlayerIndex, opponents?: Opponents) => frame(state, me, opponents, 0, { keys: Array.from({ length: 136 }, (_, i) => `open-${i}`) }, {});

/** 記録の途中の番から、続きを打てるようにする。見ていた振り返りの卓から牌が動かないよう、同じkeyを使う */
export function resumeGame(start: RoundStart, { wall, moves, seed = 0 }: RoundLog, me: PlayerIndex, opponents: Opponents) {
  let { state } = core.createRound({ ...start, wall });
  let added: Record<number, TileFace> = {};
  for (const { player, action } of moves) {
    const before = core.viewFor(state, me);
    state = core.applyAction(state, player, action).state;
    added = withAdded(added, before, core.viewFor(state, me));
  }
  return frame(state, me, opponents, seed, { keys: REPLAY_KEYS }, added, moves);
}

/** カカンで足した牌を、副露のseqごとに覚える */
function withAdded(added: Record<number, TileFace>, before: PlayerView, after: PlayerView) {
  const additions = { ...added };
  after.players.forEach((p, i) =>
    p.melds.forEach((m, j) => {
      if (m.seq === null || additions[m.seq]) return;
      const tiles = [...m.tiles];
      for (const tile of before.players[i as PlayerIndex].melds[j]!.tiles)
        tiles.splice(tiles.indexOf(tile), 1);
      additions[m.seq] = tiles[0]!;
    }),
  );
  return additions;
}

function frame(
  state: ReturnType<typeof core.createRound>["state"],
  me: PlayerIndex,
  /** 名前の残っていない古い記録ではundefined */
  opponents: Opponents | undefined,
  /** 一局のあいだ変わらない、CPUの見落としの種 */
  seed: number,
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
  const pending = result ? [] : core.pendingDecisions(state);
  /** 答えを待っているCPU。その席から見えるものだけを渡す。自分も決める番なら、先に自分が決める */
  const asked = !opponents || pending.some(({ player }) => player === me) ? []
    : pending.map(({ player }) => ({ character: opponents[player]!.id as CharacterId, view: core.viewFor(state, player), seed: seed + player }));
  const play = (action: Action, selected?: string) => next([{ player: me, action }], selected);
  /** answersはaskedと同じ順。同じ打牌への答えはまとめて進めるので、順番に見えることはない */
  const advance = (answers: Action[]) => next(answers.map((action, index) => ({ player: asked[index]!.view.me, action })));
  function next(played: Move[], selected?: string) {
    const after = played.reduce((before, { player, action }) => core.applyAction(before, player, action).state, state);
    const additions = withAdded(added, view, core.viewFor(after, me));
    return frame(after, me, opponents, seed, { keys: identity.keys, previous: scene, selected }, additions, [...moves, ...played]);
  }
  return { view, result, scene, previous: identity.previous, handsNow, opponents, log: { wall: state.setup.wall, moves, seed }, asked, play, advance };
}

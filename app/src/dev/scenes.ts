import { core } from "@core";
import type { Action, PlayerIndex, PlayerView } from "@contract";
import { positionView } from "../advisor/testing/position";
import { randomFrom } from "../advisor/testing/rounds";
import type { Opened } from "../app/App";
import { openGame } from "../app/game";
import { sceneOf } from "../app/scene";
import { decisionsOf, type Move, restoreMatch, type RestoredMatch, type SavedMatch, withRound } from "../history/record";
import { castFor, type Opponents, opponentsOf } from "../cpu/characters";
import { FIRST_ROUND, type MatchMode, type RoundStart } from "../match/match";
import { shuffledWall } from "../match/wall";

/** Cキーで写したJSONのうち、場面を開くのに使うところ */
export type Copied = {
  mode?: MatchMode;
  view: PlayerView;
  isReplay?: boolean;
  opponents?: Opponents;
  /** 解説で見ていた行動 */
  looking?: { kind: NonNullable<NonNullable<Opened["kept"]>["viewed"]>["kind"]; actions: Action[] } | null;
};
export type Options = { isAnswerOn?: boolean; isBasisOpen: boolean };

const KEYS = Array.from({ length: 136 }, (_, i) => `scene-${i}`);

/** 自分に見える情報だけでは続きを打てないので、何をしても同じ場面のままにする */
export function openCopied({ view, isReplay, looking, opponents }: Copied, { isAnswerOn, isBasisOpen }: Options): Opened {
  const scene = sceneOf(view, undefined, {}, { keys: KEYS });
  const game: Opened["game"] = { view, scene, result: null, previous: undefined, handsNow: () => [], opponents, log: { wall: [], moves: [], seed: 0 }, asked: [], play: () => game, advance: () => game };
  const [action = view.legalActions[0]!] = looking?.actions ?? [];
  const { roundWind, roundNumber, honba, deposits, scores } = view;
  const start = { roundWind, roundNumber, honba, deposits, scores };
  const round = { start, decisions: isReplay ? [{ view, action, hands: [[], [], [], []] }] : [] };
  const replayed = isReplay ? { round, index: 0 } : null;
  const { hand, drawn } = scene.seats.me;
  const key = action.type !== "discard" ? null : (action.tsumogiri ? drawn : hand.find(({ face }) => face === action.tile))?.key ?? null;
  const viewed = looking ? { ...looking, key } : null;
  return {
    game, round, replayed, isAnswerOn,
    kept: { turn: replayed ?? view, isChoosingRiichi: false, selected: null, viewed, pinned: null, card: { isBasisOpen, scrolls: [], term: -1 } },
  };
}

const tsumogiri = (tile: string): Action => ({ type: "discard", tile, tsumogiri: true, riichi: false });
const RIVERS: [string, string, string, string] = ["1z9m5p3m*", "9s2z8p6s*", "4z1s7m", "3z9p1m2s*"];

const VIEWS: Record<string, () => PlayerView> = {
  /** 普通の番 */
  turn: () => positionView({ rivers: ["1z9s", "4z", "3z", "2z"], hand: "2468m1357p4568s5z3m", me: "南", dora: "4p" }),
  call: () => positionView({ rivers: ["1z9s7z", "4z1m", "3z", "2z"], hand: "1234m59p34678s77z", me: "南", dora: "4p", respondTo: "東" }),
  threeRiichi: () => positionView({ rivers: RIVERS, hand: "2468m1357p4568s5z3m", me: "西", dora: "7z" }),
  /** リーチ中に、ツモかツモ切りかを選ぶ番 */
  riichi: () => ({ ...positionView({ rivers: RIVERS, hand: "123456m345p7899s6s", me: "東", dora: "4p" }), legalActions: [tsumogiri("6s"), { type: "tsumo" }] }),
  /** 雀頭のない手で1pをツモった番 */
  headless: () => positionView({ rivers: ["1z9s", "4z", "3z", "2z"], hand: "34457m126779p458s", me: "南", dora: "4p", drawn: "1p" }),
  /** 4枚目の7mをツモっても、待ちが変わるので暗槓できない。ツモ切りしかない番 */
  noKan: () => ({ ...positionView({ rivers: ["1z9m5p3m*", "9s2z8p6s", "4z1s8m", "3z9p1m2s"], hand: "55666777m33p333s7m", me: "東", dora: "4p" }), legalActions: [tsumogiri("7m")] }),
};
export const SCENE_NAMES = [...Object.keys(VIEWS), "result", "replay", "history", "rounds"];
export const viewOf = (name: string) => VIEWS[name]?.();

type Played = { state: Parameters<typeof openGame>[0]; moves: Move[] };
function playRound(start: RoundStart, random: () => number): Played {
  const moves: Move[] = [];
  let { state } = core.createRound({ ...start, wall: shuffledWall(random) });
  while (!core.resultOf(state)) {
    const { player } = core.pendingDecisions(state)[0]!;
    const action = core.simpleCpu(core.viewFor(state, player));
    moves.push({ player, action });
    state = core.applyAction(state, player, action).state;
  }
  return { state, moves };
}

/** 四人とも単純なCPUが打った対局。履歴に残るのと同じ形にする */
export function playedMatch(seed: number, mode: MatchMode, { me = 0, roundLimit = Infinity, opponents }: { me?: PlayerIndex; roundLimit?: number; opponents?: Opponents } = {}): SavedMatch {
  const random = randomFrom(seed);
  let match: SavedMatch = { version: 1, startedAt: Date.UTC(2026, 11, 1 + seed, 12), mode, me, rounds: [], ...(opponents && { opponents }) };
  for (let start: RoundStart | null = FIRST_ROUND; start && match.rounds.length < roundLimit; ) {
    const { state, moves } = playRound(start, random);
    match = withRound(match, { wall: state.setup.wall, moves }, core.resultOf(state)!.scores);
    const { step }: RestoredMatch = restoreMatch(match)!;
    start = step.kind === "next" ? step.start : null;
  }
  return match;
}

const seatedWith = (me: PlayerIndex, seed: number) => opponentsOf(castFor(me, randomFrom(seed)));

/** 一番古い一件は、名前のない相手と打った記録 */
export function historyMatches(): SavedMatch[] {
  return Array.from({ length: 10 }, (_, i) => playedMatch(10 - i, i % 3 === 1 ? "single" : "east", { me: (i % 4) as PlayerIndex, roundLimit: i === 2 ? 2 : Infinity, opponents: i === 9 ? undefined : seatedWith((i % 4) as PlayerIndex, i) }));
}

/** 自分がアガった局の、結果か振り返り */
export function openPlayed(name: "result" | "replay", { isAnswerOn }: Options): Opened {
  for (let seed = 1; ; seed++) {
    const [played] = restoreMatch(playedMatch(seed, "single"))!.rounds;
    const { outcome } = played!.result;
    if (outcome.type !== "win" || outcome.wins[0]!.winner !== 0) continue;
    const round = decisionsOf(0, played!);
    return { game: openGame(played!.state, 0, seatedWith(0, 1)), round, saved: played!.saved, replayed: name === "replay" ? { round, index: Math.floor(round.decisions.length / 2) } : null, isAnswerOn };
  }
}

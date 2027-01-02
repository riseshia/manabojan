import { core } from "@core";
import type { Action, PlayerIndex, RoundResult, TileFace } from "@contract";
import { hasChoice } from "../app/choice";
import type { Round } from "../app/FinalStandings";
import type { Opponents } from "../cpu/characters";
import type { Hands } from "../app/scene";
import { FIRST_ROUND, MATCH_MODES, type MatchMode, type ModeStep, type RoundStart, stepAfter } from "../match/match";

export type Move = { player: PlayerIndex; action: Action };
/** 局を最初から再現するのに要るすべて */
export type RoundLog = { wall: TileFace[]; moves: Move[]; /** CPUの見落としの種。残していなかった古い記録にはない */ seed?: number };
type State = ReturnType<typeof core.createRound>["state"];

/** 保存する形を変えるときに上げる。違う版の記録は読まない */
export const RECORD_VERSION = 1;

/** 局の開始の条件は、前の局の結果から決まるので入れない。scoresは、再現した結果が元と同じかを確かめるためにある */
export type SavedRound = { wall: string; moves: string; scores: RoundResult["scores"]; seed?: number };
export type SavedMatch = {
  version: typeof RECORD_VERSION;
  /** 対局を始めた時刻。記録を見分ける番号も兼ねる */
  startedAt: number;
  mode: MatchMode;
  me: PlayerIndex;
  /** 終わった局だけ。途中でやめた東風戦では、最後の局まで続かない */
  rounds: SavedRound[];
  /** 名前のない相手と打った古い記録にはない */
  opponents?: Opponents;
};

export const newRecord = (mode: MatchMode, me: PlayerIndex, opponents?: Opponents): SavedMatch => ({ version: RECORD_VERSION, startedAt: Date.now(), mode, me, rounds: [], ...(opponents && { opponents }) });

export const withRound = (match: SavedMatch, { wall, moves, seed }: RoundLog, scores: RoundResult["scores"]): SavedMatch => ({
  ...match,
  rounds: [...match.rounds, { wall: wall.join(""), moves: moves.map(encode).join(" "), scores, seed }],
});

/** 「0d5mr」のように、席、行動の一文字、牌の順に並べる */
function encode({ player, action }: Move): string {
  return player + codeOf(action);
}

function codeOf(action: Action): string {
  switch (action.type) {
    case "discard": return `${action.tsumogiri ? "t" : "d"}${action.tile}${action.riichi ? "r" : ""}`;
    case "pon": return `p${action.use.join("")}`;
    case "chi": return `c${action.use.join("")}`;
    case "minkan": return "m";
    case "ankan": return `a${action.kind}`;
    case "kakan": return `k${action.tile}`;
    case "ron": return "l";
    case "tsumo": return "w";
    case "kyuushu": return "9";
    case "pass": return "x";
  }
}

function decode(code: string): Move {
  const rest = code.slice(2);
  const use = [rest.slice(0, 2), rest.slice(2)] as [TileFace, TileFace];
  const actions: Record<string, () => Action> = {
    d: () => ({ type: "discard", tile: rest.slice(0, 2), tsumogiri: false, riichi: rest.endsWith("r") }),
    t: () => ({ type: "discard", tile: rest.slice(0, 2), tsumogiri: true, riichi: rest.endsWith("r") }),
    p: () => ({ type: "pon", use }),
    c: () => ({ type: "chi", use }),
    m: () => ({ type: "minkan" }),
    a: () => ({ type: "ankan", kind: Number(rest) }),
    k: () => ({ type: "kakan", tile: rest }),
    l: () => ({ type: "ron" }),
    w: () => ({ type: "tsumo" }),
    9: () => ({ type: "kyuushu" }),
    x: () => ({ type: "pass" }),
  };
  return { player: Number(code[0]) as PlayerIndex, action: actions[code[1]!]!() };
}

const wallIn = ({ wall }: SavedRound): TileFace[] => wall.match(/../g)!;

function playBack(start: RoundStart, saved: SavedRound, onMove?: (state: State, move: Move) => void): State {
  let { state } = core.createRound({ ...start, wall: wallIn(saved) });
  for (const move of saved.moves.split(" ").map(decode)) {
    onMove?.(state, move);
    state = core.applyAction(state, move.player, move.action).state;
  }
  return state;
}

export type RestoredRound = { start: RoundStart; result: RoundResult; state: State; saved: SavedRound };
export type RestoredMatch = Omit<SavedMatch, "rounds" | "version"> & {
  rounds: RestoredRound[];
  /** 最後に終わった局の次。nextなら、途中でやめた対局 */
  step: ModeStep;
};

const isHeadReadable = ({ mode, me, startedAt }: SavedMatch) =>
  MATCH_MODES.includes(mode) && [0, 1, 2, 3].includes(me) && !Number.isNaN(new Date(startedAt).getTime());

/** 読めない記録と、いまのルールで打ち直すと元と同じ結果にならない記録はnull */
export function restoreMatch(match: SavedMatch): RestoredMatch | null {
  try {
    if (match.version !== RECORD_VERSION || !isHeadReadable(match)) return null;
    const rounds: RestoredRound[] = [];
    let step: ModeStep = { kind: "next", start: FIRST_ROUND };
    for (const saved of match.rounds) {
      if (step.kind !== "next") return null;
      const { start } = step;
      const state = playBack(start, saved);
      const result = core.resultOf(state);
      if (!result || result.scores.join() !== saved.scores.join()) return null;
      rounds.push({ start, result, state, saved });
      step = stepAfter(match.mode, start, result);
    }
    return rounds.length > 0 ? { ...match, rounds, step } : null;
  } catch {
    return null;
  }
}

const handsIn = (state: State): Hands => ([0, 1, 2, 3] as const).map((player) => core.viewFor(state, player).hand.concealed);

/** 対局の直後の振り返りと同じ、選ぶもののあった番だけを集める */
export function decisionsOf(me: PlayerIndex, { start, saved }: RestoredRound): Round {
  const decisions: Round["decisions"] = [];
  playBack(start, saved, (state, { player, action }) => {
    if (player !== me) return;
    const view = core.viewFor(state, me);
    if (hasChoice(view.legalActions)) decisions.push({ view, action, hands: handsIn(state) });
  });
  return { start, decisions };
}

/** 自分のindex番目の決定の直前まで。番の数え方はdecisionsOfと同じ */
export function logBefore(me: PlayerIndex, start: RoundStart, saved: SavedRound, index: number): RoundLog {
  const moves: Move[] = [];
  let reached = -1;
  playBack(start, saved, (state, move) => {
    if (move.player === me && hasChoice(core.viewFor(state, me).legalActions)) reached++;
    if (reached < index) moves.push(move);
  });
  return { wall: wallIn(saved), moves, seed: saved.seed };
}

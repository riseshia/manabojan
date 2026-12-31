import { removeTiles } from "../../../core/tiles.ts";
import type { PlayerIndex, TileFace } from "../../../core/contract.ts";
import { dangersOf } from "../danger.ts";
import { decisionsOf, resultOf } from "../decisions.ts";
import type { Player } from "../players.ts";
import type { MatchRecord } from "../record.ts";
import { type Forecast, optionsOf } from "./engine.ts";
import { core } from "./fastCore.ts";
import { pointsOf } from "./stats.ts";
import { roundKey } from "./styles.ts";

/** 一つの判断で、推奨が1位の候補に見せた値と、手牌の牌ごとに見せた放銃率。相手の手を見ていないものだけ */
export type Shown = Pick<Forecast, "win" | "dealIn" | "dealInNow" | "points" | "han" | "top"> & {
  player: PlayerIndex; round: string; decisionId: number;
  isCall: boolean; turn: number; wallCount: number; riichis: number;
  shanten: number; ukeire: number; plan: string;
  tiles: Record<TileFace, number>;
};
/** 実際の結果。相手の手から作った正解を含む */
export type Outcome = {
  /** アガらなければnull。本場と供託を除く */
  wonPoints: number | null; dealtIn: boolean; topped: boolean;
  /** 最初にテンパイした打牌の巡目。最後まで届かなければnull */
  tenpaiTurn: number | null;
  /** 今切ればロンされた牌と、その手の点数の合計。鳴くか決める番では数えない */
  rons: Record<TileFace, number>;
};
export type ShownMatch = MatchRecord & { shown: (Shown & Outcome)[] };

export function recorder(player: PlayerIndex, notes: Shown[]): Player {
  return (view) => {
    if (view.legalActions.length === 1) return view.legalActions[0]!;
    const options = optionsOf(view);
    const top = options[0]!;
    if (top.plan === "win") return top.steps[0]!;
    const { win, dealIn, dealInNow, points, han, top: first } = top.forecast();
    const tiles: Shown["tiles"] = {};
    for (const { steps: [step], dealInNow: rate } of options) if (step!.type === "discard") tiles[step!.tile] = rate;
    notes.push({
      player, round: roundKey(view), decisionId: view.decisionId!,
      isCall: view.respondingTo !== null, turn: view.players[player].river.length + 1, wallCount: view.wallCount,
      riichis: view.players.filter(({ riichi }, index) => index !== player && riichi.status !== "none").length,
      shanten: top.shanten, ukeire: top.ukeire, plan: top.plan,
      win, dealIn, dealInNow, points, han, top: first, tiles,
    });
    return top.steps[0]!;
  };
}

export function withOutcomes(match: MatchRecord, notes: Shown[]): ShownMatch {
  const noteOf = new Map(notes.map((note) => [`${note.round}/${note.player}/${note.decisionId}`, note]));
  const shown = match.rounds.flatMap((round) => {
    const { outcome } = resultOf(round);
    const wins = outcome.type === "win" ? outcome.wins : [];
    const tenpaiTurns = new Map<PlayerIndex, number>();
    const rows: (Shown & Omit<Outcome, "tenpaiTurn">)[] = [];
    for (const { state, player, action } of decisionsOf(round)) {
      const { concealed, drawn, melds, river, decisionCount } = state.players[player];
      if (action.type === "discard" && !tenpaiTurns.has(player)) {
        const rest = removeTiles(drawn ? [...concealed, drawn.tile] : concealed, [action.tile]);
        if (core.shanten({ concealed: rest, melds }).min === 0) tenpaiTurns.set(player, river.length + 1);
      }
      const note = noteOf.get(`${roundKey(state.setup)}/${player}/${decisionCount - 1}`);
      if (!note) continue;
      const rons: Outcome["rons"] = {};
      if (!note.isCall) {
        for (const opponent of dangersOf({ state, player })) {
          for (const tile of Object.keys(note.tiles)) if (tile in opponent.rons) rons[tile] = (rons[tile] ?? 0) + opponent.rons[tile]!;
        }
      }
      const win = wins.find(({ winner }) => winner === player);
      rows.push({
        ...note, rons, wonPoints: win ? pointsOf(win) : null, dealtIn: wins.some(({ from }) => from === player),
        topped: match.standings[0]!.player === player,
      });
    }
    return rows.map((row) => ({ ...row, tenpaiTurn: tenpaiTurns.get(row.player) ?? null }));
  });
  return { ...match, shown };
}

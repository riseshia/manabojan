import { core } from "../../../core/index.ts";
import { isMenzen, kindOf, removeTiles } from "../../../core/tiles.ts";
import type { Action, Hand, PlayerIndex, PlayerView } from "../../../core/contract.ts";
import type { Player } from "../players.ts";
import { type Forecast, type Option, SKILLS, TASTES, decide, optionsOf } from "./engine.ts";

/**
 * スタイルは1位との差がwidth(順位価値)以内の候補の中からのみ選ぶ。
 * preferが最大の候補を選び、同じならエンジンの順位に従う。
 */
export type Leaning = { kind: "leaning"; width: number; prefer: (option: Option, view: PlayerView) => number };
/** 弱点は一部の情報を消した視点でエンジンを回す */
type Blindness = { kind: "blindness"; see: (view: PlayerView) => PlayerView };
/** ゲームの相手。推奨エンジンを使わない */
type Opponent = { kind: "opponent"; taste: object; skill: object };
type Style = { kind: "plain" } | { kind: "simple" } | Opponent | Leaning | Blindness | { kind: "kan" };

const EARLY_TURNS = 8;
/** これより和了しにくい手はスタイルのために鳴かない。降りるか形式テンパイを狙うだけの手で無意味に鳴くことになる */
const MIN_WIN_TO_CALL = 0.1;

const turnOf = ({ players, me }: PlayerView) => players[me].river.length + 1;
const isRiichi = ({ steps }: Option) => steps.some((step) => step.type === "discard" && step.riichi);
const isCall = ({ steps }: Option) => steps[0]!.type === "pon" || steps[0]!.type === "chi";
const isFirst = ({ scores, me }: PlayerView) => scores.every((score, player) => player === me || score < scores[me]);
const expectedPoints = ({ win, points }: Forecast) => win * (points ?? 0);

function hideRiichi(view: PlayerView): PlayerView {
  return {
    ...view,
    players: view.players.map((player, index) => (index === view.me ? player : {
      ...player,
      river: player.river.map((tile) => ({ ...tile, riichi: false })),
      riichi: { status: "none", double: false, ippatsu: false },
    })) as PlayerView["players"],
  };
}

/** 鳴くか決めるときは、今出た一枚しか分からない */
function hideRivers(view: PlayerView): PlayerView {
  const hidden = hideRiichi(view);
  return {
    ...hidden,
    players: hidden.players.map((player, index) => (index === view.me ? player : {
      ...player, river: player.river.filter(({ seq }) => seq === view.respondingTo?.seq),
    })) as PlayerView["players"],
  };
}

export const STYLES: Record<string, Style> = {
  base: { kind: "plain" },
  /** coreの単純なCPU。強さを比べるときに座らせる */
  simpleCpu: { kind: "simple" },
  top: { kind: "leaning", width: 0.8, prefer: (option) => option.forecast().top },
  win: { kind: "leaning", width: 0.8, prefer: (option) => option.forecast().win },
  safe: { kind: "leaning", width: 0.8, prefer: (option) => -option.forecast().dealIn },
  big: { kind: "leaning", width: 0.8, prefer: (option) => option.forecast().points ?? 0 },
  fade: {
    kind: "leaning", width: 0.8,
    prefer: (option, view) => (turnOf(view) <= EARLY_TURNS ? expectedPoints(option.forecast()) : -option.forecast().dealIn),
  },
  riichi: { kind: "leaning", width: 1, prefer: (option) => (isRiichi(option) ? 2 : isCall(option) ? 0 : 1) },
  call: { kind: "leaning", width: 0.8, prefer: (option) => (isCall(option) && option.forecast().win >= MIN_WIN_TO_CALL ? 1 : 0) },
  dama: { kind: "leaning", width: 2, prefer: (option) => (isRiichi(option) ? 0 : 1) },
  chase: {
    kind: "leaning", width: 0.8,
    prefer: (option, view) => (isFirst(view) ? option.forecast().win : option.forecast().points ?? 0),
  },
  kan: { kind: "kan" },
  noRiver: { kind: "blindness", see: hideRivers },
  noRiichi: { kind: "blindness", see: hideRiichi },
};

/** 次の実行で座らせるスタイル。残りは古い結果を出し直すときと、後で見直すときに使う */
export const CANDIDATES = ["call", "riichi", "dama", "big", "win", "safe", "noRiver"];

/** `call@0.5`のように書くと幅だけ変える。ゲームの相手は`manyCalls~regular`のように癖と強さで書く */
export function styleOf(name: string): Style {
  const [tasteId, skillId] = name.split("~") as [string, string?];
  if (skillId !== undefined) {
    const [taste, skill] = [TASTES[tasteId], SKILLS[skillId]];
    if (!taste || !skill) throw new Error(`存在しない相手: ${name}。癖: ${Object.keys(TASTES).join(", ")}、強さ: ${Object.keys(SKILLS).join(", ")}`);
    return { kind: "opponent", taste, skill };
  }
  const [id, width] = name.split("@") as [string, string?];
  const style = STYLES[id];
  if (!style) throw new Error(`存在しないスタイル: ${id}。ある名前: ${Object.keys(STYLES).join(", ")}`);
  if (width === undefined) return style;
  if (style.kind !== "leaning" || !(Number(width) >= 0)) throw new Error(`幅を変えられない: ${name}`);
  return { ...style, width: Number(width) };
}

const TIE = 1e-9;

export function lean(options: Option[], { width, prefer }: Pick<Leaning, "width" | "prefer">, view: PlayerView): Option {
  const [top] = options;
  if (top!.plan === "win") return top!;
  const near = options.filter(({ gap, plan }) => gap <= width && plan !== "win");
  if (near.length < 2) return top!;
  let best = { option: top!, score: prefer(top!, view) };
  for (const option of near.slice(1)) {
    const score = prefer(option, view);
    if (score > best.score + TIE) best = { option, score };
  }
  return best.option;
}

/** エンジンはカンを評価できないのでルールで決める: リーチした相手がおらず、シャンテンが遅くならないときのみ */
function kanOf(view: PlayerView, top: Option): Action | null {
  if (top.plan === "win" || view.players.some(({ riichi }, player) => player !== view.me && riichi.status !== "none")) return null;
  const { hand, drawn, respondingTo, me } = view;
  const tiles = drawn ? [...hand.concealed, drawn.tile] : hand.concealed;
  const meldOf = (type: "ankan" | "minkan", tile: string) => ({ type, tiles: [tile, tile, tile, tile], calledTile: null, from: null, seq: null });
  const shantenAfter = (action: Action): number => {
    let after: Hand;
    if (action.type === "ankan") {
      const used = tiles.filter((tile) => kindOf(tile) === action.kind);
      after = { concealed: removeTiles(tiles, used), melds: [...hand.melds, meldOf("ankan", used[0]!)] };
    } else if (action.type === "kakan") {
      after = { ...hand, concealed: removeTiles(tiles, [action.tile]) };
    } else {
      const called = respondingTo!.tile;
      after = { concealed: tiles.filter((tile) => kindOf(tile) !== kindOf(called)), melds: [...hand.melds, meldOf("minkan", called)] };
    }
    return core.shanten(after).min;
  };
  return view.legalActions.find((action) => {
    if (action.type !== "ankan" && action.type !== "kakan" && action.type !== "minkan") return false;
    // 門前を崩す大明槓までするとカン好みではなく無理な副露になる。
    if (action.type === "minkan" && isMenzen(hand)) return false;
    return view.players[me].riichi.status !== "none" || shantenAfter(action) <= top.shanten;
  }) ?? null;
}

export type Choice = { steps: Action[]; gap: number | null; forecast: Forecast | null };
/** エンジンの1位と違う選択をした決定。roundは`場風-局-本場`で、decisionIdと合わせて牌譜の位置を指す */
export type Deviation = { player: PlayerIndex; round: string; decisionId: number; top: Choice; pick: Choice };
export type Tally = { player: PlayerIndex; style: string; decisions: number; calls: number; kans: number };

export const roundKey = ({ roundWind, roundNumber, honba }: Pick<PlayerView, "roundWind" | "roundNumber" | "honba">) => `${roundWind}-${roundNumber}-${honba}`;
export const idOf = (steps: Action[]) => JSON.stringify(steps);

/** 局ごとに違う見落としの種。ゲームでは局の初めに乱数で引く */
const roundSeedOf = ({ roundWind, roundNumber, honba, me }: PlayerView, seed: number) => (((seed * 2 + roundWind) * 4 + roundNumber) * 64 + honba) * 4 + me;

/** 一席に座ったスタイル。決定数と、エンジンと違う選択をした場面を併せて残す。seedは対局のシード */
export function seat(name: string, player: PlayerIndex, deviations: Deviation[], seed: number): { play: Player; tally: Tally } {
  const style = styleOf(name);
  const tally: Tally = { player, style: name, decisions: 0, calls: 0, kans: 0 };
  const play: Player = (view) => {
    if (view.legalActions.length === 1) return view.legalActions[0]!;
    if (style.kind === "simple") return core.simpleCpu(view);
    if (style.kind === "opponent") return decide(view, { taste: style.taste, skill: style.skill, seed: roundSeedOf(view, seed) });
    const options = optionsOf(view);
    const top = options[0]!;
    tally.decisions++;
    if (options.some(isCall)) tally.calls++;
    const note = (steps: Action[], option: Option | null): Action => {
      if (idOf(steps) !== idOf(top.steps)) {
        deviations.push({
          player, round: roundKey(view), decisionId: view.decisionId!,
          top: { steps: top.steps, gap: 0, forecast: top.forecast() },
          pick: { steps, gap: option?.gap ?? null, forecast: option?.forecast() ?? null },
        });
      }
      return steps[0]!;
    };
    switch (style.kind) {
      case "plain":
        return top.steps[0]!;
      case "leaning": {
        const option = lean(options, style, view);
        return note(option.steps, option);
      }
      case "kan": {
        const kan = kanOf(view, top);
        if (kan) tally.kans++;
        return note(kan ? [kan] : top.steps, kan ? null : top);
      }
      case "blindness": {
        const { steps } = optionsOf(style.see(view))[0]!;
        return note(steps, options.find((option) => idOf(option.steps) === idOf(steps)) ?? null);
      }
    }
  };
  return { play, tally };
}

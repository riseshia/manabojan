import { core } from "../../../bakeoff/claude/index.ts";
import { isMenzen, kindOf, removeTiles } from "../../../bakeoff/claude/tiles.ts";
import type { Action, Hand, PlayerIndex, PlayerView } from "../../../bakeoff/contract/types.ts";
import type { Player } from "../players.ts";
import { type Forecast, type Option, optionsOf } from "./engine.ts";

/**
 * 성향은 1위와의 차이가 width(순위 가치) 안인 후보들 가운데서만 고른다.
 * prefer가 가장 큰 후보를 고르고, 같으면 엔진의 순위를 따른다.
 */
export type Leaning = { kind: "leaning"; width: number; prefer: (option: Option, view: PlayerView) => number };
/** 약점은 일부 정보를 지운 시야로 엔진을 돌린다 */
type Blindness = { kind: "blindness"; see: (view: PlayerView) => PlayerView };
type Style = { kind: "plain" } | Leaning | Blindness | { kind: "kan" };

const EARLY_TURNS = 8;
/** 이보다 화료하기 어려운 손은 성향 때문에 울지 않는다. 접거나 형식 텐파이만 바라는 손에서 뜻 없이 울게 된다 */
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

/** 울지 정할 때는 지금 나온 패 한 장만 안다 */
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

/** 다음 실행에 앉힐 성향. 나머지는 옛 결과를 다시 뽑을 때와 나중에 다시 볼 때 쓴다 */
export const CANDIDATES = ["call", "riichi", "dama", "big", "win", "safe", "noRiver"];

/** `call@0.5`처럼 적으면 폭만 바꾼다 */
export function styleOf(name: string): Style {
  const [id, width] = name.split("@") as [string, string?];
  const style = STYLES[id];
  if (!style) throw new Error(`없는 성향: ${id}. 있는 이름: ${Object.keys(STYLES).join(", ")}`);
  if (width === undefined) return style;
  if (style.kind !== "leaning" || !(Number(width) >= 0)) throw new Error(`폭을 바꿀 수 없다: ${name}`);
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

/** 엔진은 깡을 평가하지 못하므로 규칙으로 정한다: 리치한 상대가 없고 샹텐이 늦어지지 않을 때만 */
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
    // 멘젠을 깨는 대명깡까지 하면 깡 선호가 아니라 무리한 후로가 된다.
    if (action.type === "minkan" && isMenzen(hand)) return false;
    return view.players[me].riichi.status !== "none" || shantenAfter(action) <= top.shanten;
  }) ?? null;
}

export type Choice = { steps: Action[]; gap: number | null; forecast: Forecast | null };
/** 엔진의 1위와 다르게 고른 결정. round는 `장풍-국-본장`이고 decisionId와 함께 기보의 자리를 가리킨다 */
export type Deviation = { player: PlayerIndex; round: string; decisionId: number; top: Choice; pick: Choice };
export type Tally = { player: PlayerIndex; style: string; decisions: number; calls: number; kans: number };

export const roundKey = ({ roundWind, roundNumber, honba }: Pick<PlayerView, "roundWind" | "roundNumber" | "honba">) => `${roundWind}-${roundNumber}-${honba}`;
export const idOf = (steps: Action[]) => JSON.stringify(steps);

/** 한 자리에 앉은 성향. 결정 수와, 엔진과 다르게 고른 장면을 함께 남긴다 */
export function seat(name: string, player: PlayerIndex, deviations: Deviation[]): { play: Player; tally: Tally } {
  const style = styleOf(name);
  const tally: Tally = { player, style: name, decisions: 0, calls: 0, kans: 0 };
  const play: Player = (view) => {
    if (view.legalActions.length === 1) return view.legalActions[0]!;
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

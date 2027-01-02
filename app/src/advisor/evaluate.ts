import { core } from "@core";
import type { Hand, PlayerIndex, PlayerView, TileFace, TileKind, WinValue, YakuId } from "@contract";
import {
  BIG_LOSS_AVERSION, BIG_LOSS_POINTS, CALL_BACK_COST, CALL_CHANCE, COMMON_YAKU, DETOUR_HIT, DRAW_TENPAI_WALL, FOLD_CALL_COST, FOLD_RIICHI_COUNT, FOLD_SHANTEN_COST,
  FUTURE_DEAL_IN, HAN_TO_COME, KEEP_VALUE, LOSS_POINTS, MIN_WALL_FOR_RIICHI, OTHERS_END_BY_TURN, QUIET_DEAL_IN, RIICHI_ENDS, RIICHI_EXTRA_HAN, RON_CHANCE, ROUGH_STEP_BACK_COST, STEP_BACK_COST, TENPAI_HOLD, TYPICAL_UKEIRE, TYPICAL_WIN, WAIT_AVAILABILITY,
  WIDENING, WIDTH_CARRY, type Wobble,
} from "./constants";
import type { Exposure } from "./dealIn";
import { createFarAims } from "./farAims";
import { type HandNode, type LeafValue, type LeafWait, type Widening, leavesOf } from "./handGraph";
import {
  type Settlement, type Standing, afterRiichi, currentTopChance, currentValue, pointsFor, settleWin, settledTopChance, settledValue, totalPoints,
} from "./scoring";
import { type Sight, discardedCount } from "./sight";
import { createRoughSpread } from "./spread";
import {
  PLAYERS, countDora, countKinds, doraKindOf, isDragon, isHonor, isYaochu, kindOf, shifted, tilesOf,
} from "./tiles";
import type { DangerByOpponent, Forecast, Plan, SafeTurns, Style } from "./types";

/** 評価に必要な、候補の事実 */
export type EvaluationInput = {
  id: string;
  node: HandNode;
  /** この手が広がるツモ。この先の手には平均値を使う */
  widenings: Widening[];
  /**
   * 候補ごとに測り方が違うと、シャンテンの違う候補を比べられない。最も近い候補でもリャンシャンテン以上なら、
   * 全部を見積もりで、イーシャンテン以下があれば、届くところまで展開して測る。
   */
  isOutlined: boolean;
  /** 七対子や国士で数えたほうが近い手の、四面子一雀頭で数えたときの遠さと受け入れ。見積もりで測るときだけ */
  standard: { shanten: number; ukeire: number } | null;
  /** シャンテンが最も低い候補から、何シャンテン戻るか */
  stepsBack: number;
  discard: TileFace | null;
  isRiichi: boolean;
  danger: DangerByOpponent[];
  /** この打牌で相手3人に放銃する確率。リーチしていない人も含む。何も切らなければ空の配列 */
  exposures: Exposure[];
  safeTurns: SafeTurns | null;
  /** 今アガる候補だけ */
  win: { value: WinValue; from: PlayerIndex | null } | null;
};

/** 変えながら評価し直す条件 */
export type Scenario = {
  style: Style;
  standing: Standing;
  wobble: Wobble;
  /** テンパイの候補の、待ちの枚数に足す値 */
  extraWaits: number;
};

export type Evaluation = {
  id: string;
  /** 下の三つの合計。単位は順位の価値 */
  total: number;
  attack: number;
  risk: number;
  keep: number;
  plan: Plan;
  /** 避ける相手もいないのに、シャンテンを戻す */
  isBackward: boolean;
  dealInNow: number;
  /** isDetailedのときだけ */
  forecast: Forecast | null;
  /** 次の巡からの方針ごとの値。リーチ者がいないか、すでにリーチしていればnull */
  policies: { push: number; detour: number; fold: number } | null;
};

const RIICHI_COST = 1000;
const WIDENING_DEPTH = 3;

/** この手がこれから通るシャンテンごとの、受け入れの枚数。[0]はテンパイの待ちの枚数 */
function widthsAhead({ shanten, ukeire }: HandNode): number[] {
  const typical = (at: number) => TYPICAL_UKEIRE[Math.min(at, TYPICAL_UKEIRE.length - 1)]!;
  const widths: number[] = [];
  widths[shanten] = ukeire;
  for (let at = shanten - 1; at >= 0; at--) {
    const relative: number = Math.max(1, widths[at + 1]!) / typical(at + 1);
    widths[at] = typical(at) * relative ** WIDTH_CARRY[Math.min(at, WIDTH_CARRY.length - 1)]!;
  }
  return widths;
}

/** 国士無双は、そろうほど欲しい牌の種類が減る。雀頭を先に作るものとして、欠けている種類の残りを数える */
function kokushiWidths({ hand, shanten, ukeire }: HandNode, { unseen }: Sight): number[] {
  const counts = countKinds(hand.concealed);
  const missing = counts.flatMap((count, kind) => (isYaochu(kind) && count === 0 ? [unseen[kind]!] : []));
  const mean = missing.includes(0) ? 0 : missing.reduce((sum, count) => sum + count, 0) / missing.length;
  return Array.from({ length: shanten + 1 }, (_, at) => (at === shanten ? ukeire : (at + 1) * mean));
}

/**
 * 残りのツモの回数tごとの値。gainで最も良い道を選び、statsはその道で起きることの確率を一緒に運ぶ。
 * だから、画面に出す確率が順位と食い違わない。
 */
type Curve = { gain: number[]; stats: Stats[] };
/** 子の点数。親は1.5倍 */
export const MANGAN_POINTS = 8000;
export const HANEMAN_POINTS = 12000;
/** [アガリ、放銃、アガリの点数、役満でないアガリの翻数、トップ率の変化、役満、満貫以上、跳満以上、役ごとの確率…、役ごとの点数…、リーチやツモのほかに役がないアガリの確率と点数、点数ごとのアガリの確率…]。順位だけを求めるときは、アガリだけ */
type Stats = number[];
/** オリたときの値。手を生かす道がこれより悪くなればオリる。nullならオリない */
type Floor = { value: number; stats: Stats } | null;
/** 残りのツモがt回の巡に、自分が放銃する割合。この打牌は別に数えるので、次の巡から */
type DealIn = (t: number) => number;
const STAT = { win: 0, dealIn: 1, points: 2, han: 3, top: 4, yakuman: 5, mangan: 6, haneman: 7, yaku: 8 } as const;

function addScaled(into: Stats, from: Stats, scale: number): void {
  for (let i = 0; i < into.length; i++) into[i]! += from[i]! * scale;
}

/** これからツモれる回数。鳴くとすぐ切るので、次のツモは1巡あと */
export function drawsLeft({ wallCount, respondingTo, me }: PlayerView, isPass: boolean): number {
  const distance = isPass && respondingTo ? (me - respondingTo.from + 4) % 4 : 4;
  return wallCount < distance ? 0 : Math.floor((wallCount - distance) / 4) + 1;
}

/** この先、テンパイした時点でリーチできるか。最も早くテンパイしても山が足りなければできない */
export function canStillRiichi(view: PlayerView, shanten: number, isPass: boolean): boolean {
  if (view.scores[view.me] < RIICHI_COST || view.players[view.me].riichi.status !== "none") return false;
  // 最後のツモのあとに残る枚数から、さかのぼって数える。
  const drawsAfterTenpai = drawsLeft(view, isPass) - Math.max(1, shanten);
  return drawsAfterTenpai >= 0 && drawsAfterTenpai * 4 + wallAfterLastDraw(view, isPass) >= MIN_WALL_FOR_RIICHI;
}

function wallAfterLastDraw({ wallCount, respondingTo, me }: PlayerView, isPass: boolean): number {
  const distance = isPass && respondingTo ? (me - respondingTo.from + 4) % 4 : 4;
  return (wallCount - distance) % 4;
}

export function currentTurn({ players, me }: PlayerView): number {
  return players[me].river.length + 1;
}

export type Evaluator = ReturnType<typeof createEvaluator>;

export function createEvaluator(sight: Sight) {
  const { view, unseenTotal, threats } = sight;
  const { me } = view;
  const turn = currentTurn(view);
  const myRiver = new Set(view.players[me].river.map(({ tile }) => kindOf(tile)));
  const isLocked = view.players[me].riichi.status !== "none";
  const farAimsOf = createFarAims(sight);
  const roughSpreadOf = createRoughSpread(sight);

  const outlines = new Map<Hand, LeafValue | null>();
  function outlineOf(node: HandNode): LeafValue | null {
    const known = outlines.get(node.hand);
    if (known !== undefined) return known;
    const value = outlineValue(node.hand, view);
    outlines.set(node.hand, value);
    return value;
  }

  /** リーチ中にロンを見逃すと、その局が終わるまでロンできない */
  const isMissingRon = isLocked && view.legalActions.some(({ type }) => type === "ron");

  /** 同巡フリテンは次のツモで解けるので、鳴くか決める番だけ、それまでのロンを除く */
  const isRonDelayed = view.furiten.temporary && view.respondingTo !== null;

  function evaluate(input: EvaluationInput, scenario: Scenario, isDetailed = false): Evaluation {
    const { style, standing, wobble } = scenario;
    const now = currentValue(standing, style);
    const draws = drawsLeft(view, input.discard === null);
    const isDealer = standing.dealer === me;
    const opponents = PLAYERS.filter((p) => p !== me);
    const topNow = isDetailed ? currentTopChance(standing) : 0;
    if (input.win) {
      const { value, from } = input.win;
      const settled = settleWin(standing, me, from, value.points);
      const attack = settledValue(settled, me, style) - now;
      const total = totalPoints(value.points);
      const reaches = (points: number) => (total >= points * (isDealer ? 1.5 : 1) ? 1 : 0);
      const forecast: Forecast = {
        win: 1, dealIn: 0, dealInNow: 0, points: total, han: value.yakuman > 0 ? null : value.han,
        mangan: reaches(MANGAN_POINTS), haneman: reaches(HANEMAN_POINTS),
        yaku: value.yaku.map(({ id }) => ({ id, chance: 1 })), aims: value.yaku.map(({ id }) => ({ id, share: 1, points: total })), spread: { scores: [[total, 1]], isRough: false }, top: settledTopChance(settled, me),
      };
      return { id: input.id, total: attack, attack, risk: 0, keep: 0, plan: "win", isBackward: false, dealInNow: 0, forecast, policies: null };
    }

    const yakuIds: YakuId[] = [];
    const yakuSlots = new Map<YakuId, number>();
    const addYaku = (value: LeafValue | null) => {
      for (const id of value?.yaku ?? []) if (!yakuSlots.has(id)) yakuSlots.set(id, STAT.yaku + yakuIds.push(id) - 1);
    };
    if (isDetailed) {
      for (const { waits } of leavesOf(input.node)) for (const { ron, tsumo } of waits) for (const value of [ron, tsumo]) {
        addYaku(value);
      }
      if (input.node.shanten > 0) addYaku(outlineOf(input.node));
    }
    // 役ごとに確率と打点を並べ、リーチとツモのほかに役がないアガリの二つ、点数ごとの確率を続ける。
    const STAT_COMMON = STAT.yaku + yakuIds.length * 2;
    const STAT_SCORES = STAT_COMMON + 2;
    const isRough = input.isOutlined || (input.node.draws === null && input.node.shanten > 0);
    const scoreSlots = new Map<number, number>();
    if (isDetailed && !isRough) {
      const values = new Map([...leavesOf(input.node)].flatMap(({ waits }) => waits).flatMap(({ ron, tsumo, damaRon, damaTsumo }) => [
        { value: ron, method: "ron", isRiichi: true }, { value: tsumo, method: "tsumo", isRiichi: true },
        { value: damaRon, method: "ron", isRiichi: false }, { value: damaTsumo, method: "tsumo", isRiichi: false },
      ] as const).flatMap(({ value, method, isRiichi }) => (value ? [[`${value.han}/${value.fu}/${value.yakuman}/${method}/${isRiichi}`, { value, method, isRiichi }] as const] : [])));
      for (const { value, method, isRiichi } of values.values()) for (const [points] of scoresOf(value, method, isRiichi)) {
        if (!scoreSlots.has(points)) scoreSlots.set(points, STAT_SCORES + scoreSlots.size);
      }
    }
    const statCount = isDetailed ? STAT_SCORES + scoreSlots.size : 1;
    const noStats = (): Stats => new Array<number>(statCount).fill(0);

    /** 整数でない翻は、両隣の翻で按分する */
    function atHan(han: number, of: (han: number) => number): number {
      const whole = Math.floor(han);
      return whole === han ? of(han) : of(whole) * (whole + 1 - han) + of(whole + 1) * (han - whole);
    }

    /** リーチなら、一発と裏ドラで付く翻の割合で平均する */
    function meanOf(han: number, isRiichi: boolean, of: (han: number) => number): number {
      if (!isRiichi) return atHan(han, of);
      return RIICHI_EXTRA_HAN.reduce<number>((sum, share, extra) => sum + share * atHan(han + extra, of), 0);
    }

    /** このアガリの点数と、その割合。リーチなら、一発と裏ドラで分かれる */
    function scoresOf(value: LeafValue, method: "ron" | "tsumo", isRiichi: boolean): [points: number, share: number][] {
      const at = (han: number) => totalPoints(pointsFor(han, value.fu, isDealer, method, value.yakuman));
      return isRiichi ? RIICHI_EXTRA_HAN.map((share, extra) => [at(value.han + extra), share]) : [[at(value.han), 1]];
    }

    function winStats(value: LeafValue, method: "ron" | "tsumo", isRiichi: boolean): Stats {
      const stats = noStats();
      stats[STAT.win] = 1;
      if (!isDetailed) return stats;
      const base = isRiichi && !isLocked ? afterRiichi(standing) : standing;
      const pay = (han: number) => pointsFor(han, value.fu, isDealer, method, value.yakuman);
      const sources: (PlayerIndex | null)[] = method === "ron" ? opponents : [null];
      const topAt = (han: number) =>
        sources.reduce<number>((sum, from) => sum + settledTopChance(settleWin(base, me, from, pay(han)), me), 0) / sources.length;
      const mix = (of: (han: number) => number) => meanOf(value.han, isRiichi, of);
      stats[STAT.points] = mix((han) => totalPoints(pay(han)));
      // 役満は翻で数えない。
      if (value.yakuman > 0) stats[STAT.yakuman] = 1;
      else stats[STAT.han] = mix((han) => han);
      const reaches = (points: number) => mix((han) => (totalPoints(pay(han)) >= points * (isDealer ? 1.5 : 1) ? 1 : 0));
      stats[STAT.mangan] = reaches(MANGAN_POINTS);
      stats[STAT.haneman] = reaches(HANEMAN_POINTS);
      stats[STAT.top] = mix(topAt) - topNow;
      for (const id of value.yaku) {
        const slot = yakuSlots.get(id)!;
        stats[slot] = 1;
        stats[slot + yakuIds.length] = stats[STAT.points]!;
      }
      // 遠い手の見積もりは役を持たない。「リーチのみ」と決まったわけではないので数えない。
      if (value.yaku.length > 0 && value.yaku.every((id) => COMMON_YAKU.includes(id))) {
        stats[STAT_COMMON] = 1;
        stats[STAT_COMMON + 1] = stats[STAT.points]!;
      }
      if (!isRough) for (const [points, share] of scoresOf(value, method, isRiichi)) stats[scoreSlots.get(points)!]! += share;
      return stats;
    }

    const gains = new Map<string, number>();
    function gainOf(value: Pick<LeafValue, "han" | "fu" | "yakuman">, method: "ron" | "tsumo", isRiichi: boolean): number {
      const key = `${value.han}/${value.fu}/${value.yakuman}/${method}/${isRiichi}`;
      const known = gains.get(key);
      if (known !== undefined) return known;
      const base = isRiichi && !isLocked ? afterRiichi(standing) : standing;
      const gain = meanOf(value.han, isRiichi, (han) => {
        const points = pointsFor(han, value.fu, isDealer, method, value.yakuman);
        const sources: (PlayerIndex | null)[] = method === "ron" ? opponents : [null];
        const values = sources.map((from) => settledValue(settleWin(base, me, from, points), me, style));
        const total = values.reduce((sum, value) => sum + value, 0);
        return total / sources.length - now;
      });
      gains.set(key, gain);
      return gain;
    }

    const lossPoints = (player: PlayerIndex, kind: Exposure["loss"]) => LOSS_POINTS[kind][player === standing.dealer ? "dealer" : "nonDealer"];

    function lossTo(player: PlayerIndex, kind: Exposure["loss"] = "riichi"): number {
      return lossPoints(player, kind).reduce((sum, [points, share]) => {
        const settled = settleWin(standing, player, me, { ron: points * wobble.loss });
        const loss = Math.max(0, now - settledValue(settled, me, style));
        return sum + share * loss * (points >= BIG_LOSS_POINTS ? BIG_LOSS_AVERSION[style.bigLossAversion] : 1);
      }, 0);
    }

    /** この人に放銃したときの、トップ率の変化 */
    function topLossTo(player: PlayerIndex, kind: Exposure["loss"] = "riichi"): number {
      return lossPoints(player, kind).reduce((sum, [points, share]) =>
        sum + share * (settledTopChance(settleWin(standing, player, me, { ron: points }), me) - topNow), 0);
    }

    const losses = new Map(opponents.map((player) => [player, lossTo(player)]));
    const threatened = threats.length > 0 ? threats : opponents;
    const averageLoss = threatened.reduce<number>((sum, player) => sum + losses.get(player)!, 0) / threatened.length;
    const averageTopLoss = isDetailed ? threatened.reduce<number>((sum, player) => sum + topLossTo(player), 0) / threatened.length : 0;
    /** 残りのツモがt回の巡に、ほかの人が局を終わらせる割合 */
    const othersEnd = (t: number) => othersEndAt(threats.length, turn + draws - t);
    const stickLoss = now - currentValue(afterRiichi(standing), style);
    const hasThreat = threats.length > 0;
    /** ほかの人どうしで局が終わったときの平均。自分はアガれていないのでたいてい損になり、最後の局なら今の着順で終わる */
    const othersWin = { gain: 0, top: 0 };
    for (const winner of threatened) {
      for (const { share, settled } of winsOf(standing, winner)) {
        othersWin.gain += (share * (settledValue(settled, me, style) - now)) / threatened.length;
        if (isDetailed) othersWin.top += (share * (settledTopChance(settled, me) - topNow)) / threatened.length;
      }
    }
    const tenpaiBonus =
      (currentValue({ ...standing, scores: withNoten(standing, 1500) }, style) -
        currentValue({ ...standing, scores: withNoten(standing, -1000) }, style)) * TENPAI_HOLD;

    /** アガらずに1巡進んだあとの値 */
    const carry = (t: number, dealIn: number, next: number) =>
      -dealIn * averageLoss + (1 - dealIn) * (othersEnd(t) * othersWin.gain + (1 - othersEnd(t)) * next);

    function carryStats(t: number, dealIn: number, next: Stats): Stats {
      const stats = noStats();
      addScaled(stats, next, (1 - dealIn) * (1 - othersEnd(t)));
      if (isDetailed) {
        stats[STAT.dealIn]! += dealIn;
        stats[STAT.top]! += dealIn * averageTopLoss + (1 - dealIn) * othersEnd(t) * othersWin.top;
      }
      return stats;
    }

    const quietDealIn = (stance: keyof typeof QUIET_DEAL_IN): DealIn => () => QUIET_DEAL_IN[stance] * wobble.dealIn;

    const cap = (rate: number) => Math.min(0.95, rate * WAIT_AVAILABILITY * wobble.win);

    function isRonBlocked(waits: LeafWait[]): boolean {
      const discarded = input.discard ? kindOf(input.discard) : null;
      return waits.some(({ kind }) => myRiver.has(kind) || kind === discarded);
    }

    function push(curve: Curve, gain: number, stats: Stats, floor: Floor): void {
      const isGivenUp = floor !== null && gain < floor.value;
      curve.gain.push(isGivenUp ? floor.value : gain);
      curve.stats.push(isGivenUp ? floor.stats : stats);
    }

    /** riichiLaterを渡すと、ダマにしておいてあとでリーチする選択も入れる */
    function leafCurve(node: HandNode, isRiichi: boolean, dealIn: DealIn, floor: Floor, hit = 1, riichiLater?: Curve): Curve {
      const isFuriten = isRonBlocked(node.waits) || view.furiten.riichi || isMissingRon;
      let rate = 0;
      let gain = 0;
      const won = noStats();
      const drawnOnly = { rate: 0, gain: 0, won: noStats() };
      const extra = node.waits.length > 0 ? scenario.extraWaits / node.waits.length : 0;
      for (const wait of node.waits) {
        const drawn = Math.max(0, wait.count + (wait.count > 0 ? extra : 0)) / unseenTotal;
        const ron = isRiichi ? wait.ron : wait.damaRon;
        const tsumo = isRiichi ? wait.tsumo : wait.damaTsumo;
        if (tsumo) {
          rate += drawn;
          gain += drawn * gainOf(tsumo, "tsumo", isRiichi);
          addScaled(won, winStats(tsumo, "tsumo", isRiichi), drawn);
          if (isRonDelayed) {
            drawnOnly.rate += drawn;
            drawnOnly.gain += drawn * gainOf(tsumo, "tsumo", isRiichi);
            addScaled(drawnOnly.won, winStats(tsumo, "tsumo", isRiichi), drawn);
          }
        }
        if (ron && !isFuriten) {
          rate += drawn * RON_CHANCE;
          gain += drawn * RON_CHANCE * gainOf(ron, "ron", isRiichi);
          addScaled(won, winStats(ron, "ron", isRiichi), drawn * RON_CHANCE);
        }
      }
      const scaleOf = (total: number) => (total > 0 ? (cap(total) / total) * hit : 0);
      const scale = scaleOf(rate);
      const canWin = rate > 0 || node.isMenzen;
      const curve: Curve = { gain: [canWin || view.wallCount <= DRAW_TENPAI_WALL ? tenpaiBonus : 0], stats: [noStats()] };
      for (let t = 1; t <= draws; t++) {
        const later = riichiLater && riichiLater.gain[t - 1]! > curve.gain[t - 1]! ? riichiLater : curve;
        const turnWin = isRonDelayed && t === draws ? { ...drawnOnly, scale: scaleOf(drawnOnly.rate) } : { rate, gain, won, scale };
        const missed = 1 - turnWin.rate * turnWin.scale;
        const next = turnWin.gain * turnWin.scale + missed * carry(t, dealIn(t), later.gain[t - 1]!);
        const stats = noStats();
        addScaled(stats, turnWin.won, turnWin.scale);
        addScaled(stats, carryStats(t, dealIn(t), later.stats[t - 1]!), missed);
        push(curve, next, stats, isRiichi ? null : floor);
      }
      return curve;
    }

    function outlineCurve(node: HandNode, dealIn: DealIn, hit: number, floor: Floor, value = outlineOf(node)): Curve {
      const canRiichi = node.isMenzen;
      const widths = value?.yaku.includes("kokushi") ? kokushiWidths(node, sight) : widthsAhead(node);
      const generic = (kind: TileKind, count: number): LeafWait => ({
        kind, count, ron: value, tsumo: value, damaRon: value, damaTsumo: value,
      });
      const leaf: HandNode = { ...node, waits: value ? [generic(-1, widths[0]!)] : [] };
      let curve = leafCurve(leaf, canRiichi, dealIn, floor);
      for (let shanten = 1; shanten <= node.shanten; shanten++) {
        const isRoot = shanten === node.shanten;
        const width = widths[shanten]!;
        const steps = [{ rate: (width / unseenTotal) * hit * wobble.win, curves: [curve] }];
        curve = advance(steps, { shanten, width, hit, widenings: isRoot && node === input.node ? input.widenings : null }, dealIn, floor);
      }
      return curve;
    }

    type Stage = { shanten: number; width: number; hit: number; /** nullなら平均値 */ widenings: Widening[] | null };

    /**
     * シャンテンが一つ進むのを待つ手。待つあいだに手が広がることも数える。
     * これを省くと、狭いイーシャンテンが実際より悪く見え、わざとシャンテンを戻す打牌が勝ってしまう。
     */
    function advance(steps: { rate: number; curves: Curve[] }[], stage: Stage, dealIn: DealIn, floor: Floor): Curve {
      const total = steps.reduce((sum, { rate }) => sum + rate, 0);
      // 有効牌を引いたときの平均値。手が広がっても、この値は同じと見る。
      const reached: Curve = { gain: [], stats: [] };
      for (let t = 0; t < draws; t++) {
        let gain = 0;
        const stats = noStats();
        for (const { rate, curves } of steps) {
          const best = curves.reduce((a, b) => (b.gain[t]! > a.gain[t]! ? b : a));
          // 受け入れが残っていなければ進まないので、着いた先は数えない
          const share = total > 0 ? rate / total : 0;
          gain += share * best.gain[t]!;
          addScaled(stats, best.stats[t]!, share);
        }
        reached.gain.push(gain);
        reached.stats.push(stats);
      }

      function waitFor(width: number, wider: { rate: number; curve: Curve }[]): Curve {
        const hitRate = Math.min(0.95, stage.width > 0 ? (total * width) / stage.width : 0);
        const curve: Curve = { gain: [0], stats: [noStats()] };
        for (let t = 1; t <= draws; t++) {
          const stay = curve.gain[t - 1]!;
          let rest = 1 - hitRate;
          let gain = hitRate * reached.gain[t - 1]!;
          const stats = noStats();
          addScaled(stats, reached.stats[t - 1]!, hitRate);
          for (const { rate, curve: widened } of wider) {
            if (widened.gain[t - 1]! <= stay) continue;
            const share = Math.min(rest, rate);
            rest -= share;
            gain += share * widened.gain[t - 1]!;
            addScaled(stats, widened.stats[t - 1]!, share);
          }
          addScaled(stats, curve.stats[t - 1]!, rest);
          push(curve, carry(t, dealIn(t), gain + rest * stay), carryStats(t, dealIn(t), stats), floor);
        }
        return curve;
      }

      const { rate, by } = WIDENING[Math.min(stage.shanten, WIDENING.length - 1)]!;
      const typical = (width: number, times: number): Curve =>
        waitFor(width, times > 0 ? [{ rate: rate * stage.hit, curve: typical(width + by, times - 1) }] : []);
      if (!stage.widenings) return typical(stage.width, WIDENING_DEPTH);
      const counts = new Map<number, number>();
      for (const { count, width } of stage.widenings) counts.set(width, (counts.get(width) ?? 0) + count);
      const wider = [...counts].map(([width, count]) => ({
        rate: (count / unseenTotal) * stage.hit, curve: typical(width, WIDENING_DEPTH - 1),
      }));
      return waitFor(stage.width, wider);
    }

    function withStick(curve: Curve): Curve {
      return { ...curve, gain: curve.gain.map((gain, t) => gain - stickLoss * (1 - curve.stats[t]![STAT.win]!)) };
    }

    type Policy = { dealIn: DealIn; riichiDealIn: DealIn; hit: number; floor: Floor };

    /**
     * [ダマ, リーチ]。リーチできないか、回し打ちの途中ならダマだけ。
     * ダマにしても次の巡にリーチできるので、順位にはその道を入れる。ただし、今ダマを選ぶ候補の予測には入れない(isDamaOnly)。
     * 混ぜると、ロンできないダマのアガリ率が、リーチとほとんど同じに見える。
     */
    function tenpaiCurves(node: HandNode, { dealIn, riichiDealIn, hit, floor }: Policy, isDamaOnly: boolean): Curve[] {
      const canRiichi = node.isMenzen && hit === 1 && standing.scores[me] >= RIICHI_COST && node.waits.length > 0;
      if (!canRiichi || isDamaOnly) return [leafCurve(node, false, dealIn, floor, hit)];
      const riichi = withStick(leafCurve(node, true, riichiDealIn, floor));
      return [leafCurve(node, false, dealIn, floor, hit, riichi), riichi];
    }

    function curveOf(root: HandNode, policy: Policy): Curve {
      const { dealIn, hit, floor } = policy;
      const memo = new Map<HandNode, Curve[]>();
      function visit(node: HandNode): Curve[] {
        const known = memo.get(node);
        if (known) return known;
        let curves: Curve[];
        if (node.shanten <= 0) curves = tenpaiCurves(node, policy, isDetailed && node === root && input.discard !== null);
        else if (!node.draws || input.isOutlined) curves = [outlineCurve(node, dealIn, hit, floor)];
        else {
          const steps = node.draws.map(({ count, by, children }) => {
            const called = node.isMenzen ? 0 : Math.max(0, ...by.map((type) => CALL_CHANCE[type]));
            return { rate: (count / unseenTotal) * hit * wobble.win * (1 + called), curves: children.flatMap(visit) };
          }).filter(({ curves: next }) => next.length > 0);
          const widenings = node === root ? input.widenings : null;
          curves = [advance(steps, { shanten: node.shanten, width: node.ukeire, hit, widenings }, dealIn, floor)];
        }
        memo.set(node, curves);
        return curves;
      }
      return visit(root)[0]!;
    }

    /**
     * 近いほうの道だけで測ると、七対子に近いだけの狭い手が、同じ面子も作れる手なのに、対子を崩した手より悪く見える。
     * 道が増えて悪くなることはないので、面子で進む道でも測り、良いほうを取る。
     */
    function bestRouteOf(policy: Policy): Curve {
      const near = curveOf(input.node, policy);
      if (!input.standard) return near;
      const wide = outlineCurve({ ...input.node, ...input.standard }, policy.dealIn, policy.hit, policy.floor, formValue(input.node.hand, view));
      return wide.gain[draws]! > near.gain[draws]! ? wide : near;
    }

    const exposures = input.exposures.filter(({ rate }) => rate > 0);
    const dealInNow = 1 - exposures.reduce((safe, { rate }) => safe * (1 - Math.min(0.5, rate * wobble.dealIn)), 1);
    /** この打牌の放銃で失う分。二人に同時にロンされれば両方に払うので、相手ごとに足す */
    const lossNowOf = (of: (player: PlayerIndex, kind: Exposure["loss"]) => number) =>
      exposures.reduce((sum, { player, rate, loss }) => sum + Math.min(0.5, rate * wobble.dealIn) * of(player, loss), 0);
    const risk = -lossNowOf((player, kind) => (kind === "riichi" ? losses.get(player)! : lossTo(player, kind)));

    const hasCalled = view.respondingTo !== null && input.discard !== null;
    const steady = (rate: number): DealIn => () => rate * threats.length * wobble.dealIn;
    const pushRate = steady(FUTURE_DEAL_IN.push);
    const quiet = {
      dealIn: quietDealIn(input.node.isMenzen ? "menzen" : "open"), riichiDealIn: quietDealIn("riichi"), hit: 1, floor: null,
    };
    let attack: number;
    let stats: Stats;
    let plan: Plan;
    let policies: Evaluation["policies"] = null;
    if (input.isRiichi || isLocked) {
      const curve = leafCurve(input.node, true, hasThreat ? pushRate : quiet.riichiDealIn, null);
      attack = (isLocked ? curve : withStick(curve)).gain[draws]!;
      stats = curve.stats[draws]!;
      plan = hasThreat ? "push" : "build";
    } else if (!hasThreat) {
      const curve = bestRouteOf(quiet);
      attack = curve.gain[draws]!;
      stats = curve.stats[draws]!;
      plan = "build";
    } else {
      const folded = foldOutcome(input.safeTurns ?? { genbutsu: 0, lowRisk: 0 }, input.discard === null);
      const fold = folded.value - FOLD_SHANTEN_COST * input.node.shanten - (hasCalled ? FOLD_CALL_COST : 0);
      const floor = { value: fold, stats: folded.stats };
      const pushed = bestRouteOf({ dealIn: pushRate, riichiDealIn: pushRate, hit: 1, floor });
      const detoured = bestRouteOf({
        dealIn: steady(FUTURE_DEAL_IN.detour), riichiDealIn: pushRate, hit: DETOUR_HIT, floor,
      });
      const [pushValue, detourValue] = [pushed.gain[draws]!, detoured.gain[draws]!];
      policies = { push: pushValue, detour: detourValue, fold };
      attack = Math.max(fold, pushValue, detourValue);
      const isSafeNow = input.danger.length > 0 && input.danger.every(({ label }) => label === "genbutsu");
      if (attack <= fold + 1e-9) plan = "fold";
      else plan = detourValue > pushValue || (isSafeNow && input.node.shanten > 0) ? "detour" : "push";
      stats = plan === "fold" ? folded.stats : (detourValue > pushValue ? detoured : pushed).stats[draws]!;
    }
    attack *= 1 - dealInNow;
    const isBack = input.stepsBack > 0;
    const backCost = !isBack ? 0 : hasCalled ? CALL_BACK_COST : hasThreat ? 0 : input.isOutlined ? ROUGH_STEP_BACK_COST : STEP_BACK_COST;
    const keep = input.discard ? -keepValue(input, hasThreat) - backCost : 0;
    return { id: input.id, total: attack + risk + keep, attack, risk, keep, plan, isBackward: isBack && !hasThreat, dealInNow, forecast: isDetailed ? forecastOf(stats) : null, policies };

    function forecastOf(future: Stats): Forecast {
      const kept = 1 - dealInNow;
      const topLossNow = lossNowOf(topLossTo);
      const win = future[STAT.win]!;
      const normal = win - future[STAT.yakuman]!;
      const perWin = (stat: number) => (win > 0 ? future[stat]! / win : null);
      return {
        win: kept * win,
        dealIn: dealInNow + kept * future[STAT.dealIn]!,
        dealInNow,
        points: perWin(STAT.points),
        han: normal > 0 && normal >= future[STAT.yakuman]! ? future[STAT.han]! / normal : null,
        yaku: yakuIds.map((id, index) => ({ id, chance: perWin(STAT.yaku + index) ?? 0 }))
          .filter(({ chance }) => chance > 0).sort((a, b) => b.chance - a.chance),
        aims: aimsOf(future),
        spread: spreadOf(future),
        mangan: perWin(STAT.mangan) ?? 0,
        haneman: perWin(STAT.haneman) ?? 0,
        top: topNow + topLossNow + kept * future[STAT.top]!,
      };
    }

    function spreadOf(future: Stats): Forecast["spread"] {
      const win = future[STAT.win]!;
      if (win === 0) return null;
      if (future[STAT.yakuman]! > win / 2) return { scores: [[Math.round(future[STAT.points]! / win), 1]], isRough };
      if (isRough) return roughSpreadOf(input.node.hand, input.discard, turnsAlive());
      const scores = [...scoreSlots].flatMap(([points, slot]): [number, number][] => (future[slot]! > 0 ? [[points, future[slot]! / win]] : []));
      return { scores: scores.sort(([a], [b]) => a - b), isRough };
    }

    function aimsOf(future: Stats): Forecast["aims"] {
      const win = future[STAT.win]!;
      const counted = [
        ...yakuIds.map((id, index) => ({ id, win: future[STAT.yaku + index]!, sum: future[STAT.yaku + yakuIds.length + index]! })),
        { id: "commonOnly" as const, win: future[STAT_COMMON]!, sum: future[STAT_COMMON + 1]! },
      ].filter((aim) => aim.win > 0).map((aim) => ({ id: aim.id, share: aim.win / win, points: aim.sum / aim.win }));
      if (counted.length > 0 || win === 0) return counted;
      return farAimsOf({
        hand: input.node.hand, turns: turnsAlive(), points: future[STAT.points]! / win,
        pointsAt: (han, fu, isClosed) => meanOf(han, isClosed, (whole) => totalPoints(pointsFor(whole, fu, isDealer, "ron"))),
      });
    }

    /** 相手が局を終わらせる見込みを引いた、残りのツモの回数 */
    function turnsAlive(): number {
      let [alive, turns] = [1, 0];
      for (let t = draws; t > 0; t--) {
        turns += alive;
        alive *= 1 - othersEnd(t);
      }
      return turns;
    }

    function foldOutcome({ genbutsu, lowRisk }: SafeTurns, isPass: boolean): { value: number; stats: Stats } {
      const covered = isPass ? { genbutsu, lowRisk } : { genbutsu: genbutsu - 1, lowRisk: lowRisk - 1 };
      const stats = noStats();
      let alive = 1;
      let value = 0;
      for (let t = 1; t <= draws; t++) {
        const rate = t <= covered.genbutsu ? 0 : t <= covered.lowRisk ? FUTURE_DEAL_IN.foldLowRisk : FUTURE_DEAL_IN.foldNoSafeTile;
        const dealIn = rate * FOLD_RIICHI_COUNT[threats.length]! * wobble.dealIn;
        value += alive * ((1 - dealIn) * othersEnd(t) * othersWin.gain - dealIn * averageLoss);
        if (isDetailed) {
          stats[STAT.dealIn]! += alive * dealIn;
          stats[STAT.top]! += alive * (dealIn * averageTopLoss + (1 - dealIn) * othersEnd(t) * othersWin.top);
        }
        alive *= (1 - dealIn) * (1 - othersEnd(t));
      }
      return { value, stats };
    }
  }

  /** 捨てる牌の、受け入れと打点にはまだ表れない使いみち */
  function keepValue({ discard, node }: EvaluationInput, hasThreat: boolean): number {
    if (!discard || node.shanten <= 0) return 0;
    const kind = kindOf(discard);
    const counts = countKinds(node.hand.concealed);
    const isAlone = counts[kind] === 0 && [-2, -1, 1, 2].every((offset) => {
      const near = shifted(kind, offset);
      return near === null || counts[near] === 0;
    });
    if (!isAlone) return 0;
    const early = Math.min(1, node.shanten / 3) * (hasThreat ? 0.5 : 1);
    return (isHonor(kind) ? honorKeepValue(kind) : isNearDora(kind) ? KEEP_VALUE.dora : 0) * early;
  }

  function honorKeepValue(kind: TileKind): number {
    const seat = 27 + ((me - view.dealer + 4) % 4);
    const isYakuhai = isDragon(kind) || kind === seat || kind === 27 + view.roundWind;
    const alive = Math.max(0, sight.unseen[kind]! - 1) / 2;
    return (isYakuhai ? alive * KEEP_VALUE.yakuhai : 0) + Math.min(2, discardedCount(sight, kind)) * KEEP_VALUE.safeHonor;
  }

  function isNearDora(kind: TileKind): boolean {
    return view.doraIndicators.map(doraKindOf).some((dora) =>
      dora === kind || [-2, -1, 1, 2].some((offset) => shifted(kind, offset) === dora));
  }

  return { evaluate };
}

/** この巡に、ほかの人どうしで局が終わる割合 */
export const othersEndAt = (riichis: number, turn: number): number => (riichis > 0 ? RIICHI_ENDS[riichis]! : OTHERS_END_BY_TURN[Math.min(turn, OTHERS_END_BY_TURN.length - 1)]!);

/** ほかの人がアガったときの、点の動きと割合。自分は放銃していない */
export function winsOf(standing: Standing, winner: PlayerIndex): { share: number; settled: Settlement }[] {
  const value = (method: "ron" | "tsumo") => pointsFor(TYPICAL_WIN.han, TYPICAL_WIN.fu, winner === standing.dealer, method, 0);
  return [
    ...PLAYERS.filter((player) => player !== winner && player !== standing.me).map((from) =>
      ({ share: RON_CHANCE / (RON_CHANCE + 1) / 2, settled: settleWin(standing, winner, from, value("ron")) })),
    { share: 1 / (RON_CHANCE + 1), settled: settleWin(standing, winner, null, value("tsumo")) },
  ];
}

function withNoten({ scores, me }: Standing, change: number): Standing["scores"] {
  const next: Standing["scores"] = [...scores];
  for (const player of PLAYERS) next[player] += player === me ? change : -change / 3;
  return next;
}

/** 国士無双だけが最も近い手。メンツや孤立牌の話が通じない */
export function isKokushiHand(hand: Hand): boolean {
  if (hand.melds.length > 0) return false;
  const { kokushi, standard, chiitoi } = core.shanten(hand);
  return kokushi !== null && kokushi < standard && (chiitoi === null || kokushi < chiitoi);
}

/** 届くアガリがすべて役満か */
export function isYakumanHand(node: HandNode, view: PlayerView): boolean {
  if (!node.draws && node.shanten > 0) return (outlineValue(node.hand, view)?.yakuman ?? 0) > 0;
  const values = [...leavesOf(node)].flatMap(({ waits }) => waits).filter(({ count }) => count > 0)
    .flatMap(({ ron, tsumo }) => [ron, tsumo]).filter((value) => value !== null);
  return values.length > 0 && values.every(({ yakuman }) => yakuman > 0);
}

const HONOR_YAKU_PAIR = 0.5;

/** 展開しない手の打点の見積もり。リーチ、ドラ、確定した役と近い役で見る */
export function outlineValue(hand: Hand, view: PlayerView): LeafValue | null {
  if (isKokushiHand(hand)) return { han: 0, fu: 0, yakuman: 1, points: 0, yaku: ["kokushi"] };
  return formValue(hand, view);
}

/** 国士無双を狙わないときの打点の見積もり */
function formValue(hand: Hand, view: PlayerView): LeafValue | null {
  const tiles = tilesOf(hand);
  const counts = countKinds(tiles);
  const isClosed = hand.melds.every((meld) => meld.type === "ankan");
  const seat = 27 + ((view.me - view.dealer + 4) % 4);
  let yaku = 0;
  counts.forEach((count, kind) => {
    const weight = (isDragon(kind) ? 1 : 0) + (kind === seat ? 1 : 0) + (kind === 27 + view.roundWind ? 1 : 0);
    if (count >= 3) yaku += weight;
    else if (count === 2) yaku += weight * HONOR_YAKU_PAIR;
  });
  const yaochu = tiles.filter((tile) => isYaochu(kindOf(tile))).length;
  const isTanyaoOpen = hand.melds.every((meld) => meld.tiles.every((tile) => !isYaochu(kindOf(tile))));
  if (yaochu <= 2 && isTanyaoOpen) yaku += 1 - yaochu * 0.3;
  const suits = [0, 1, 2].map((suit) => tiles.filter((tile) => Math.floor(kindOf(tile) / 9) === suit).length);
  const isFlush = tiles.length - Math.max(...suits) - tiles.filter((tile) => isHonor(kindOf(tile))).length <= 1;
  if (isFlush) yaku += isClosed ? 2.5 : 1.8;
  if (!isClosed && yaku < 0.4) return null;
  const now = Math.max(1, yaku + (isClosed ? 1 : 0) + countDora(tiles, view.doraIndicators));
  const han = now + (isClosed ? Math.max(0, HAN_TO_COME.base - HAN_TO_COME.perHan * (now - 1)) : 0);
  return { han, fu: 30, yakuman: 0, points: 0, yaku: [] };
}


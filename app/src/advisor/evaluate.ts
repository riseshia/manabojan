import { core } from "@core";
import type { Hand, PlayerIndex, PlayerView, TileFace, TileKind, WinValue, YakuId } from "@contract";
import {
  BIG_LOSS_AVERSION, BIG_LOSS_POINTS, CALL_BACK_COST, CALL_CHANCE, DETOUR_HIT, DRAW_TENPAI_WALL, FOLD_CALL_COST, FOLD_RIICHI_COUNT, FOLD_SHANTEN_COST,
  FUTURE_DEAL_IN, HAN_TO_COME, KEEP_VALUE, LOSS_POINTS, MIN_WALL_FOR_RIICHI, OTHERS_END_BY_TURN, QUIET_DEAL_IN, RIICHI_ENDS, RIICHI_EXTRA_HAN, RON_CHANCE, STEP_BACK_COST, TENPAI_HOLD, TYPICAL_UKEIRE, TYPICAL_WIN, WAIT_AVAILABILITY,
  WIDENING, WIDTH_CARRY, type Wobble,
} from "./constants";
import type { Exposure } from "./dealIn";
import { type HandNode, type LeafValue, type LeafWait, type Widening, leavesOf } from "./handGraph";
import {
  type Standing, afterRiichi, currentTopChance, currentValue, pointsFor, settleWin, settledTopChance, settledValue, totalPoints,
} from "./scoring";
import { type Sight, discardedCount } from "./sight";
import {
  PLAYERS, countDora, countKinds, doraKindOf, isDragon, isHonor, isYaochu, kindOf, shifted, tilesOf,
} from "./tiles";
import type { DangerByOpponent, Forecast, Plan, SafeTurns, Style } from "./types";

/** 평가에 필요한 후보의 사실 */
export type EvaluationInput = {
  id: string;
  node: HandNode;
  /** 이 손이 넓어지는 쯔모. 앞으로의 손에는 평균값을 쓴다 */
  widenings: Widening[];
  /**
   * 후보마다 다른 방법으로 재면 샹텐이 다른 후보를 견줄 수 없다. 가장 가까운 후보도 2샹텐 이상이면
   * 전부 어림으로, 1샹텐 이하가 있으면 닿는 데까지 전개해서 잰다.
   */
  isOutlined: boolean;
  /** 샹텐이 가장 낮은 후보보다 뒤로 가는 샹텐 수 */
  stepsBack: number;
  discard: TileFace | null;
  isRiichi: boolean;
  danger: DangerByOpponent[];
  /** 이 타패가 상대 셋에게 쏘일 확률. 리치하지 않은 사람도 들어 있다. 버리지 않으면 빈 배열 */
  exposures: Exposure[];
  safeTurns: SafeTurns | null;
  /** 지금 화료하는 후보만 */
  win: { value: WinValue; from: PlayerIndex | null } | null;
};

/** 바꿔 가며 다시 평가하는 조건 */
export type Scenario = {
  style: Style;
  standing: Standing;
  wobble: Wobble;
  /** 텐파이 후보의 대기 장수에 더하는 값 */
  extraWaits: number;
};

export type Evaluation = {
  id: string;
  /** 아래 셋의 합. 단위는 순위 가치 */
  total: number;
  attack: number;
  risk: number;
  keep: number;
  plan: Plan;
  /** 피할 위협도 없는데 샹텐을 되돌린다 */
  isBackward: boolean;
  /** 이번 타패로 방총할 확률 */
  dealInNow: number;
  /** isDetailed일 때만 */
  forecast: Forecast | null;
  /** 다음 턴부터의 방침마다 매긴 값. 리치자가 없거나 이미 리치했으면 null */
  policies: { push: number; detour: number; fold: number } | null;
};

const RIICHI_COST = 1000;
const WIDENING_DEPTH = 3;

/** 이 손이 앞으로 거칠 샹텐마다의 유효패 장수. [0]은 텐파이의 대기 장수 */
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

/**
 * 남은 쯔모 수 t마다의 값. gain으로 가장 좋은 길을 고르고, stats는 고른 길에서 벌어질 일의 확률을 함께 나른다.
 * 그래서 화면에 내는 확률이 순위와 어긋나지 않는다.
 */
type Curve = { gain: number[]; stats: Stats[] };
/** 자의 점수. 친은 1.5배 */
const MANGAN_POINTS = 8000;
const HANEMAN_POINTS = 12000;
/** [화료, 방총, 화료 점수, 역만이 아닌 화료의 판수, 1등 확률의 변화, 역만, 만관 이상, 하네만 이상, 역마다의 확률…]. 순위만 구할 때는 화료뿐이다 */
type Stats = number[];
/** 접었을 때의 값. 손을 살리는 길이 이보다 나빠지면 접는다. null이면 접지 않는다 */
type Floor = { value: number; stats: Stats } | null;
/** 앞으로 뽑을 횟수가 t번 남은 턴에 내가 방총하는 비율. 이번 타패는 따로 세므로 다음 턴부터다 */
type DealIn = (t: number) => number;
const STAT = { win: 0, dealIn: 1, points: 2, han: 3, top: 4, yakuman: 5, mangan: 6, haneman: 7, yaku: 8 } as const;

function addScaled(into: Stats, from: Stats, scale: number): void {
  for (let i = 0; i < into.length; i++) into[i]! += from[i]! * scale;
}

/** 앞으로 뽑을 수 있는 횟수. 울면 바로 버리므로 다음 쯔모는 한 바퀴 뒤다 */
export function drawsLeft({ wallCount, respondingTo, me }: PlayerView, isPass: boolean): number {
  const distance = isPass && respondingTo ? (me - respondingTo.from + 4) % 4 : 4;
  return wallCount < distance ? 0 : Math.floor((wallCount - distance) / 4) + 1;
}

/** 앞으로 텐파이한 순간에 리치할 수 있는가. 가장 빨리 텐파이해도 패산이 모자라면 할 수 없다 */
export function canStillRiichi(view: PlayerView, shanten: number, isPass: boolean): boolean {
  if (view.scores[view.me] < RIICHI_COST || view.players[view.me].riichi.status !== "none") return false;
  // 마지막 쯔모 뒤에 남는 장수에서 거슬러 센다.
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

export function createEvaluator(sight: Sight) {
  const { view, unseenTotal, threats } = sight;
  const { me } = view;
  const turn = currentTurn(view);
  const myRiver = new Set(view.players[me].river.map(({ tile }) => kindOf(tile)));
  const isLocked = view.players[me].riichi.status !== "none";

  const outlines = new Map<HandNode, LeafValue | null>();
  function outlineOf(node: HandNode): LeafValue | null {
    const known = outlines.get(node);
    if (known !== undefined) return known;
    const value = outlineValue(node.hand, view);
    outlines.set(node, value);
    return value;
  }

  /** 리치 중에 론을 넘기면 그 국이 끝날 때까지 론할 수 없다 */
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
        yaku: value.yaku.map(({ id }) => ({ id, chance: 1 })), top: settledTopChance(settled, me),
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
    const statCount = isDetailed ? STAT.yaku + yakuIds.length : 1;
    const noStats = (): Stats => new Array<number>(statCount).fill(0);

    /** 정수가 아닌 판은 양옆의 판으로 나눠 평균한다 */
    function atHan(han: number, of: (han: number) => number): number {
      const whole = Math.floor(han);
      return whole === han ? of(han) : of(whole) * (whole + 1 - han) + of(whole + 1) * (han - whole);
    }

    /** リーチなら、一発と裏ドラで付く翻の割合で平均する */
    function meanOf(han: number, isRiichi: boolean, of: (han: number) => number): number {
      if (!isRiichi) return atHan(han, of);
      return RIICHI_EXTRA_HAN.reduce<number>((sum, share, extra) => sum + share * atHan(han + extra, of), 0);
    }

    /** 이 값으로 화료할 때의 stats */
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
      // 역만은 판으로 세지 않는다.
      if (value.yakuman > 0) stats[STAT.yakuman] = 1;
      else stats[STAT.han] = mix((han) => han);
      const reaches = (points: number) => mix((han) => (totalPoints(pay(han)) >= points * (isDealer ? 1.5 : 1) ? 1 : 0));
      stats[STAT.mangan] = reaches(MANGAN_POINTS);
      stats[STAT.haneman] = reaches(HANEMAN_POINTS);
      stats[STAT.top] = mix(topAt) - topNow;
      for (const id of value.yaku) stats[yakuSlots.get(id)!] = 1;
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

    /** 이 사람에게 쏘였을 때 1등 확률의 변화 */
    function topLossTo(player: PlayerIndex, kind: Exposure["loss"] = "riichi"): number {
      return lossPoints(player, kind).reduce((sum, [points, share]) =>
        sum + share * (settledTopChance(settleWin(standing, player, me, { ron: points }), me) - topNow), 0);
    }

    const losses = new Map(opponents.map((player) => [player, lossTo(player)]));
    const threatened = threats.length > 0 ? threats : opponents;
    const averageLoss = threatened.reduce<number>((sum, player) => sum + losses.get(player)!, 0) / threatened.length;
    const averageTopLoss = isDetailed ? threatened.reduce<number>((sum, player) => sum + topLossTo(player), 0) / threatened.length : 0;
    /** 앞으로 뽑을 횟수가 t번 남은 턴에 남이 국을 끝내는 비율 */
    const othersEnd = (t: number) =>
      threats.length > 0 ? RIICHI_ENDS[threats.length]!
        : OTHERS_END_BY_TURN[Math.min(turn + draws - t, OTHERS_END_BY_TURN.length - 1)]!;
    const stickLoss = now - currentValue(afterRiichi(standing), style);
    const hasThreat = threats.length > 0;
    /** 남끼리 국을 끝냈을 때의 평균. 나는 화료하지 못했으니 대개 손해고, 마지막 국이면 지금 등수로 끝난다 */
    const othersWin = { gain: 0, top: 0 };
    for (const winner of threatened) {
      const value = (method: "ron" | "tsumo") => pointsFor(TYPICAL_WIN.han, TYPICAL_WIN.fu, winner === standing.dealer, method, 0);
      const outcomes = [
        ...opponents.filter((player) => player !== winner).map((from) =>
          ({ share: RON_CHANCE / (RON_CHANCE + 1) / 2, settled: settleWin(standing, winner, from, value("ron")) })),
        { share: 1 / (RON_CHANCE + 1), settled: settleWin(standing, winner, null, value("tsumo")) },
      ];
      for (const { share, settled } of outcomes) {
        othersWin.gain += (share * (settledValue(settled, me, style) - now)) / threatened.length;
        if (isDetailed) othersWin.top += (share * (settledTopChance(settled, me) - topNow)) / threatened.length;
      }
    }
    const tenpaiBonus =
      (currentValue({ ...standing, scores: withNoten(standing, 1500) }, style) -
        currentValue({ ...standing, scores: withNoten(standing, -1000) }, style)) * TENPAI_HOLD;

    /** 한 턴을 화료 없이 넘긴 뒤의 값 */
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

    /** riichiLater를 주면 다마로 두다가 나중에 리치하는 선택도 넣는다 */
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

    function outlineCurve(node: HandNode, dealIn: DealIn, hit: number, floor: Floor): Curve {
      const value = outlineOf(node);
      const canRiichi = node.isMenzen;
      const widths = widthsAhead(node);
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

    type Stage = { shanten: number; width: number; hit: number; /** null이면 평균값 */ widenings: Widening[] | null };

    /**
     * 샹텐이 하나 줄기를 기다리는 손. 기다리는 동안 손이 넓어지는 것도 센다.
     * 이걸 빼면 좁은 1샹텐이 실제보다 나빠 보여, 일부러 샹텐을 되돌리는 타패가 이긴다.
     */
    function advance(steps: { rate: number; curves: Curve[] }[], stage: Stage, dealIn: DealIn, floor: Floor): Curve {
      const total = steps.reduce((sum, { rate }) => sum + rate, 0);
      // 유효패를 뽑았을 때의 평균값. 손이 넓어져도 이 값은 같다고 본다.
      const reached: Curve = { gain: [], stats: [] };
      for (let t = 0; t < draws; t++) {
        let gain = 0;
        const stats = noStats();
        for (const { rate, curves } of steps) {
          const best = curves.reduce((a, b) => (b.gain[t]! > a.gain[t]! ? b : a));
          gain += (rate / total) * best.gain[t]!;
          addScaled(stats, best.stats[t]!, rate / total);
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
     * [다마, 리치]. 리치할 수 없거나 돌아가는 중이면 다마뿐이다.
     * 다마로 두어도 다음 턴에 리치할 수 있으므로 순위에는 그 길을 넣는다. 다만 지금 다마를 고른 후보의 예측에는 넣지 않는다(isDamaOnly).
     * 섞으면 론할 수 없는 다마의 화료율이 리치와 거의 같아 보인다.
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
      const curve = curveOf(input.node, quiet);
      attack = curve.gain[draws]!;
      stats = curve.stats[draws]!;
      plan = "build";
    } else {
      const folded = foldOutcome(input.safeTurns ?? { genbutsu: 0, lowRisk: 0 }, input.discard === null);
      const fold = folded.value - FOLD_SHANTEN_COST * input.node.shanten - (hasCalled ? FOLD_CALL_COST : 0);
      const floor = { value: fold, stats: folded.stats };
      const pushed = curveOf(input.node, { dealIn: pushRate, riichiDealIn: pushRate, hit: 1, floor });
      const detoured = curveOf(input.node, {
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
    const backCost = !isBack ? 0 : hasCalled ? CALL_BACK_COST : hasThreat ? 0 : STEP_BACK_COST;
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
        mangan: perWin(STAT.mangan) ?? 0,
        haneman: perWin(STAT.haneman) ?? 0,
        top: topNow + topLossNow + kept * future[STAT.top]!,
      };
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

  /** 버리는 패의, 유효패와 타점에는 아직 잡히지 않는 쓸모 */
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

function withNoten({ scores, me }: Standing, change: number): Standing["scores"] {
  const next: Standing["scores"] = [...scores];
  for (const player of PLAYERS) next[player] += player === me ? change : -change / 3;
  return next;
}

/** 국사무쌍으로만 가장 가까운 손. 몸통이나 고립패를 따지는 말이 통하지 않는다 */
export function isKokushiHand(hand: Hand): boolean {
  if (hand.melds.length > 0) return false;
  const { kokushi, standard, chiitoi } = core.shanten(hand);
  return kokushi !== null && kokushi < standard && (chiitoi === null || kokushi < chiitoi);
}

/** 닿을 수 있는 화료가 모두 역만인가 */
export function isYakumanHand(node: HandNode, view: PlayerView): boolean {
  if (!node.draws && node.shanten > 0) return (outlineValue(node.hand, view)?.yakuman ?? 0) > 0;
  const values = [...leavesOf(node)].flatMap(({ waits }) => waits).filter(({ count }) => count > 0)
    .flatMap(({ ron, tsumo }) => [ron, tsumo]).filter((value) => value !== null);
  return values.length > 0 && values.every(({ yakuman }) => yakuman > 0);
}

const HONOR_YAKU_PAIR = 0.5;

/** 전개하지 않는 손의 타점 어림: 리치, 도라, 확정되거나 가까운 역 */
export function outlineValue(hand: Hand, view: PlayerView): LeafValue | null {
  if (isKokushiHand(hand)) return { han: 0, fu: 0, yakuman: 1, points: 0, yaku: ["kokushi"] };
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


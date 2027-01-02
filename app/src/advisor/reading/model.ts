import { type Tables, bandOf, callCellOf, classOf, waitCellOf, waitClassOf } from "./tables";
import type { TileKind } from "@contract";

const KINDS = 34;
export const OPPONENTS = 3;
export const RIICHI_STICK = 1000;
/** 相手のリーチがまだない場面と、掛かっている場面 */
export const QUIET = 0;
export const THREAT = 1;
export const MODES = 2;
export type Mode = typeof QUIET | typeof THREAT;

/** 牌の種類ごとの、放銃する確率と、そのとき払う点の平均 */
export type Risk = { rate: Float64Array; loss: Float64Array };
export type ModelInput = {
  tables: Tables;
  unseen: ArrayLike<number>;
  /** 次の番までに、ほかの人が引く枚数。打牌の後は3 */
  before: number;
  wallCount: number;
  /** 相手三人の手にある枚数(晒した牌は数えない) */
  opponentTiles: number;
  /** 今の打牌を含めた、自分の打牌の回数 */
  turn: number;
  seatWind: number;
  roundWind: number;
  honba: number;
  deposits: number;
  isThreatened: boolean;
  canRiichi: boolean;
  /** 何も切らずに次の番を待つところから始めるか。自分が次に切るまでリーチできない */
  isPassing: boolean;
  /** 次に自分がツモって切るまでの、同巡フリテンの中から始めるか */
  isFuriten: boolean;
  river: readonly TileKind[];
  riskNow: Risk;
  /** 巡目と場面を決めたときの危険 */
  riskAt: (turn: number, mode: Mode) => Risk;
  /** オリているあいだの、一巡ごとの放銃の割合 */
  foldRates: readonly [quiet: number, threat: number];
};

/** 自分の番が来るまでの、ほかの人の打牌。countはロンできる数、sidesとhasLeftは鳴ける人、isLastは最後が河底か */
export type Cycle = { count: number; sides: number; hasLeft: boolean; isLast: boolean };
const FULL_CYCLE: Cycle = { count: OPPONENTS, sides: OPPONENTS - 1, hasLeft: true, isLast: false };

/** 一つの局面の、相手の動きの見込み。手にはよらない */
export type Model = ReturnType<typeof createModel>;

export function createModel(input: ModelInput) {
  const { tables, unseen, before, wallCount, turn, seatWind, roundWind, honba, deposits, isThreatened, riskAt, foldRates } = input;
  const total = Array.from(unseen).reduce((sum, count) => sum + count, 0);
  const isDealer = seatWind === 0;
  const honbaPoints = honba * 300;
  /** 自分に残るツモの回数 */
  const draws = drawsIn(wallCount, before);
  const turns = Array.from({ length: draws + 1 }, (_, left) => turn + draws - left);
  const pace = (table: number[][], row: number, left: number) => table[row]![Math.min(table[row]!.length - 1, turns[left]!)]!;
  const risks = turns.map((each) => [riskAt(each, QUIET), riskAt(each, THREAT)] as const);
  const meanRisks = risks.map((both) => both.map(({ rate, loss }) => {
    let [rates, losses] = [0, 0];
    for (let kind = 0; kind < KINDS; kind++) {
      rates += unseen[kind]! * rate[kind]!;
      losses += unseen[kind]! * rate[kind]! * loss[kind]!;
    }
    return { rate: rates / total, loss: rates > 0 ? losses / rates : 0 };
  }));
  const kinds = Array.from({ length: KINDS }, (_, kind) => kind);
  const classes = kinds.map((kind) => classOf(kind, seatWind, roundWind));
  const callRates = (table: number[]) => [0, 1, 2].map((calls) => [QUIET, THREAT].map((mode) => turns.map((each) =>
    Float64Array.from(classes, (tileClass) => table[callCellOf(calls, tileClass, bandOf(each), mode === THREAT)]!))));
  const waitRates = [false, true].map((isRiichi) => [QUIET, THREAT].map((mode) =>
    Float64Array.from(kinds, (kind) => tables.wait[waitCellOf(isRiichi, waitClassOf(kind), mode === THREAT)]!)));
  const endLoss = [QUIET, THREAT].map((mode) => tables.endLoss[mode * 2 + Number(isDealer)]! + honbaPoints / 3);
  const drawLoss = [0, 1].map((tenpai) => [QUIET, THREAT].map((mode) => tables.drawLoss[tenpai * 2 + mode]!));
  const bonus = honbaPoints + deposits * RIICHI_STICK;
  /** 自分の最後のツモの後に、ほかの人が引いて切る数。ツモが残っていなければ、今から山がなくなるまで */
  const tail = draws > 0 ? (wallCount - before - 1) % (OPPONENTS + 1) : Math.min(before, wallCount);
  const lastCycle: Cycle = { count: tail, sides: Math.max(0, tail - 1), hasLeft: false, isLast: tail > 0 };
  const model = {
    ...input, total, draws, isDealer, honbaPoints, bonus,
    /** アガったときに付く本場と供託。まだだれもリーチしていなければ、これから掛かるリーチの棒も入る */
    bonusIn: [bonus, bonus + (isThreatened ? 0 : RIICHI_STICK)] as const,
    /** 残りのツモがleftのときの、次の自分の番まで */
    cycleOf: (left: number): Cycle => (left === 0 ? lastCycle : FULL_CYCLE),
    /** 決めてから最初の自分の番まで */
    firstCycle: draws === 0 ? lastCycle : { count: before, sides: Math.max(0, before - 1), hasLeft: before > 0, isLast: false },
    /** 自分の最後のツモが海底か */
    isLastDraw: (left: number) => left === 1 && tail === 0,
    risks, meanRisks, waitRates, endLoss, drawLoss,
    /** [鳴いた回数][場面][残りのツモ][牌] */
    ponRates: callRates(tables.pon), chiRates: callRates(tables.chi),
    /** [自分のリーチ][残りのツモ] */
    riichiRates: [0, 1].map((own) => turns.map((_, left) => Math.min(0.95, pace(tables.riichiRates, own, left)))),
    /** [自分のリーチ][場面][残りのツモ] */
    endRates: [0, 1].map((own) => [QUIET, THREAT].map((mode) => turns.map((_, left) => Math.min(0.95, pace(tables.endRates, own * 2 + mode, left))))),
  };
  /** オリた後の値と放銃率。[場面][残りのツモ] */
  const folds = { values: [[], []] as [number[], number[]], dealIns: [[], []] as [number[], number[]] };
  for (let left = 0; left <= draws; left++) for (const mode of [THREAT, QUIET] as const) {
    if (left === 0) {
      const share = tail / OPPONENTS;
      const end = model.endRates[0]![mode]![0]! * share;
      const change = mode === QUIET ? model.riichiRates[0]![0]! * share : 0;
      folds.values[mode].push(-end * endLoss[mode]! - (1 - end) * ((1 - change) * drawLoss[0]![mode]! + change * drawLoss[0]![THREAT]!));
      folds.dealIns[mode].push(0);
      continue;
    }
    const end = model.endRates[0]![mode]![left]!;
    const change = mode === QUIET ? model.riichiRates[0]![left]! : 0;
    const rate = foldRates[mode];
    const next = (list: [number[], number[]], lost: number) => {
      const after = (each: Mode) => rate * lost + (1 - rate) * list[each][left - 1]!;
      return (1 - end) * ((1 - change) * after(mode) + change * after(THREAT));
    };
    folds.values[mode].push(-end * endLoss[mode]! + next(folds.values, -meanRisks[left]![mode]!.loss));
    folds.dealIns[mode].push(next(folds.dealIns, 1));
  }
  return { ...model, folds };
}

/** 山の残りと、先に引く人数から、自分が引ける回数 */
export const drawsIn = (wallCount: number, before: number) => (wallCount > before ? Math.floor((wallCount - before - 1) / 4) + 1 : 0);
/** 一巡に3人が一枚ずつ切るとき、count枚ある牌が一枚でも出る割合(均等に切られるとして) */
export const appearance = (count: number, total: number) => 1 - (1 - count / total) ** OPPONENTS;

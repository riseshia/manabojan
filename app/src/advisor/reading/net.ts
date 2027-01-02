import type { Graph } from "./graph";
import type { MeldSet } from "./melds";
import { type Mode, MODES, type Model, QUIET, THREAT } from "./model";
import type { Leaf } from "./policy";
import { NEED_SIZE, mergeNeeds, missingFor, needs, specialShantens, suitIdOf } from "./suits";
import type { TileKind } from "@contract";
import { hasYakuHope } from "./yakuHope";

const KINDS = 34;
/** 残りのツモは、これより多ければ同じとみなす */
const MAX_LEFT = 18;
/** 一つの手から出す値の並び。[残りのツモ - 1][場面] */
const SPAN = MAX_LEFT * MODES;
/** 網の出す値の順 */
const HEADS = { gain: 0, win: 1, paid: 2, dealIn: 3, tenpai: 4, fold: 5 } as const;
/** 点の単位。学ぶときの値の大きさをそろえる */
const POINT_UNIT = 1000;
const FEATURES = 45;
/**
 * 学んだ手の98%は、4面子1雀頭までのシャンテンがこれ以下。
 * その先では、アガる割合と点を別々に伸ばして当てるので、割合だけが0に近づき、割った点が役満より高くもなる
 */
const LEARNED_SHANTEN = 3;

/** 手によらない、局面の数字 */
type Situation = {
  seatWind: number; roundWind: number; isThreatened: boolean; draws: number; bonus: number; total: number;
  dora: number[]; reds: TileKind[]; unseen: number[];
  /** リーチが掛かった場面の、牌ごとの放銃率(真ん中の巡) */
  danger: number[]; meanDanger: number;
  /** オリたときの値。[場面][残りのツモ] */
  folds: number[][];
};
export function situationOf({ seatWind, roundWind, isThreatened, draws, bonus, total, unseen, risks, meanRisks, folds }: Model, dora: ArrayLike<number>, reds: TileKind[]): Situation {
  const middle = draws >> 1;
  return {
    seatWind, roundWind, isThreatened, draws, bonus, total, dora: Array.from(dora), reds, unseen: Array.from(unseen),
    danger: Array.from(risks[middle]![THREAT].rate), meanDanger: meanRisks[middle]![THREAT]!.rate, folds: folds.values,
  };
}

type Hand = { concealed: Uint8Array; melds: MeldSet; shanten: number; /** シャンテンが進む牌の、残りの枚数 */ improving: Uint8Array };
const halves = new Uint8Array(NEED_SIZE * 2);

/** 手を、学習で使う数字の並びにし、4面子1雀頭までのシャンテンを返す */
function fillFeatures({ concealed, melds: { melds, counts, isMenzen }, shanten, improving }: Hand, { seatWind, roundWind, isThreatened, draws, bonus, total, dora, reds, unseen, danger, meanDanger }: Situation, into: Float32Array): number {
  const isYakuhai = (kind: TileKind) => kind >= 31 || kind === 27 + seatWind || kind === 27 + roundWind;
  let [doras, triplets, livePairs, deadPairs, yaochu, honors, pairs, sets, safe, safest] = [0, 0, 0, 0, 0, 0, 0, 0, 0, 1];
  let [acceptance, kinds, yaochuAcceptance] = [0, 0, 0];
  const bySuit = [0, 0, 0];
  for (let kind = 0; kind < KINDS; kind++) {
    const own = concealed[kind]!;
    const all = own + counts[kind]!;
    const left = improving[kind]!;
    const isYaochu = kind >= 27 || kind % 9 === 0 || kind % 9 === 8;
    if (left > 0) {
      acceptance += left;
      kinds++;
      if (isYaochu) yaochuAcceptance += left;
    }
    if (all === 0) continue;
    doras += all * dora[kind]!;
    if (kind < 27) bySuit[(kind / 9) | 0]! += all;
    else honors += all;
    if (isYakuhai(kind)) {
      if (all >= 3) triplets++;
      else if (all === 2) {
        if (unseen[kind]! > 0) livePairs++;
        else deadPairs++;
      }
    }
    if (own === 0) continue;
    if (isYaochu) yaochu += own;
    if (own >= 3) sets++;
    else if (own === 2) pairs++;
    if (danger[kind]! < meanDanger / 2) safe += own;
    safest = Math.min(safest, danger[kind]!);
  }
  let [runs, open, closed] = [0, 0, 0];
  for (let suit = 0; suit < 3; suit++) for (let rank = 0; rank < 8; rank++) {
    const at = suit * 9 + rank;
    if (concealed[at] === 0) continue;
    const [next, third] = [concealed[at + 1]! > 0, rank < 7 && concealed[at + 2]! > 0];
    if (next && third) runs++;
    else if (next) {
      if (rank > 0 && rank < 7) open++;
      else closed++;
    } else if (third) closed++;
  }
  let [hasSimpleMelds, calls] = [1, 0];
  for (const { type, kind } of melds) {
    if (type !== "ankan") calls++;
    if (type === "chi" ? kind % 9 === 0 || kind % 9 === 6 : kind >= 27 || kind % 9 === 0 || kind % 9 === 8) hasSimpleMelds = 0;
  }
  const owned = (kind: TileKind) => Number(concealed[kind]! + counts[kind]! > 0);
  let [straight, triple] = [0, 0];
  for (let suit = 0; suit < 3; suit++) {
    let sum = 0;
    for (let rank = 0; rank < 9; rank++) sum += owned(suit * 9 + rank);
    straight = Math.max(straight, sum);
  }
  for (let rank = 0; rank < 7; rank++) {
    let sum = 0;
    for (let suit = 0; suit < 3; suit++) for (let offset = 0; offset < 3; offset++) sum += owned(suit * 9 + rank + offset);
    triple = Math.max(triple, sum);
  }
  const [a, b, c, d] = [suitIdOf(concealed, 0), suitIdOf(concealed, 1), suitIdOf(concealed, 2), suitIdOf(concealed, 3)];
  mergeNeeds(needs, a * NEED_SIZE, needs, b * NEED_SIZE, halves, 0);
  mergeNeeds(needs, c * NEED_SIZE, needs, d * NEED_SIZE, halves, NEED_SIZE);
  const standard = missingFor(4 - melds.length, halves, 0, halves, NEED_SIZE) - 1;
  const special = melds.length === 0 ? specialShantens(a, b, c, d)[0] : 6;
  const held = bySuit[0]! + bySuit[1]! + bySuit[2]! + honors;
  const flush = Math.max(bySuit[0]!, bySuit[1]!, bySuit[2]!) + honors;
  const ownReds = reds.reduce((sum, kind) => sum + owned(kind), 0);
  const share = (acceptance / total) * 5;
  const simple = hasSimpleMelds * Math.max(0, 1 - yaochu / 5);
  const open4 = Number(!isMenzen);
  const isHopeful = Number(isMenzen || hasYakuHope(concealed, { melds, counts, isMenzen }, seatWind, roundWind));
  let at = 0;
  const push = (value: number) => { into[at++] = value; };
  for (let each = 1; each <= 3; each++) push(Number(shanten === each));
  push(Math.max(0, shanten - 3));
  push(open4); push(calls / 3); push(share); push(share * share); push(kinds / 10); push((yaochuAcceptance / total) * 5);
  push(share * Number(shanten === 1)); push(share * Number(shanten === 2)); push(share * open4);
  push(Math.min(6, doras + ownReds) / 4); push(ownReds); push(Number(doras + ownReds === 0));
  push(triplets); push(livePairs); push(deadPairs); push(Number(triplets > 0) * open4); push(Number(livePairs > 0) * open4);
  push(yaochu / 8); push(simple); push(simple * open4); push(flush / held); push(Number(flush === held)); push(Math.max(0, flush - 9) / 4);
  push(honors / 6); push(pairs / 4); push(sets / 3); push((special - shanten) / 4); push((standard - shanten) / 3);
  push(runs / 3); push(open / 3); push(closed / 3); push(straight / 9); push(triple / 9); push(isHopeful);
  push(safe / 8); push(safest * 10); push(Number(seatWind === 0)); push(meanDanger * 10); push(bonus / 3000); push(Number(isThreatened)); push(draws / 18);
  return standard;
}

/** 隠れ層が一つの小さな網。行列は行ごとに並べる */
export type NetWeights = { means: number[]; scales: number[]; hidden: number; first: number[]; firstBias: number[]; /** [HEADSの順] */ last: number[][]; lastBias: number[][] };

export function createNetLeaf(graph: Graph, situation: Situation, { means, scales, hidden, first, firstBias, last, lastBias }: NetWeights): Leaf {
  // 特徴も隠れ層も0が多い。0でない列だけを足せるように、正規化を重みに畳み込み、入る側ごとに並べ替える。
  const size = means.length;
  const weights = new Float32Array(size * hidden);
  const bias = Float32Array.from(firstBias);
  for (let unit = 0; unit < hidden; unit++) for (let each = 0; each < size; each++) {
    const weight = first[unit * size + each]! * scales[each]!;
    weights[each * hidden + unit] = weight;
    bias[unit]! -= weight * means[each]!;
  }
  const tails = last.map((each) => Float32Array.from(each, (_, at) => each[(at % SPAN) * hidden + Math.floor(at / SPAN)]!));
  const tailBias = lastBias.map((each) => Float32Array.from(each));
  const x = new Float32Array(FEATURES);
  const count = graph.size - graph.expanded;
  const units = new Float32Array(count * hidden);
  const gains = new Float32Array(count * SPAN);
  const isKnown = new Uint8Array(count);
  const isLearned = new Uint8Array(count);
  const improving = new Uint8Array(KINDS);
  const modes = situation.isThreatened ? [THREAT] : [QUIET, THREAT];

  function prepare(state: number): number {
    const at = state - graph.expanded;
    if (isKnown[at]) return at;
    isKnown[at] = 1;
    graph.improvingIn(state, improving);
    const standard = fillFeatures({ ...graph.handOf(state), shanten: graph.shanten[state]!, improving }, situation, x);
    isLearned[at] = Number(standard <= LEARNED_SHANTEN);
    const from = at * hidden;
    for (let unit = 0; unit < hidden; unit++) units[from + unit] = bias[unit]!;
    for (let each = 0; each < size; each++) {
      const value = x[each]!;
      if (value === 0) continue;
      for (let unit = 0; unit < hidden; unit++) units[from + unit]! += value * weights[each * hidden + unit]!;
    }
    const row = at * SPAN;
    const tail = tails[HEADS.gain]!;
    for (let cell = 0; cell < SPAN; cell++) gains[row + cell] = tailBias[HEADS.gain]![cell]!;
    for (let unit = 0; unit < hidden; unit++) {
      const value = units[from + unit]!;
      if (value <= 0) {
        units[from + unit] = 0;
        continue;
      }
      for (let cell = 0; cell < SPAN; cell++) gains[row + cell]! += value * tail[unit * SPAN + cell]!;
    }
    for (let left = 1; left <= Math.min(MAX_LEFT, situation.draws); left++) for (const mode of modes) {
      const cell = row + (left - 1) * MODES + mode;
      gains[cell] = gains[cell]! * POINT_UNIT + situation.folds[mode]![left]!;
    }
    return at;
  }
  function read(at: number, head: number, cell: number): number {
    const tail = tails[head]!;
    let sum = tailBias[head]![cell]!;
    for (let unit = 0; unit < hidden; unit++) sum += tail[unit * SPAN + cell]! * units[at * hidden + unit]!;
    return sum;
  }
  const clamp = (value: number) => Math.min(1, Math.max(0, value));
  const cellOf = (left: number, mode: Mode) => (Math.min(left, MAX_LEFT) - 1) * MODES + mode;
  const gainOf = (state: number, mode: Mode, left: number) => gains[prepare(state) * SPAN + cellOf(left, mode)]!;
  return {
    gainOf,
    of: (state, mode, left) => {
      const [at, cell] = [prepare(state), cellOf(left, mode)];
      const win = clamp(read(at, HEADS.win, cell));
      return {
        gain: gainOf(state, mode, left), win, points: win > 0.001 ? Math.max(1000, (read(at, HEADS.paid, cell) * POINT_UNIT) / win) : 0,
        isLearned: isLearned[at] === 1, dealIn: clamp(read(at, HEADS.dealIn, cell)), tenpai: clamp(read(at, HEADS.tenpai, cell)), fold: clamp(read(at, HEADS.fold, cell)),
      };
    },
  };
}

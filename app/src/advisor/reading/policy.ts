import { CALL_SIZE, DRAW_SIZE, type Graph, LAST_TILE, OPTION_SIZE, POINTS_SIZE, WAIT_SIZE } from "./graph";
import { type Cycle, MODES, type Model, type Mode, OPPONENTS, QUIET, RIICHI_STICK, THREAT, appearance } from "./model";

const KINDS = 34;
/** 鳴くと自分の次のツモは早まるが、山の端数しだいで残りの回数が一つ減る。減らずに済む割合 */
const KEEPS_DRAW = { side: 0.625, left: 0.25 } as const;

/** 一巡(三人の打牌)でロンする割合と、そのときの点の平均。[場面] */
export type Ron = {
  rate: [number, number]; value: [number, number];
  /** 役がなくてロンできない待ちが出る割合。出ると、次に自分が切るまで同巡フリテンになる */
  missed: [number, number];
  /** 河底のロン */
  lastRate: [number, number]; lastValue: [number, number];
};
/** 聴牌した手の、ロンとリーチの見込み */
export type Tenpai = {
  isFuriten: boolean;
  ron: Ron;
  /** ツモの点は、本場と供託を除いた平均 */
  riichi: { tiles: number; tsumo: number; lastTsumo: number; ron: Ron } | null;
};
/** 調べていない手の見込み */
export type Outlook = { gain: number; win: number; points: number; dealIn: number; tenpai: number; fold: number; /** 学んだ範囲の手か */ isLearned: boolean };
export type Leaf = {
  of: (state: number, mode: Mode, left: number) => Outlook;
  /** ofのgainだけ */
  gainOf: (state: number, mode: Mode, left: number) => number;
};
export type Policy = ReturnType<typeof solvePolicy>;

function tenpaiOf(graph: Graph, state: number, { unseen, total, river, waitRates, bonusIn }: Model, held: ArrayLike<number>): Tenpai | null {
  const [from, to] = [graph.waitFrom[state]!, graph.waitFrom[state + 1]!];
  if (from === to) return null;
  const { concealed, melds } = graph.handOf(state);
  let isFuriten = false;
  let [tiles, tsumo, lastTsumo] = [0, 0, 0];
  const emptyRon = (): Ron => ({ rate: [0, 0], value: [0, 0], missed: [0, 0], lastRate: [0, 0], lastValue: [0, 0] });
  const [dama, riichi] = [emptyRon(), emptyRon()];
  for (let at = from; at < to; at += WAIT_SIZE) {
    const kind = graph.waits[at]!;
    const left = Math.max(0, graph.waits[at + 1]!);
    const pointsAt = (at / WAIT_SIZE) * POINTS_SIZE;
    if (river.includes(kind) || concealed[kind]! + melds.counts[kind]! < held[kind]!) isFuriten = true;
    tiles += left;
    tsumo += left * graph.waitPoints[pointsAt + 2]!;
    lastTsumo += left * graph.waitPoints[pointsAt + LAST_TILE + 2]!;
    for (const mode of [QUIET, THREAT]) for (const [ron, offset, own] of [[dama, 1, 0], [riichi, 3, 1]] as const) {
      const rate = appearance(left, total) * waitRates[own]![mode]![kind]!;
      const points = graph.waitPoints[pointsAt + offset]!;
      const lastPoints = graph.waitPoints[pointsAt + LAST_TILE + offset]!;
      if (points > 0) {
        ron.rate[mode]! += rate;
        ron.value[mode]! += rate * (points + bonusIn[mode]!);
      } else ron.missed[mode]! += rate;
      if (lastPoints > 0) {
        ron.lastRate[mode]! += rate;
        ron.lastValue[mode]! += rate * (lastPoints + bonusIn[mode]!);
      }
    }
  }
  const finish = (ron: Ron): Ron => {
    for (const mode of [QUIET, THREAT]) {
      if (ron.rate[mode]! > 0) ron.value[mode]! /= ron.rate[mode]!;
      if (ron.lastRate[mode]! > 0) ron.lastValue[mode]! /= ron.lastRate[mode]!;
      if (isFuriten) ron.rate[mode] = ron.lastRate[mode] = 0;
    }
    return ron;
  };
  return { isFuriten, ron: finish(dama), riichi: melds.isMenzen && tiles > 0 ? { tiles, tsumo: tsumo / tiles, lastTsumo: lastTsumo / tiles, ron: finish(riichi) } : null };
}

/** cycleの間にロンする割合と、その割合×点。役のない待ちが先に出ると、その巡の後の牌ではロンできない */
export function ronIn({ rate, value, missed, lastRate, lastValue }: Ron, mode: Mode, growth: number, { count, isLast }: Cycle): { rate: number; paid: number } {
  const usual = count - Number(isLast);
  const each = growth / OPPONENTS;
  const skip = missed[mode]! * each;
  const ron = Math.min(1, rate[mode]! * each * usual) * Math.max(0, 1 - (skip * (usual - 1)) / 2);
  const last = isLast ? Math.min(1 - ron, lastRate[mode]! * each * Math.max(0, 1 - skip * usual)) : 0;
  return { rate: ron + last, paid: ron * value[mode]! + last * lastValue[mode]! };
}

/** 残りのツモが少ないほうから、どの手から何を目指すかを決める。値は局の収支の見込み */
export function solvePolicy(graph: Graph, model: Model, held: ArrayLike<number>, leaf: Leaf | null) {
  const { draws, total, bonusIn, risks, meanRisks, folds, drawLoss, endLoss, endRates, riichiRates, canRiichi } = model;
  const { calls, callFrom, draws: drawEdges, drawFrom, waits, waitFrom, waitPoints, options, optionFrom, expanded } = graph;
  // もうリーチが掛かっていれば、静かな場面には戻らない。
  const modes: readonly Mode[] = model.isThreatened ? [THREAT] : [QUIET, THREAT];
  const width = (draws + 1) * MODES;
  // 一巡ずつ計算するので、同じ巡の値を隣に並べる。
  const { size } = graph;
  const at = (state: number, left: number, mode: Mode) => (left * size + state) * MODES + mode;
  const values = new Float32Array(size * width);
  /** 鳴かずにその巡のツモへ進む値。鳴くのは、鳴いた後の値がこれを上回るときだけ */
  const passValues = new Float32Array(size * width);
  const isRiichi = new Uint8Array(size * width);
  const tenpais = Array.from({ length: expanded }, (_, state) => tenpaiOf(graph, state, model, held));
  /** 場面ごとの、手の中で一番安全な牌。巡目による順の違いは小さいので、真ん中の巡で決める */
  const safest = new Uint8Array(expanded * MODES);
  const sure = new Int32Array(expanded);
  const all = new Int32Array(expanded);
  const middle = risks[draws >> 1]!;
  for (let state = 0; state < expanded; state++) {
    const { concealed } = graph.handOf(state);
    for (const mode of modes) {
      let best = -1;
      for (let kind = 0; kind < KINDS; kind++) if (concealed[kind]! > 0 && (best < 0 || middle[mode].rate[kind]! < middle[mode].rate[best]!)) best = kind;
      safest[state * MODES + mode] = best;
    }
    for (let edge = drawFrom[state]!; edge < drawFrom[state + 1]!; edge += DRAW_SIZE) {
      all[state]! += drawEdges[edge + 1]!;
      if (drawEdges[edge + 2]! >= 0) sure[state]! += drawEdges[edge + 1]!;
    }
  }

  const levels = Array.from({ length: 5 }, () => [] as number[]);
  for (let state = 0; state < expanded; state++) levels[graph.meldCounts[state]!]!.push(state);
  const frontier = Array.from({ length: 5 }, () => [] as number[]);
  for (let state = expanded; state < graph.size; state++) frontier[graph.meldCounts[state]!]!.push(state);
  const callChoices = Array.from({ length: 5 }, () => [] as number[]);
  for (let choice = 0; choice < graph.choiceCount; choice++) if (graph.choiceMelds[choice]! >= 0) callChoices[graph.choiceMelds[choice]!]!.push(choice);

  /** 牌を一枚切って、その手で次を待つ値 */
  function valueOf(option: number, left: number, mode: Mode): number {
    const { rate, loss } = risks[left]![mode];
    const kind = options[option + 1]!;
    return (1 - rate[kind]!) * values[at(options[option]!, left, mode)]! - rate[kind]! * loss[kind]!;
  }
  /** 一番良い打牌。なければ-1 */
  function bestOption(choice: number, left: number, mode: Mode): number {
    let best = -1;
    let highest = -Infinity;
    for (let option = optionFrom[choice]!; option < optionFrom[choice + 1]!; option += OPTION_SIZE) {
      const value = valueOf(option, left, mode);
      if (value <= highest) continue;
      highest = value;
      best = option;
    }
    return best;
  }
  /** この牌を切ってオリる値 */
  function foldValue(kind: number, left: number, mode: Mode): number {
    const { rate, loss } = risks[left]![mode];
    return (1 - rate[kind]!) * folds.values[mode][left]! - rate[kind]! * loss[kind]!;
  }
  const safestWith = (state: number, drawn: number, left: number, mode: Mode) => {
    const own = safest[state * MODES + mode]!;
    return risks[left]![mode].rate[drawn]! < risks[left]![mode].rate[own]! ? drawn : own;
  };

  // 一巡ごとに、場面と牌で引く。切って残る割合、切って払う点、切ってオリる値。
  const keeps = new Float64Array(KINDS * MODES);
  const costs = new Float64Array(KINDS * MODES);
  const foldings = new Float64Array(KINDS * MODES);
  function prepareRisks(left: number): void {
    for (const mode of modes) for (let kind = 0; kind < KINDS; kind++) {
      const { rate, loss } = risks[left]![mode];
      keeps[kind * MODES + mode] = 1 - rate[kind]!;
      costs[kind * MODES + mode] = rate[kind]! * loss[kind]!;
      foldings[kind * MODES + mode] = foldValue(kind, left, mode);
    }
  }
  /** 両方の場面の一番良い打牌の値を、まとめて求める。先にprepareRisksを呼んでおく */
  function fillBest(choice: number, left: number, into: Float32Array): void {
    let [quiet, threat] = [-Infinity, -Infinity];
    const base = left * size * MODES;
    for (let option = optionFrom[choice]!; option < optionFrom[choice + 1]!; option += OPTION_SIZE) {
      const here = base + options[option]! * MODES;
      const kind = options[option + 1]! * MODES;
      const whenQuiet = keeps[kind]! * values[here]! - costs[kind]!;
      const whenThreat = keeps[kind + 1]! * values[here + 1]! - costs[kind + 1]!;
      if (whenQuiet > quiet) quiet = whenQuiet;
      if (whenThreat > threat) threat = whenThreat;
    }
    into[choice * MODES] = quiet;
    into[choice * MODES + 1] = threat;
  }

  const drawBest = new Float32Array(graph.choiceCount * MODES);
  const callNow = new Float32Array(graph.choiceCount * MODES).fill(-Infinity);
  const callNext = new Float32Array(graph.choiceCount * MODES).fill(-Infinity);
  const riichiValues = new Float64Array(expanded * MODES);

  const fillCalls = (level: number, left: number) => {
    prepareRisks(left);
    for (const choice of callChoices[level]!) fillBest(choice, left, callNow);
  };

  /**
   * 切った後、次の自分の番が来るまでの値。passedは、だれの牌も使わずに番が来たときの値。
   * 一枚の捨て牌でできる鳴きは一つだけ。上家の牌はポンとチーの良いほう、ほかの二人の牌はポンだけ。
   */
  function waitFor(state: number, mode: Mode, left: number, cycle: Cycle, isFuriten: boolean, passed: readonly number[]): number {
    // 出ればアガるか鳴く牌がまだ出ていないなら、捨て牌が増えた分だけ、残りの中での割合が上がる。
    const hidden = Math.max(1, total - (OPPONENTS + 1) * (draws - left));
    const tenpai = tenpais[state];
    let [rest, value] = [1, 0];
    if (tenpai && !isFuriten) {
      const ron = ronIn(tenpai.ron, mode, total / hidden, cycle);
      rest -= ron.rate;
      value = ron.paid;
    }
    if (state < expanded && (cycle.sides > 0 || cycle.hasLeft)) {
      const ponRates = model.ponRates[graph.callCounts[state]!]?.[mode]![left]! ?? model.ponRates[2]![mode]![left]!;
      const chiRates = model.chiRates[graph.callCounts[state]!]?.[mode]![left]! ?? model.chiRates[2]![mode]![left]!;
      for (let edge = callFrom[state]!; edge < callFrom[state + 1]!;) {
        const kind = calls[edge]!;
        const count = calls[edge + 1]!;
        let [side, top, canPon, canChi] = [passed[mode]!, passed[mode]!, false, false];
        for (; edge < callFrom[state + 1]! && calls[edge] === kind; edge += CALL_SIZE) {
          const choice = calls[edge + 2]! * MODES + mode;
          const isChi = calls[edge + 3] === 1;
          if (isChi) canChi = true;
          else canPon = true;
          if (callNow[choice] === -Infinity) continue;
          const after = (keeps: number) => (left === 0 ? callNow[choice]! : keeps * callNow[choice]! + (1 - keeps) * callNext[choice]!);
          if (!isChi) side = Math.max(side, after(KEEPS_DRAW.side));
          top = Math.max(top, after(KEEPS_DRAW.left));
        }
        const pon = canPon ? (appearance(count, hidden) * ponRates[kind]!) / OPPONENTS : 0;
        const chi = canChi ? (count / hidden) * chiRates[kind]! : pon;
        for (const [gained, chance] of [[side, pon * cycle.sides], [top, cycle.hasLeft ? chi : 0]] as const) {
          if (gained <= passed[mode]!) continue;
          const taken = Math.min(rest, chance);
          rest -= taken;
          value += taken * gained;
        }
      }
    }
    const share = cycle.count / OPPONENTS;
    const end = endRates[0]![mode]![left]! * share;
    const change = mode === QUIET ? riichiRates[0]![left]! * share : 0;
    return value + rest * (-end * endLoss[mode]! + (1 - end) * ((1 - change) * passed[mode]! + change * passed[THREAT]!));
  }

  // もうツモがない手。ほかの人に打牌が残っていれば、ロンと鳴きはまだできる。
  const lastCycle = model.cycleOf(0);
  const drawn0 = [0, 1].map((tenpai) => [QUIET, THREAT].map((mode) => -drawLoss[tenpai]![mode]!));
  for (let level = 4; level >= 0; level--) {
    for (const state of [...levels[level]!, ...frontier[level]!]) {
      const passed = drawn0[Number(graph.shanten[state] === 0)]!;
      for (const mode of modes) {
        passValues[at(state, 0, mode)] = passed[mode]!;
        values[at(state, 0, mode)] = waitFor(state, mode, 0, lastCycle, false, passed);
        const riichi = tenpais[state]?.riichi;
        if (!riichi) continue;
        const ron = ronIn(riichi.ron, mode, total / Math.max(1, total - (OPPONENTS + 1) * draws), lastCycle);
        const share = lastCycle.count / OPPONENTS;
        const end = endRates[1]![mode]![0]! * share;
        const change = mode === QUIET ? riichiRates[1]![0]! * share : 0;
        riichiValues[state * MODES + mode] = ron.paid + (1 - ron.rate) * (-end * endLoss[mode]! + (1 - end) * ((1 - change) * passed[mode]! + change * passed[THREAT]!) - RIICHI_STICK);
      }
    }
    fillCalls(level, 0);
  }

  const drawn = [0, 0];
  for (let left = 1; left <= draws; left++) {
    callNext.set(callNow);
    prepareRisks(left - 1);
    for (let choice = 0; choice < graph.choiceCount; choice++) if (graph.choiceMelds[choice]! < 0) fillBest(choice, left - 1, drawBest);
    const unseenNow = total - (draws - left);
    const hidden = Math.max(1, total - (OPPONENTS + 1) * (draws - left));
    const growth = total / hidden;
    const cycle = model.cycleOf(left);
    const isLastDraw = model.isLastDraw(left);
    // 鳴くと残りのツモが減らないことがあるので、鳴いた回数の多い手から先に値を決める。
    for (let level = 4; level >= 0; level--) {
      prepareRisks(left - 1);
      for (const state of levels[level]!) {
        const tenpai = tenpais[state]!;
        for (const mode of modes) {
          const stay = values[at(state, left - 1, mode)]!;
          let [value, useful] = [0, 0];
          for (let wait = waitFrom[state]!; wait < waitFrom[state + 1]!; wait += WAIT_SIZE) {
            const pointsAt = (wait / WAIT_SIZE) * POINTS_SIZE;
            if (waitPoints[pointsAt] === 0 || waits[wait + 1]! <= 0) continue;
            const chance = waits[wait + 1]! / unseenNow;
            useful += chance;
            value += chance * (waitPoints[pointsAt + (isLastDraw ? LAST_TILE : 0)]! + bonusIn[mode]!);
          }
          useful += sure[state]! / unseenNow;
          const scale = useful > 1 ? 1 / useful : 1;
          value *= scale;
          const idle = all[state]! > sure[state]! ? Math.max(0, 1 - useful) / (all[state]! - sure[state]!) : 0;
          const safe = safest[state * MODES + mode]! * MODES + mode;
          for (let edge = drawFrom[state]!; edge < drawFrom[state + 1]!; edge += DRAW_SIZE) {
            const kind = drawEdges[edge]! * MODES + mode;
            const choice = drawEdges[edge + 2]!;
            const chance = drawEdges[edge + 1]! * (choice >= 0 ? scale / unseenNow : idle);
            const played = choice >= 0 ? drawBest[choice * MODES + mode]! : keeps[kind]! * stay - costs[kind]!;
            // 役のない待ちでも、海底ならアガれる。
            const last = isLastDraw && tenpai ? lastTsumoOf(state, drawEdges[edge]!) : 0;
            value += chance * (last > 0 ? last + bonusIn[mode]! : Math.max(played, foldings[keeps[kind]! > keeps[safe]! ? kind : safe]!));
          }
          drawn[mode] = value;
          passValues[at(state, left, mode)] = value;
        }
        const riichi = tenpai?.riichi;
        if (riichi) stepRiichi(state, riichi, left, hidden, growth);
        for (const mode of modes) {
          const waited = waitFor(state, mode, left, cycle, false, drawn);
          const here = at(state, left, mode);
          const declared = riichi && canRiichi ? riichiValues[state * MODES + mode]! : -Infinity;
          if (declared > waited) isRiichi[here] = 1;
          values[here] = Math.max(declared, waited);
        }
      }
      for (const state of frontier[level]!) for (const mode of modes) values[at(state, left, mode)] = leaf!.gainOf(state, mode, left);
      fillCalls(level, left);
    }
  }

  function stepRiichi(state: number, { tiles, tsumo, lastTsumo, ron }: NonNullable<Tenpai["riichi"]>, left: number, hidden: number, growth: number): void {
    const chance = Math.min(1, tiles / hidden);
    const gained = model.isLastDraw(left) ? lastTsumo : tsumo;
    const after = [QUIET, THREAT].map((mode) => {
      const { rate, loss } = meanRisks[left - 1]![mode]!;
      const missed = (1 - rate) * riichiValues[state * MODES + mode]! - rate * (loss + RIICHI_STICK);
      return chance * (gained + bonusIn[mode]!) + (1 - chance) * missed;
    }) as [number, number];
    for (const mode of modes) {
      const end = endRates[1]![mode]![left]!;
      const change = mode === QUIET ? riichiRates[1]![left]! : 0;
      const { rate, paid } = ronIn(ron, mode, growth, model.cycleOf(left));
      riichiValues[state * MODES + mode] = paid + (1 - rate) * (-end * (endLoss[mode]! + RIICHI_STICK) + (1 - end) * ((1 - change) * after[mode] + change * after[THREAT]));
    }
  }
  /** 海底でだけアガれる点 */
  function lastTsumoOf(state: number, kind: number): number {
    for (let wait = waitFrom[state]!; wait < waitFrom[state + 1]!; wait += WAIT_SIZE) if (waits[wait] === kind) return waitPoints[(wait / WAIT_SIZE) * POINTS_SIZE + LAST_TILE]!;
    return 0;
  }

  /** 決めた直後の値。見送った直後はリーチできず、最初の一巡が短い。同巡フリテンなら最初の一巡はロンできない */
  function startValue(state: number): number {
    const mode = model.isThreatened ? THREAT : QUIET;
    if (state >= expanded || (!model.isPassing && !model.isFuriten)) return values[at(state, draws, mode)]!;
    const passed = [QUIET, THREAT].map((each) => passValues[at(state, draws, each as Mode)]!);
    return waitFor(state, mode, draws, model.isPassing ? model.firstCycle : model.cycleOf(draws), model.isFuriten, passed);
  }
  return { at, values, passValues, isRiichi, tenpais, bestOption, valueOf, foldValue, safestWith, startValue, leaf };
}

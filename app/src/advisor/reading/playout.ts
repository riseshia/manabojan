import { CALL_SIZE, DRAW_SIZE, type Graph, LAST_TILE, OPTION_SIZE, POINTS_SIZE, WAIT_SIZE } from "./graph";
import { type Model, type Mode, OPPONENTS, QUIET, RIICHI_STICK, type Risk, THREAT, appearance, drawsIn } from "./model";
import type { Policy } from "./policy";
import type { TileKind } from "@contract";

/** free = 打ち方に任せる、now = 今の打牌でリーチする、never = 最後までリーチしない */
export type RiichiChoice = "free" | "now" | "never";
export type Start = {
  state: number;
  /** 今切る牌。切らないなら-1 */
  discard: TileKind;
  riichi: RiichiChoice;
};
export type PlayoutResult = {
  win: number;
  /** アガったときの点(本場と供託を除く)と、その割合 */
  points: [points: number, share: number][];
  meanPoints: number;
  dealIn: number;
  /** 決めた時点からの点の増減 */
  gain: number;
  /** 一度でもテンパイする割合 */
  tenpai: number;
  riichi: number;
  fold: number;
  /** 調べていない手に着き、見積もりで終えた割合 */
  guessed: number;
  /** アガリのうち、見積もりが学んでいない遠さの手から出た割合。この分の点は当てにならない */
  unlearned: number;
};

/** 番号ごとに独立した乱数の列 */
function createStream(seed: number, index: number, stream: number): () => number {
  let state = Math.imul(seed ^ Math.imul(index + 1, 0x9e3779b1), 0x85ebca6b) ^ Math.imul(stream + 1, 0xc2b2ae35);
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let mixed = Math.imul(state ^ (state >>> 15), state | 1);
    mixed ^= mixed + Math.imul(mixed ^ (mixed >>> 7), mixed | 61);
    return ((mixed ^ (mixed >>> 14)) >>> 0) / 2 ** 32;
  };
}

/**
 * 決めた打ち方を、牌を戻さない山で打って採点する。放銃とほかの人のアガリは抽選せず、残っている重みから引く。
 * 山の並びと相手の動きは別の乱数にし、どちらも山の番号から作り直す。
 * 一つの列を続けて使うと、早く終わった候補だけ後の山がずれ、差の比べ方が粗くなる。
 */
export function playOut(graph: Graph, policy: Policy, model: Model, start: Start, walls: number, seed: number): PlayoutResult {
  const { unseen, wallCount, before: firstBefore, draws: maxDraws, risks, riskNow, endRates, riichiRates, endLoss, drawLoss, folds, waitRates, ponRates, chiRates, bonusIn } = model;
  const { at, values, passValues, isRiichi, tenpais, bestOption, valueOf, foldValue, safestWith } = policy;
  const tiles = Array.from(unseen).flatMap((count, kind) => new Array<number>(count).fill(kind));
  const pool = new Int32Array(tiles.length);
  /** 相手三人の手にある枚数 */
  const inHands = new Int32Array(unseen.length);
  const scores = new Map<number, number>();
  /** 調べていない手の見込みの中でアガる割合。点の散らばりには入らない */
  let guessedWin = 0;
  const sums = { win: 0, points: 0, dealIn: 0, gain: 0, tenpai: 0, riichi: 0, fold: 0, guessed: 0, unlearned: 0 };

  const waitAt = (state: number, kind: number) => {
    for (let wait = graph.waitFrom[state]!; wait < graph.waitFrom[state + 1]!; wait += WAIT_SIZE) if (graph.waits[wait] === kind) return (wait / WAIT_SIZE) * POINTS_SIZE;
    return -1;
  };

  /** 手ごとの、待ちか鳴ける牌。[牌]が1なら、相手が関係のない牌を切るときに選ばない */
  const relevants = new Map<number, Uint8Array>();
  function relevantOf(state: number): Uint8Array {
    const known = relevants.get(state);
    if (known) return known;
    const marks = new Uint8Array(unseen.length);
    if (tenpais[state]) for (let wait = graph.waitFrom[state]!; wait < graph.waitFrom[state + 1]!; wait += WAIT_SIZE) marks[graph.waits[wait]!] = 1;
    else for (let edge = graph.callFrom[state]!; edge < graph.callFrom[state + 1]!; edge += CALL_SIZE) marks[graph.calls[edge]!] = 1;
    relevants.set(state, marks);
    return marks;
  }

  /** 自分がツモって切った牌。元の手にあった牌のフリテンは、tenpaisのisFuritenに入っている */
  const thrown = new Uint8Array(unseen.length);
  const isThrown = (state: number) => {
    for (let wait = graph.waitFrom[state]!; wait < graph.waitFrom[state + 1]!; wait += WAIT_SIZE) if (thrown[graph.waits[wait]!]) return true;
    return false;
  };

  for (let index = 0; index < walls; index++) {
    thrown.fill(0);
    /** 同巡フリテン。次に自分がツモって切るまで、ロンできない */
    let isMissing = model.isFuriten;
    const [wallRandom, otherRandom] = [createStream(seed, index, 0), createStream(seed, index, 1)];
    pool.set(tiles);
    for (let last = pool.length - 1; last > 0; last--) {
      const other = Math.floor(wallRandom() * (last + 1));
      [pool[last], pool[other]] = [pool[other]!, pool[last]!];
    }
    // 前からwallCount枚が山、次が相手の手、残りは引かれない王牌。捨て牌は相手の手からだけ出るので、山の並びは変わらない。
    let next = 0;
    let handSize = model.opponentTiles;
    inHands.fill(0);
    for (let each = wallCount; each < wallCount + handSize; each++) inHands[pool[each]!]!++;
    let { state } = start;
    let [wall, before] = [wallCount, firstBefore];
    let mode: Mode = model.isThreatened ? THREAT : QUIET;
    let [alive, gain, win, riichiAlive] = [1, 0, 0, 0];
    let [inRiichi, wasTenpai] = [false, false];

    const risk = (kind: number, { rate, loss }: Risk) => {
      const lost = alive * rate[kind]!;
      gain -= lost * loss[kind]!;
      sums.dealIn += lost;
      alive -= lost;
    };
    const throwTile = (kind: number, left: number) => {
      thrown[kind] = 1;
      risk(kind, risks[left]![mode]);
    };
    const finish = (points: number) => {
      gain += alive * (points + bonusIn[mode]!);
      win = alive;
      sums.points += alive * points;
      scores.set(points, (scores.get(points) ?? 0) + alive);
      alive = 0;
    };
    const fold = (kind: number, left: number) => {
      risk(kind, risks[left]![mode]);
      gain += alive * folds.values[mode][left]!;
      sums.dealIn += alive * folds.dealIns[mode][left]!;
      sums.fold += alive;
      alive = 0;
    };
    const settle = (left: number, riichi: RiichiChoice) => {
      if (alive === 0) return;
      if (!wasTenpai && graph.shanten[state] === 0) {
        wasTenpai = true;
        sums.tenpai += alive;
      }
      if (state >= graph.expanded) {
        gain += alive * values[at(state, left, mode)]!;
        const outlook = left > 0 && policy.leaf ? policy.leaf.of(state, mode, left) : null;
        if (outlook) {
          sums.win += alive * outlook.win;
          sums.points += alive * outlook.win * outlook.points;
          sums.dealIn += alive * outlook.dealIn;
          sums.fold += alive * outlook.fold;
          if (!wasTenpai) sums.tenpai += alive * outlook.tenpai;
          guessedWin += alive * outlook.win;
          if (!outlook.isLearned) sums.unlearned += alive * outlook.win;
        }
        sums.guessed += alive;
        alive = 0;
        return;
      }
      if (inRiichi || riichi === "never" || (riichi === "free" && !isRiichi[at(state, left, mode)])) return;
      inRiichi = true;
      riichiAlive = alive;
      sums.riichi += alive;
    };
    /** 相手が一枚切る。relevantが負でなければその牌、負なら今の手に関係のない牌 */
    const discard = (relevant: number, marks: Uint8Array) => {
      let kind = relevant;
      if (kind < 0) {
        let count = handSize;
        for (let each = 0; each < inHands.length; each++) if (marks[each] === 1) count -= inHands[each]!;
        let skip = Math.floor(otherRandom() * count);
        for (let each = 0; each < inHands.length && kind < 0; each++) {
          if (marks[each] === 1) continue;
          skip -= inHands[each]!;
          if (skip < 0) kind = each;
        }
      }
      if (kind < 0) return;
      inHands[kind]!--;
      handSize--;
    };

    if (start.discard >= 0) {
      thrown[start.discard] = 1;
      risk(start.discard, riskNow);
    }
    settle(Math.min(maxDraws, drawsIn(wall, before)), start.discard < 0 ? "never" : start.riichi);
    while (alive > 0) {
      const left = Math.min(maxDraws, drawsIn(wall, before));
      const own = Number(inRiichi);
      const tenpai = tenpais[state]!;
      const marks = relevantOf(state);
      let hasCalled = false;
      let played = 0;
      for (let waiting = before; waiting > 0 && wall > 0 && alive > 0 && !hasCalled; waiting--) {
        wall--;
        played++;
        const isLeftPlayer = waiting === 1;
        inHands[pool[next++]!]!++;
        handSize++;
        let roll = otherRandom();
        if (tenpai) {
          let hit = -1;
          for (let wait = graph.waitFrom[state]!; wait < graph.waitFrom[state + 1]! && hit < 0; wait += WAIT_SIZE) {
            const kind = graph.waits[wait]!;
            roll -= (appearance(inHands[kind]!, handSize) * waitRates[own]![mode]![kind]!) / OPPONENTS;
            if (roll < 0) hit = kind;
          }
          discard(hit, marks);
          if (hit < 0) continue;
          const points = tenpai.isFuriten || isMissing || isThrown(state) ? 0 : graph.waitPoints[waitAt(state, hit) + (inRiichi ? 3 : 1) + (wall === 0 ? LAST_TILE : 0)]!;
          if (points > 0) finish(points);
          else isMissing = true;
          continue;
        }
        const callCount = Math.min(2, graph.callCounts[state]!);
        const [from, to] = [graph.callFrom[state]!, graph.callFrom[state + 1]!];
        let hit = -1;
        for (let edge = from; edge < to && hit < 0;) {
          const kind = graph.calls[edge]!;
          let [canPon, canChi] = [false, false];
          for (; edge < to && graph.calls[edge] === kind; edge += CALL_SIZE) {
            if (graph.calls[edge + 3] === 1) canChi = true;
            else canPon = true;
          }
          if (isLeftPlayer && canChi) roll -= (inHands[kind]! / handSize) * chiRates[callCount]![mode]![left]![kind]!;
          else if (canPon) roll -= (appearance(inHands[kind]!, handSize) * ponRates[callCount]![mode]![left]![kind]!) / OPPONENTS;
          if (roll < 0) hit = kind;
        }
        discard(hit, marks);
        // 最後の捨て牌は鳴けない。
        if (hit < 0 || wall === 0) continue;
        const after = drawsIn(wall, OPPONENTS);
        let best = -1;
        let highest = passValues[at(state, left, mode)]!;
        for (let edge = from; edge < to; edge += CALL_SIZE) {
          if (graph.calls[edge] !== hit || (graph.calls[edge + 3] === 1 && !isLeftPlayer)) continue;
          const option = bestOption(graph.calls[edge + 2]!, after, mode);
          if (option < 0 || valueOf(option, after, mode) <= highest) continue;
          best = option;
          highest = valueOf(option, after, mode);
        }
        if (best < 0) continue;
        hasCalled = true;
        throwTile(graph.options[best + 1]!, after);
        state = graph.options[best]!;
      }
      if (alive === 0) break;
      if (!hasCalled) {
        const share = played / OPPONENTS;
        const ended = alive * share * endRates[own]![mode]![left]!;
        gain -= ended * endLoss[mode]!;
        alive -= ended;
        if (mode === QUIET && otherRandom() < share * riichiRates[own]![left]!) mode = THREAT;
        if (wall === 0) {
          gain -= alive * drawLoss[Number(graph.shanten[state] === 0)]![mode]!;
          break;
        }
        wall--;
        const kind = pool[next++]!;
        const after = Math.min(maxDraws, drawsIn(wall, OPPONENTS));
        const wait = waitAt(state, kind);
        const points = wait < 0 ? 0 : graph.waitPoints[wait + (inRiichi ? 2 : 0) + (wall === 0 ? LAST_TILE : 0)]!;
        if (points > 0) finish(points);
        else if (inRiichi) throwTile(kind, after);
        else {
          let option = -1;
          for (let edge = graph.drawFrom[state]!; edge < graph.drawFrom[state + 1]!; edge += DRAW_SIZE) {
            if (graph.draws[edge] === kind && graph.draws[edge + 2]! >= 0) option = bestOption(graph.draws[edge + 2]!, after, mode);
          }
          const { rate, loss } = risks[after]![mode];
          const stay = (1 - rate[kind]!) * values[at(state, after, mode)]! - rate[kind]! * loss[kind]!;
          const safe = safestWith(state, kind, after, mode);
          const moved = option < 0 ? -Infinity : valueOf(option, after, mode);
          if (foldValue(safe, after, mode) > Math.max(stay, moved)) fold(safe, after);
          else if (moved >= stay) {
            throwTile(graph.options[option + 1]!, after);
            state = graph.options[option]!;
          } else throwTile(kind, after);
        }
        isMissing = false;
      }
      before = OPPONENTS;
      settle(Math.min(maxDraws, drawsIn(wall, before)), start.riichi === "never" ? "never" : "free");
    }
    if (inRiichi) gain -= RIICHI_STICK * (riichiAlive - win);
    sums.win += win;
    sums.gain += gain;
  }
  const mean = (sum: number) => sum / walls;
  return {
    win: mean(sums.win), meanPoints: sums.win > 0 ? sums.points / sums.win : 0,
    points: [...scores].map(([points, mass]): [number, number] => [points, mass / Math.max(1e-9, sums.win - guessedWin)]).sort(([a], [b]) => a - b),
    dealIn: mean(sums.dealIn), gain: mean(sums.gain), tenpai: mean(sums.tenpai), riichi: mean(sums.riichi), fold: mean(sums.fold), guessed: mean(sums.guessed), unlearned: sums.win > 0 ? sums.unlearned / sums.win : 0,
  };
}

import { core } from "@core";
import type { Hand, TileFace, TileKind, YakuId } from "@contract";
import { type CompletedSet, completionsOf, tilesIn } from "./completions";
import { FAR_AIMS, RIICHI_EXTRA_HAN, RON_CHANCE } from "./constants";
import { HAN } from "./farAims";
import { pointSteps, pointsFor, totalPoints } from "./scoring";
import type { Sight } from "./sight";
import { countKinds, doraKindOf, isDragon, isHonor, isMenzen, isRed, isYaochu, kindOf } from "./tiles";
import type { Spread } from "./types";

/** 最短より、あと何枚多く要る完成形まで数えるか */
const DETOUR = 1;
/** 最短の形だけでこれより多ければ、寄り道は数えない。ばらばらな手では何万通りにもなり、計算が終わらない */
const ENOUGH_FORMS = 300;
/** 足りない牌がこれより多い手は、最短でも形が多すぎてどれになるかを言えないので、分布を出さない */
const FORM_LIMIT = 7;
/** 示す範囲に入れるアガリの割合。めったにない点数まで入れると、どの手も同じ幅に見える */
const COVERED = 0.8;
const PAIRS = 7;
const RED_RANK = 4;
const suitOf = (kind: TileKind) => Math.floor(kind / 9);

/** 点数の決まり方。openHanは、鳴くと役がなくなるなら0 */
type Price = { closedHan: number; openHan: number; dora: number; isPinfu: boolean };
/** usedは[牌, 使う枚数] */
type Priced = { used: [TileKind, number][]; price: Price };

/** アガリの8割が入る、最も狭い範囲。広さは点数の比で比べる */
export function rangeOf({ scores }: Spread): [low: number, high: number] {
  let best: [number, number] = [scores[0]![0], scores.at(-1)![0]];
  for (const [from, [low]] of scores.entries()) {
    let covered = 0;
    const last = scores.slice(from).find(([, share]) => (covered += share) >= COVERED - 1e-9);
    if (last && last[0] / low < best[1] / best[0]) best = [low, last[0]];
  }
  return best;
}

type Scores = Spread["scores"];
const TILT_LIMIT = 100;
const TILT_STEPS = 60;
/** 平均より安い側と高い側に、どちらもこれだけあれば、重みを変えるだけで平均を合わせられる */
const REACHABLE = 0.1;
/** 平均がこの比までしか違わなければ、片側がわずかでも、重みはほとんど変わらない */
const NEARLY = 0.1;
/** 平均がこれより離れていれば、knownの広がりも当てはまらない */
const SHIFT_LIMIT = 2;

/**
 * 平均がmeanになる分布。knownは役を数えた分布、foundは先を読んで出たアガリの点。
 * 手が変わっていく分をknownが数えていなければfoundを使う。knownと何倍も違う手でアガっていて形が分からなければnull
 */
export function spreadAt(known: Spread | null, found: Scores, mean: number, isDealer: boolean): Spread | null {
  const shareOn = (scores: Scores, side: 1 | -1) => scores.reduce((sum, [points, share]) => sum + ((points - mean) * side >= 0 ? share : 0), 0);
  const isReachable = (scores: Scores) => {
    const thin = Math.min(shareOn(scores, 1), shareOn(scores, -1));
    return thin >= REACHABLE || (thin > 0 && Math.abs(meanOf({ scores }) / mean - 1) <= NEARLY);
  };
  if (known && isReachable(known.scores)) return { ...known, scores: tiltTo(known.scores, mean) };
  const real = realScores(found, isDealer);
  if (real.length > 0 && isReachable(real)) return { scores: tiltTo(real, mean), isRough: known?.isRough ?? true };
  const mixed = merged([...(known?.scores ?? []), ...real]);
  if (mixed.length > 0 && isReachable(mixed)) return { scores: tiltTo(mixed, mean), isRough: true };
  // 打点の上がる手変わりなどで全体がずれているときは、広がりを残したまま点をずらす
  const ratio = known ? mean / meanOf(known) : 0;
  return known && Math.max(ratio, 1 / ratio) <= SHIFT_LIMIT
    ? { scores: realScores(known.scores.map(([points, share]) => [points * ratio, share]), isDealer), isRough: true } : null;
}

/** foundは平均だけを混ぜてあるので、実際にはない点も入る。両隣の実際の点に、平均を保って分ける */
function realScores(found: Scores, isDealer: boolean): Scores {
  const steps = [...new Set((["ron", "tsumo"] as const).flatMap((method) => pointSteps(isDealer, method).map(totalPoints)))].sort((a, b) => a - b);
  return merged(found.flatMap(([points, share]): Scores => {
    const above = steps.find((step) => step >= points) ?? steps.at(-1)!;
    const below = steps.findLast((step) => step < above && step <= points);
    if (below === undefined || points >= above) return [[above, share]];
    const part = (points - below) / (above - below);
    return [[below, share * (1 - part)], [above, share * part]];
  }));
}

/** 同じ点をまとめ、合計を1にする */
function merged(scores: Scores): Scores {
  const shares = new Map<number, number>();
  for (const [points, share] of scores) if (share > 0) shares.set(points, (shares.get(points) ?? 0) + share);
  const total = [...shares.values()].reduce((sum, share) => sum + share, 0);
  return [...shares].sort(([a], [b]) => a - b).map(([points, share]) => [points, share / total]);
}

/** 出る点数の種類は変えず、高い点ほど(または安い点ほど)割合を同じ強さで重くして、平均をmeanに合わせる */
function tiltTo(scores: Scores, mean: number): Scores {
  const tilted = (strength: number): Scores => {
    const weights = scores.map(([points, share]) => share * (points / mean) ** strength);
    const total = weights.reduce((sum, weight) => sum + weight, 0);
    return scores.map(([points], at) => [points, weights[at]! / total]);
  };
  let [low, high] = [-TILT_LIMIT, TILT_LIMIT];
  for (let step = 0; step < TILT_STEPS; step++) {
    const middle = (low + high) / 2;
    if (meanOf({ scores: tilted(middle) }) < mean) low = middle;
    else high = middle;
  }
  return tilted((low + high) / 2);
}

export const meanOf = ({ scores }: Pick<Spread, "scores">): number => scores.reduce((sum, [points, share]) => sum + points * share, 0);

function yakuOf(sets: CompletedSet[], concealed: CompletedSet[], head: TileKind, { seat, round }: { seat: TileKind; round: TileKind }): YakuId[] {
  const tiles = [...sets.flatMap(tilesIn), head, head];
  const runs = sets.filter(({ isRun }) => isRun).map(({ kind }) => kind);
  const triplets = sets.filter(({ isRun }) => !isRun).map(({ kind }) => kind);
  const suits = new Set(tiles.filter((kind) => !isHonor(kind)).map(suitOf));
  const hasHonor = tiles.some(isHonor);
  const twins = runs.length - new Set(runs).size;
  const isRunIn = (kind: TileKind) => runs.includes(kind);
  const found: [YakuId, boolean][] = [
    ["tanyao", !tiles.some(isYaochu)],
    ["pinfu", triplets.length === 0 && !isDragon(head) && head !== seat && head !== round],
    ["ryanpeikou", twins === 2 && new Set(runs).size === 2], ["iipeikou", twins === 1],
    ["yakuhaiHaku", triplets.includes(31)], ["yakuhaiHatsu", triplets.includes(32)], ["yakuhaiChun", triplets.includes(33)],
    ["yakuhaiSeat", triplets.includes(seat)], ["yakuhaiRound", triplets.includes(round)],
    ["ittsuu", [0, 9, 18].some((start) => [start, start + 3, start + 6].every(isRunIn))],
    ["sanshokuDoujun", runs.some((kind) => kind < 9 && isRunIn(kind + 9) && isRunIn(kind + 18))],
    ["toitoi", triplets.length === sets.length], ["sanankou", concealed.filter(({ isRun }) => !isRun).length === 3],
    ["honitsu", suits.size === 1 && hasHonor], ["chinitsu", suits.size === 1 && !hasHonor],
  ];
  if (tiles.every(isYaochu)) found.push(["honroutou", true]);
  else if (sets.every((set) => tilesIn(set).some(isYaochu)) && isYaochu(head)) found.push([hasHonor ? "chanta" : "junchan", true]);
  return found.flatMap(([id, isMade]) => (isMade ? [id] : []));
}

/**
 * 遠い手がアガったときの点数の分布。ありうる完成形ごとに役とドラから点数を計算し、足りない牌が見えずに何枚残っているかで重みを付ける。
 * 門前のままアガる道と、鳴いても役が残る形なら鳴いてアガる道を、同じ重みで数える。
 */
export function createRoughSpread({ view, unseen, unseenTotal, visibleFaces }: Sight) {
  const winds = { seat: 27 + ((view.me - view.dealer + 4) % 4), round: 27 + view.roundWind };
  const isDealer = view.me === view.dealer;
  const doras = view.doraIndicators.map(doraKindOf);
  const doraOf = (kind: TileKind) => doras.filter((dora) => dora === kind).length;
  const pricedBy = new Map<string, Priced[]>();

  /** 完成形は、打牌の前の手から一度だけ数える。どれを切っても、最短より一枚遠い形までがこの中に入る */
  function pricedOf(before: TileFace[], melds: Hand["melds"]): Priced[] {
    const key = `${[...before].sort().join("")}|${melds.length}`;
    const known = pricedBy.get(key);
    if (known) return known;
    const counts = countKinds(before);
    const called = melds.map(({ type, tiles }): CompletedSet => ({ kind: Math.min(...tiles.map(kindOf)), isRun: type === "chi" }));
    const meldTiles = melds.flatMap(({ tiles }) => tiles);
    const held = [...before, ...meldTiles];
    const seen = new Set([...visibleFaces, ...held]);
    const reds = before.filter(isRed).map(kindOf);
    const meldDora = meldTiles.reduce((sum, tile) => sum + (isRed(tile) ? 1 : 0) + doraOf(kindOf(tile)), 0);
    // 要る牌がもう全部見えていると、シャンテン数の枚数では完成形が一つもないことがある
    let limit = core.shanten({ concealed: before, melds }).standard + 1;
    const formsAt = (missing: number) => (missing > FORM_LIMIT ? [] : completionsOf(counts, unseen, melds.length, missing));
    let forms = formsAt(limit);
    while (forms.length === 0 && limit < FORM_LIMIT) forms = formsAt(++limit);
    if (forms.length > 0 && forms.length <= ENOUGH_FORMS) forms = completionsOf(counts, unseen, melds.length, limit + DETOUR);
    // 完成形は何千通りもあるが、点数の決まり方は少ない。同じものを一つにまとめ、点数の計算を繰り返さない
    const prices = new Map<string, Price>();
    const priced = forms.map(({ sets, head }): Priced => {
      const own = [...sets.flatMap(tilesIn), head, head];
      const used = countKinds([]);
      for (const kind of own) used[kind]!++;
      const yaku = yakuOf([...sets, ...called], sets, head, winds);
      const hanOf = (isOpen: boolean) => yaku.reduce((sum, id) => sum + HAN[id]![isOpen ? 1 : 0], 0);
      // 引いてくる5が赤い見込み
      const redToCome = [...new Set(own)].reduce((sum, kind) => {
        const isRedLeft = !isHonor(kind) && kind % 9 === RED_RANK && !seen.has(`0${"mps"[suitOf(kind)]}` as TileFace);
        return sum + (isRedLeft ? Math.max(0, used[kind]! - counts[kind]!) / unseen[kind]! : 0);
      }, 0);
      const dora = meldDora + own.reduce((sum, kind) => sum + doraOf(kind), 0) + reds.filter((kind) => used[kind]! > 0).length + redToCome;
      return { used: [...new Set(own)].map((kind) => [kind, used[kind]!]), price: shared({ closedHan: hanOf(false), openHan: hanOf(true), dora, isPinfu: yaku.includes("pinfu") }) };
    });
    pricedBy.set(key, priced);
    return priced;

    function shared(price: Price): Price {
      const key = Object.values(price).join();
      if (!prices.has(key)) prices.set(key, price);
      return prices.get(key)!;
    }
  }

  return function roughSpreadOf(hand: Hand, discard: TileFace | null, turns: number): Spread | null {
    const counts = countKinds(hand.concealed);
    const isClosed = isMenzen(hand);
    const reach = (FAR_AIMS.reach * turns) / unseenTotal;
    const shares = new Map<number, number>();

    /** 整数でない翻は、両隣の翻で按分する */
    function add(han: number, fu: number, method: "ron" | "tsumo", weight: number): void {
      const whole = Math.floor(han);
      for (const [each, share] of [[whole, whole + 1 - han], [whole + 1, han - whole]] as const) {
        if (share === 0) continue;
        const points = totalPoints(pointsFor(each, fu, isDealer, method));
        shares.set(points, (shares.get(points) ?? 0) + weight * share);
      }
    }
    function addWin(han: number, fu: { ron: number; tsumo: number }, weight: number, isRiichi: boolean): void {
      const drawn = 1 / (RON_CHANCE + 1);
      for (const [extra, share] of isRiichi ? RIICHI_EXTRA_HAN.entries() : [[0, 1] as const]) {
        add(han + extra + (isRiichi ? 1 : 0), fu.ron, "ron", weight * share * (1 - drawn));
        add(han + extra + (isRiichi ? 2 : 0), fu.tsumo, "tsumo", weight * share * drawn);
      }
    }

    const weights = new Map<Price, number>();
    let doraSum = 0;
    let formCount = 0;
    for (const { used, price } of pricedOf([...hand.concealed, ...(discard ? [discard] : [])], hand.melds)) {
      let weight = 1;
      for (const [kind, count] of used) {
        for (let more = 0; more < count - counts[kind]!; more++) weight *= ((unseen[kind]! - more) / (more + 1)) * reach;
      }
      if (weight === 0) continue;
      weights.set(price, (weights.get(price) ?? 0) + weight);
      doraSum += price.dora;
      formCount++;
    }
    for (const [{ closedHan, openHan, dora, isPinfu }, weight] of weights) {
      if (isClosed) addWin(closedHan + dora, isPinfu ? { ron: 30, tsumo: 20 } : { ron: 40, tsumo: 30 }, weight, true);
      if (openHan > 0) addWin(openHan + dora, { ron: 30, tsumo: 30 }, weight, false);
    }
    if (formCount === 0) return null;
    if (hand.melds.length === 0) addPairs();

    /** 七対子は組み合わせが多いので、形を並べずに数だけを数える */
    function addPairs(): void {
      const pairs = counts.filter((count) => count >= 2).length;
      const singles = counts.flatMap((count, kind) => (count === 1 ? [unseen[kind]! * reach] : []));
      const chosen = [1, ...new Array<number>(PAIRS).fill(0)];
      for (const each of singles) for (let n = PAIRS; n > 0; n--) chosen[n]! += chosen[n - 1]! * each;
      const weight = (chosen[PAIRS - pairs] ?? 0) * Math.exp(FAR_AIMS.odds.chiitoitsu ?? 0);
      if (weight > 0) addWin(HAN.chiitoitsu![0] + doraSum / formCount, { ron: 25, tsumo: 25 }, weight, true);
    }

    const total = [...shares.values()].reduce((sum, share) => sum + share, 0);
    if (total === 0) return null;
    return { scores: [...shares].map(([points, share]): [number, number] => [points, share / total]).sort(([a], [b]) => a - b), isRough: true };
  };
}

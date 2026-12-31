import type { TileFace, TileKind, YakuId } from "@contract";
import { AIM, ALIKE_TOP, COMMON_YAKU, DANGER_GAP, KEPT_YAKU, NOTABLE_POINT_RATIO, NOTABLE_POINTS, NOTABLE_UKEIRE, NOTABLE_WIN, PICK, TOLD_DEAL_IN, YAKU_CAUSE } from "./constants";
import type { Draft } from "./candidates";
import { dangerOf } from "./danger";
import { drawsLeft } from "./evaluate";
import type { Compare } from "./opinion";
import { discardOf } from "./reasons";
import { placeOf, settleWin } from "./scoring";
import { brokenShape } from "./shapes";
import { locationsOf, type Sight } from "./sight";
import { countDora, countKinds, isHonor, isYaochu, kindOf, tilesOf } from "./tiles";
import type { Aim, AimId, Brief, Candidate, Cause, Choice, Closing, DangerShape, LoneHonor, Metric, Point, Review, Rival, TileRef } from "./types";

type Input = { sight: Sight; drafts: Draft[]; /** 良い順 */ candidates: Candidate[]; compare: Compare };
type Found = { cause: Cause; evidence: TileRef[] } | null;

/** 放銃一回の損を点数にしたおよその値。どの数が最も大きく開いたかを比べるときだけ使う */
const DEAL_IN_POINTS = 6000;
/** 使える牌が、牌だけを見て決まる役 */
const usableIn = (id: YakuId, tiles: TileFace[]): ((kind: TileKind) => boolean) | null => {
  if (id === "tanyao") return (kind) => !isYaochu(kind);
  if (id !== "honitsu" && id !== "chinitsu") return null;
  const suits = tiles.map(kindOf).filter((kind) => !isHonor(kind)).map((kind) => Math.floor(kind / 9));
  const main = [0, 1, 2].sort((a, b) => suits.filter((suit) => suit === b).length - suits.filter((suit) => suit === a).length)[0];
  return (kind) => (isHonor(kind) ? id === "honitsu" : Math.floor(kind / 9) === main);
};
/** 役牌でなくても、字牌の対子や刻子に使い道がある役 */
const HONOR_YAKU: YakuId[] = ["kokushi", "chiitoitsu", "toitoi", "honitsu", "chanta", "honroutou"];
/** 受け入れられなくなる牌の名前を挙げるのは、一息で読める種類まで */
const MAX_LOST_KINDS = 4;
/** 残りのツモでテンパイできる見込みがこれより低ければ、アガるのは難しいと言う */
const HARD_TENPAI = 1 / 3;

/** 画面に出す刻み。これが同じなら、違うとは言わない */
export const shownWin = (chance: number): number => (chance < PICK.listable ? 0 : Math.round(chance * 100));
export const shownPoints = (points: number): number => Math.round(points / 100) * 100;
const canWin = ({ forecast }: Candidate) => forecast.win >= PICK.listable;

export function valueOf({ forecast, ukeire }: Candidate, metric: Metric): number {
  switch (metric) {
    case "win": return forecast.win;
    case "points": return forecast.points ?? 0;
    case "dealIn": return forecast.dealInNow;
    case "ukeire": return ukeire.total;
    case "top": return forecast.top;
  }
}

/** 狙える役を見積もりで出す手 */
export const isFar = ({ shanten }: Candidate): boolean => shanten >= AIM.far.shanten;
const aimLimitsOf = (candidate: Candidate) => (isFar(candidate) ? AIM.far : AIM);

/** 狙える役を、アガる確率の高い順に。遠い手の「リーチのみ」は、狙う役ではなく残り全部の合計なので最後に置く。listableに届く役がなければ空 */
export function aimsOf(candidate: Candidate): Aim[] {
  const { forecast } = candidate;
  // 遠い手は役を見積もっていないので、リーチできるかどうかだけで決める。予測がリーチを選ばない手も、リーチとは呼ばない
  const isRiichi = candidate.value.riichi && (forecast.yaku.length === 0 || forecast.yaku.some(({ id }) => id === "riichi" || id === "doubleRiichi"));
  const rows: Aim[] = [];
  const aims = forecast.aims.map(({ id, share, points }) => ({ id, points, win: share * forecast.win }))
    .filter(({ id, win }) => win >= aimLimitsOf(candidate).minWin && (id === "commonOnly" || !COMMON_YAKU.includes(id))).sort((a, b) => (isFar(candidate) ? Number(a.id === "commonOnly") - Number(b.id === "commonOnly") : 0) || b.win - a.win);
  for (const { id, win, points } of aims) {
    const twin = id === "commonOnly" ? undefined : rows.find((row) => !row.ids.includes("commonOnly") && Math.abs(row.win - win) < AIM.twinWin && Math.abs(row.points - points) < AIM.twinPoints);
    if (twin) twin.ids.push(id);
    else rows.push({ ids: [id], win, points, dora: id === "commonOnly" ? candidate.dora : null });
  }
  // リーチせずに役なしでアガるのは、ツモったときだけ
  return rows.slice(0, AIM.maxRows).map((row) => (!isRiichi && row.ids[0] === "commonOnly" ? { ...row, ids: ["menzenTsumo"] } : row));
}

export function briefOf({ sight, drafts, candidates, compare }: Input): Brief {
  const { view } = sight;
  const { me } = view;
  const best = candidates[0]!;
  const nodeOf = new Map(drafts.map(({ candidate, input }) => [candidate.id, input.node]));
  const isFold = best.plan === "fold";
  const isCall = ({ steps: [first] }: Candidate) => first.type === "pon" || first.type === "chi";
  const isRiichi = (candidate: Candidate) => discardOf(candidate)?.riichi ?? false;
  const kindOfDiscard = (candidate: Candidate) => { const discard = discardOf(candidate); return discard && kindOf(discard.tile); };
  const chanceOf = ({ forecast }: Candidate, id: YakuId) => forecast.yaku.find((each) => each.id === id)?.chance ?? 0;

  const counts = countKinds([...tilesOf(view.hand), ...(view.drawn ? [view.drawn.tile] : [])]);
  const seatWind = 27 + ((me - view.dealer + 4) % 4);
  const roundWind = 27 + view.roundWind;

  /** もう刻子がある役牌は、狙うのではなく持っている */
  function isHeld(id: YakuId): boolean {
    const kinds: Partial<Record<YakuId, TileKind>> = {
      yakuhaiHaku: 31, yakuhaiHatsu: 32, yakuhaiChun: 33, yakuhaiSeat: seatWind, yakuhaiRound: roundWind,
    };
    const kind = kinds[id];
    return kind !== undefined && counts[kind]! >= 3;
  }

  const aim = isFold || best.plan === "win" || best.forecast.win < aimLimitsOf(best).minWin ? []
    : best.forecast.aims.flatMap(({ id, share, points }) => (id !== "commonOnly" && share > aimLimitsOf(best).share && !COMMON_YAKU.includes(id) && !isHeld(id) ? [{ id, share, points }] : []))
      .sort((a, b) => b.share - a.share || b.points - a.points).slice(0, AIM.maxNamed).map(({ id }) => id);

  const canBeYaku = (kind: TileKind) => kind >= 31 || kind === seatWind || kind === roundWind;
  /** 一枚だけの字牌の使い道。0 = 雀頭にもならない、1 = 雀頭だけ、2以上 = 集めれば役になる */
  const worthOf = (kind: TileKind) => (canBeYaku(kind) && sight.unseen[kind]! >= 2 ? sight.unseen[kind]! : Math.min(1, sight.unseen[kind]!));

  /** 役牌がまだ一枚も出ていないときや、もっと使い道のない字牌が手に残るときは、切る理由にならないのでnull */
  function loneHonorOf(): LoneHonor | null {
    const [first] = best.steps;
    if (first.type !== "discard" || isFold || best.plan === "win" || best.shanten === 0) return null;
    const kind = kindOf(first.tile);
    if (!isHonor(kind) || counts[kind] !== 1) return null;
    const [isWind, isSeat, isRound] = [kind < 31, kind === seatWind, kind === roundWind];
    const seen = 3 - sight.unseen[kind]!;
    if (seen === 0 && canBeYaku(kind)) return null;
    if (counts.some((count, other) => count === 1 && isHonor(other) && worthOf(other) < worthOf(kind))) return null;
    const isUseful = best.forecast.aims.some(({ id, share }) => share >= AIM.share && HONOR_YAKU.includes(id as YakuId));
    if (isUseful && (seen < 3 || best.forecast.aims[0]!.id === "kokushi")) return null;
    return { tile: first.tile, seen, isWind, isSeat, isRound, evidence: locationsOf(sight, kind).filter(({ at }) => at !== "hand") };
  }

  function picksOf(): Choice[] {
    if (view.respondingTo || best.plan === "win" || isFold || !canWin(best)) return [];
    const all = candidates.filter((each) => each.plan !== "win" && canWin(each) && (each === best || each.forecast.dealInNow - best.forecast.dealInNow < DANGER_GAP));
    const likely = all.reduce((a, b) => (b.forecast.win > a.forecast.win ? b : a));
    const winFor = ({ forecast }: Candidate, id: AimId) => (forecast.aims.find((aim) => aim.id === id)?.share ?? 0) * forecast.win;
    const isAlsoOwn = (each: Candidate, { ids: [id], win }: Aim) => each !== best && isFar(each) && win < winFor(best, id!) * AIM.far.apart;
    const highs = all.flatMap((each) => aimsOf(each).map((row) => ({ each, row })))
      .filter(({ each, row }) => !isAlsoOwn(each, row) && !COMMON_YAKU.includes(row.ids[0] as YakuId) && row.ids[0] !== "commonOnly" && row.win >= PICK.minWin && row.win >= likely.forecast.win * PICK.winRatio).sort((a, b) => b.row.points - a.row.points);
    // 点数がほぼ同じ役なら、推奨のまま狙える。
    const high = highs.find(({ each, row }) => each === best && row.points * PICK.points > highs[0]!.row.points) ?? highs[0];
    const own: Choice = { candidateId: best.id, labels: ["balance"], aims: aimsOf(best).slice(0, AIM.maxNamed) };
    const picks = [own];
    if (!high || high.each === best || high.row.points <= valueOf(best, "points") * PICK.points) {
      own.labels.push("highPoints");
      if (high?.each === best && high.row.points > valueOf(best, "points") * PICK.points) own.aims = [high.row];
    } else picks.push({ candidateId: high.each.id, labels: ["highPoints"], aims: [high.row] });
    const same = picks.find(({ candidateId }) => candidateId === likely.id);
    if (likely.forecast.win - best.forecast.win < PICK.win) own.labels.push("highChance");
    else if (same) same.labels.push("highChance");
    else picks.push({ candidateId: likely.id, labels: ["highChance"], aims: aimsOf(likely).slice(0, AIM.maxNamed) });
    return picks;
  }

  /** 画面の数で見て、ownとotherのどちらが上か。0なら同じ */
  function difference(own: Candidate, other: Candidate, metric: Metric): number {
    if (metric === "points" && !(canWin(own) && canWin(other))) return 0;
    if (metric === "ukeire") return own.shanten === other.shanten ? own.ukeire.total - other.ukeire.total : 0;
    const shown = metric === "points" ? shownPoints : shownWin;
    const gap = shown(valueOf(own, metric)) - shown(valueOf(other, metric));
    return metric === "dealIn" && Math.abs(valueOf(own, metric) - valueOf(other, metric)) < TOLD_DEAL_IN ? 0 : gap;
  }
  const isBetter = (metric: Metric, gap: number) => (metric === "dealIn" ? gap < 0 : gap > 0);

  /** 劣るほうの候補が、その数で負けている量をおよその点数にしたもの */
  function sizeOf(loser: Candidate, winner: Candidate, metric: Metric): number {
    const [low, high] = [valueOf(loser, metric), valueOf(winner, metric)];
    if (metric === "win") return ((high - low) * (valueOf(loser, "points") + valueOf(winner, "points"))) / 2;
    if (metric === "points") return ((high - low) * (loser.forecast.win + winner.forecast.win)) / 2;
    return (low - high) * DEAL_IN_POINTS;
  }

  function lostBy(loser: Candidate, winner: Candidate): ("win" | "points" | "dealIn")[] {
    const isNotable = (metric: Metric) => {
      const [low, high] = [valueOf(loser, metric), valueOf(winner, metric)];
      return metric === "win" ? high - low >= NOTABLE_WIN : metric === "points" ? high - low >= NOTABLE_POINTS && high >= low * NOTABLE_POINT_RATIO : true;
    };
    return (["win", "points", "dealIn"] as const).filter((metric) => isBetter(metric, difference(winner, loser, metric)) && isNotable(metric))
      .sort((a, b) => sizeOf(loser, winner, b) - sizeOf(loser, winner, a));
  }

  /** 推奨なら切る、狙う役に使えない牌が残ること。何が邪魔なのかを一枚で言える */
  function leftBy(loser: Candidate, winner: Candidate, share: number = YAKU_CAUSE.share): Cause | null {
    const [kept, out] = [discardOf(winner)?.tile, discardOf(loser)?.tile];
    if (!kept || !out) return null;
    const id = winner.forecast.yaku.find(({ id, chance }) => {
      const isUsable = chance >= share ? usableIn(id, tilesOf(nodeOf.get(winner.id)!.hand)) : null;
      return isUsable && !isUsable(kindOf(kept)) && isUsable(kindOf(out));
    })?.id;
    return id ? { code: "LEFT", id, tile: kept } : null;
  }

  /** 両面では当たらない理由。もともと両面のない字牌ならnull */
  function clearedOf(shapes: DangerShape[], kind: TileKind): Extract<Cause, { code: "THREAT" }>["cleared"] {
    const ryanmen = shapes.filter(({ shape }) => shape === "ryanmen");
    if (ryanmen.length === 0) return null;
    const kindsOf = (by: DangerShape["blockedBy"], pick: (shape: DangerShape) => TileKind[]) => [...new Set(ryanmen.filter(({ blockedBy }) => blockedBy === by).flatMap(pick))];
    return { safe: kindsOf("genbutsu", ({ waits }) => waits.filter((wait) => wait !== kind)), gone: kindsOf("exhausted", ({ holds }) => holds.filter((held) => sight.unseen[held] === 0)) };
  }

  function causeOf(metric: Metric, loser: Candidate, winner: Candidate): Found {
    const { losses } = compare(loser.id, winner.id);
    const lossOf = <C extends Point["code"]>(code: C) => losses.find((point): point is Extract<Point, { code: C }> => point.code === code);
    const say = (cause: Cause): Found => ({ cause, evidence: [] });
    const tile = discardOf(loser)?.tile;
    const isMenzen = (candidate: Candidate) => nodeOf.get(candidate.id)!.isMenzen;
    if (metric === "dealIn") {
      const safety = lossOf("SAFETY");
      if (!safety || !(safety.isRiichi || safety.melds > 0)) return null;
      const { player, isRiichi, melds, risky, evidence } = safety;
      const { shapes } = dangerOf(sight, player, kindOf(risky));
      const open = shapes.filter(({ combinations }) => combinations > 0);
      if (open.length === 0) return null;
      const holds = open.filter(({ shape }) => shape === "ryanmen").map((each) => each.holds);
      return { cause: { code: "THREAT", player, isRiichi, melds, tile: risky, holds, shapes: holds.length > 0 ? [] : open.map(({ shape, holds }) => ({ shape, holds })), cleared: holds.length > 0 ? null : clearedOf(shapes, kindOf(risky)) }, evidence };
    }
    if (metric === "points") {
      const yaku = winner.forecast.yaku.filter(({ id, chance }) => !COMMON_YAKU.includes(id) && chance >= YAKU_CAUSE.share && chance - chanceOf(loser, id) >= YAKU_CAUSE.drop)
        .sort((a, b) => (b.chance - chanceOf(loser, b.id)) - (a.chance - chanceOf(loser, a.id)))[0];
      const left = yaku && leftBy(loser, winner);
      if (left?.code === "LEFT" && left.id === yaku?.id) return say(left);
      if (yaku) return say({ code: "YAKU", id: yaku.id, isLost: chanceOf(loser, yaku.id) < YAKU_CAUSE.lost });
      const other = discardOf(winner)?.tile;
      const doraIn = (face: typeof tile) => (face ? countDora([face], view.doraIndicators) : 0);
      if (tile && doraIn(tile) > doraIn(other)) return say({ code: "DORA", tile });
      return isCall(loser) && isMenzen(winner) ? say({ code: "NO_RIICHI" }) : null;
    }
    if (loser.shanten === 0 && loser.ukeire.total === 0) return say({ code: "NO_WAITS" });
    if (lossOf("NO_YAKU")) return say({ code: "NO_YAKU" });
    if (lossOf("FURITEN")) return say({ code: "FURITEN" });
    const only = lossOf("YAKU");
    if (only?.isOnly) return say({ code: "YAKU", id: only.id, isLost: chanceOf(loser, only.id) < YAKU_CAUSE.lost });
    const stay = stayOf(loser, winner);
    if (stay) return say(stay);
    if (isCall(loser) && !isCall(winner)) {
      if (loser.shanten <= winner.shanten && !canWin(loser)) return say({ code: "NO_OPEN_YAKU" });
      return isMenzen(winner) ? say({ code: "NO_RIICHI" }) : null;
    }
    if (!tile || isCall(loser) !== isCall(winner)) return null;
    if (loser.shanten < winner.shanten && loser.ukeire.total * 2 <= winner.ukeire.total) return say({ code: "NARROW", count: loser.ukeire.total });
    const left = loser.shanten <= winner.shanten ? leftBy(loser, winner) : null;
    if (left) return say(left);
    const pair = lossOf("YAKUHAI_PAIR");
    if (pair) return say({ code: "PON", tile: pair.tile });
    const isNarrower = loser.shanten > winner.shanten || (loser.shanten === winner.shanten && loser.ukeire.total < winner.ukeire.total);
    if (isNarrower) {
      const broken = brokenShape([...nodeOf.get(loser.id)!.hand.concealed, tile], tile);
      if (broken) return say({ code: "BROKEN", shape: broken.shape, tiles: broken.tiles });
      const kept = new Set(loser.ukeire.tiles.map(({ kind }) => kind));
      const kinds = winner.ukeire.tiles.filter(({ kind, count }) => count > 0 && !kept.has(kind)).map(({ kind }) => kind);
      // 「9萬を切ると9萬を受け入れられない」では、理由にならない
      const isSelfOnly = kinds.every((kind) => kind === kindOf(tile));
      if (loser.shanten === winner.shanten && !isSelfOnly && kinds.length <= MAX_LOST_KINDS) return say({ code: "TILES", kinds });
    }
    if (lossOf("LATER_WAITS")) return say({ code: "LATER_WAITS" });
    if (loser.shanten > winner.shanten) return say({ code: "FARTHER", count: loser.shanten - winner.shanten });
    const fewer = winner.ukeire.total - loser.ukeire.total;
    return loser.shanten === winner.shanten && loser.shanten > 0 && fewer >= NOTABLE_UKEIRE ? say({ code: "FEWER", count: fewer }) : null;
  }

  /** 数では言えるほど開かないとき、手に残る牌の違いを言う */
  function keptBy(loser: Candidate, winner: Candidate, metric: Metric | undefined): Found {
    if (isFold || metric === "dealIn" || !discardOf(loser) || isCall(loser) !== isCall(winner)) return null;
    const left = leftBy(loser, winner, KEPT_YAKU.share);
    if (left?.code === "LEFT" && chanceOf(winner, left.id) - chanceOf(loser, left.id) >= KEPT_YAKU.drop) return { cause: left, evidence: [] };
    // 開いた数があるのに原因が見つからないとき、別の数の原因をつなぐと理屈が合わない
    if (metric) return null;
    return causeOf("points", loser, winner) ?? causeOf("win", loser, winner);
  }

  function stayOf(loser: Candidate, winner: Candidate): Cause | null {
    const isStuck = isCall(winner) && !isCall(loser) ? loser.shanten > winner.shanten : isCall(loser) && !isCall(winner) && loser.shanten === winner.shanten;
    return isStuck && loser.shanten > 0 ? { code: "STAYS", shanten: loser.shanten } : null;
  }

  /** 数の差ではなく、その行動を選んだこと自体の代償 */
  function costOf(loser: Candidate, winner: Candidate): Found {
    for (const point of compare(loser.id, winner.id).losses) {
      if (point.code === "MISS_WIN") return { cause: { code: "MISS_WIN", points: point.points }, evidence: [] };
      if (point.code === "ENDS_GAME" || point.code === "STICK_PLACE") return { cause: { code: point.code, place: point.place }, evidence: [] };
      if (point.code === "LOCKED" && point.hasRiichi) return { cause: { code: "LOCKED" }, evidence: [] };
    }
    const stay = stayOf(loser, winner);
    return stay && { cause: stay, evidence: [] };
  }

  /** 残りのツモでテンパイまで進む見込み。進むほど受け入れは減るので、多めの見積もりになる */
  function tenpaiChance({ shanten, ukeire }: Candidate, draws: number): number {
    const rate = ukeire.total / sight.unseenTotal;
    let [chance, exact] = [1, (1 - rate) ** draws];
    for (let hits = 0; hits < Math.min(shanten, draws + 1); hits++) {
      chance -= exact;
      exact *= ((draws - hits) / (hits + 1)) * (rate / (1 - rate));
    }
    return chance;
  }

  function closingOf(other: Candidate, metric: Metric | undefined): Closing | null {
    const lead = best.forecast.top - other.forecast.top;
    if (metric === "dealIn" && isFold && best.shanten > 0) {
      // 危険な牌を切ればもっと近づくなら、オリたあとの手の遠さは理由にならない
      const near = other.shanten < best.shanten ? other : best;
      if (near.shanten === 0) return null;
      const draws = drawsLeft(view, discardOf(best) === null);
      return { code: "FAR", shanten: near.shanten, isOther: near === other, draws: tenpaiChance(near, draws) < HARD_TENPAI ? draws : null };
    }
    if (metric === "dealIn" && best.shanten === 0 && other.shanten === 0 && best.ukeire.total === other.ukeire.total) return { code: "SAME_WAITS", count: best.ukeire.total };
    const [more = null] = lostBy(best, other);
    if (Math.abs(lead) < ALIKE_TOP) return { code: "ALIKE", more };
    if (lead < 0) return { code: "ALL_PLACES" };
    return more ? { code: "TRADE", more } : null;
  }

  function rivalAgainst(other: Candidate, by: Rival["by"]): Rival {
    const [metric] = lostBy(other, best);
    const found = (by === "win" ? costOf(other, best) : null) ?? (metric ? causeOf(metric, other, best) : costOf(other, best)) ?? (by === "ukeire" || by === "next" ? keptBy(other, best, metric) : null);
    return {
      candidateId: other.id, by, gap: metric && by !== "win" ? { metric, own: valueOf(best, metric), other: valueOf(other, metric) } : null,
      cause: found?.cause ?? null, closing: closingOf(other, metric), evidence: found?.evidence ?? [],
    };
  }

  function rivalOf(): Rival | null {
    if (best.plan === "win") return null;
    const win = candidates.find(({ plan }) => plan === "win");
    if (win) return rivalAgainst(win, "win");
    if (view.respondingTo) {
      const other = candidates.find((each) => isCall(each) !== isCall(best));
      return other ? rivalAgainst(other, isCall(other) ? "call" : "pass") : null;
    }
    const discards = candidates.filter((each) => discardOf(each));
    const near = Math.min(...discards.map(({ shanten }) => shanten));
    const kept = discards.filter(({ shanten }) => shanten === near);
    const widest = Math.max(...kept.map(({ ukeire }) => ukeire.total));
    // 枚数が同じ待ちなら、種類の多いほうが普通の形。
    const kindsOf = ({ ukeire }: Candidate) => (near === 0 ? ukeire.tiles.filter(({ count }) => count > 0).length : 0);
    const widestKinds = Math.max(...kept.filter(({ ukeire }) => ukeire.total === widest).map(kindsOf));
    const usual = kept.filter((each) => widest > 0 && each.ukeire.total === widest && kindsOf(each) === widestKinds);
    if (usual.length > 0 && !usual.some((each) => kindOfDiscard(each) === kindOfDiscard(best))) {
      return rivalAgainst(usual.find((each) => isRiichi(each) === (isRiichi(best) || best.shanten > 0)) ?? usual[0]!, "ukeire");
    }
    const riichi = isRiichi(best) ? undefined : discards.find((each) => isRiichi(each) && kindOfDiscard(each) === kindOfDiscard(best));
    if (riichi) return rivalAgainst(riichi, "riichi");
    const next = isFold ? undefined : discards.find((each) => each !== best && kindOfDiscard(each) !== kindOfDiscard(best));
    const rival = next && rivalAgainst(next, "next");
    // 言える違いがなければ、結論だけで終える
    return rival?.cause ? rival : null;
  }

  function reviewOf(each: Candidate): Review {
    const labels = picks.find(({ candidateId }) => candidateId === each.id)?.labels ?? [];
    const lead = best.forecast.top - each.forecast.top;
    const verdict = labels.length > 0 ? "pick" : Math.abs(lead) < ALIKE_TOP ? "alike" : lead < 0 ? "topOnly" : "loss";
    const cost = costOf(each, best);
    if (cost?.cause.code === "MISS_WIN") return { candidateId: each.id, verdict, labels, metric: null, farther: 0, changes: [], ...cost };
    // 下りる手では、アガリに近づく牌の数に意味がない
    const metrics: Metric[] = isFold ? ["dealIn"] : ["win", "points", "dealIn"];
    const changes = metrics.map((metric) => ({ metric, gap: difference(each, best, metric) })).filter(({ gap }) => gap !== 0)
      .map(({ metric, gap }) => ({ metric, isMore: gap > 0, isBetter: isBetter(metric, gap) }));
    // 損と言うのに、上がる数だけを並べて終わらない。
    if (verdict === "loss" && !changes.some((change) => !change.isBetter)) changes.push({ metric: "top", isMore: false, isBetter: false });
    const told = changes.filter((change) => !change.isBetter && change.metric !== "top").map(({ metric }) => metric)
      .sort((a, b) => sizeOf(each, best, b) - sizeOf(each, best, a));
    const [caused] = told.flatMap((metric) => { const cause = causeOf(metric, each, best); return cause ? [{ metric, ...cause }] : []; });
    const found = caused ?? cost;
    return { candidateId: each.id, verdict, labels, metric: caused?.metric ?? null, farther: found?.cause.code === "STAYS" || found?.cause.code === "FARTHER" ? 0 : Math.max(0, each.shanten - best.shanten), changes, cause: found?.cause ?? null, evidence: found?.evidence ?? [] };
  }

  function winOf(): Brief["win"] {
    const win = drafts.find(({ candidate }) => candidate.id === best.id)!.input.win;
    if (!win) return null;
    const { scores, endsGame } = settleWin(view, me, win.from, win.value.points);
    return { points: valueOf(best, "points"), from: placeOf(view.scores, me), to: placeOf(scores, me), endsGame };
  }

  const picks = picksOf();
  return {
    candidateId: best.id, isFold, aim, picks, loneHonor: loneHonorOf(), rival: rivalOf(), win: winOf(),
    reviews: Object.fromEntries(candidates.filter((each) => each !== best).map((each) => [each.id, reviewOf(each)])),
  };
}

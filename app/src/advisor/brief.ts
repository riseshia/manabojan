import type { TileFace, TileKind, YakuId } from "@contract";
import { AIM, COMMON_YAKU, DANGER_GAP, KEPT_YAKU, NOTABLE_POINT_RATIO, NOTABLE_POINTS, NOTABLE_UKEIRE, NOTABLE_WIN, PICK, TOLD_DEAL_IN, YAKU_CAUSE } from "./constants";
import type { Draft } from "./candidates";
import { dangersOf, threatOf } from "./danger";
import { divisionOf } from "./division";
import { createForks } from "./fork";
import { createEffects } from "./effects";
import type { Compare } from "./opinion";
import { canWin, shownPoints, shownWin, valueOf } from "./metrics";
import type { Judgement } from "./ranking";
import { discardOf } from "./reasons";
import { isFinalRound, placeOf, settleWin } from "./scoring";
import { brokenShape, remakeOf } from "./shapes";
import { locationsOf, type Sight } from "./sight";
import { countDora, countKinds, isHonor, isYaochu, kindOf, sortTiles, tilesOf } from "./tiles";
import { narrowingOf } from "./narrowing";
import type { Aim, AimId, Brief, Candidate, Cause, Choice, Fork, Hope, LoneHonor, Metric, Point, Rival, TileRef, Why } from "./types";

type Input = { sight: Sight; drafts: Draft[]; /** 良い順 */ candidates: Candidate[]; compare: Compare; judgement: Judgement; isSingle: boolean };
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
/** その役に使えない牌がこれより多く残る手は、まだその役に向かっているとは言えない */
const MAX_BLOCKERS = 2;

/** 同じ牌を持つ候補でも、割合がこの比まで下がれば、その役はもう主な狙いではない */
const NAMED_SHARE = 0.5;

/** 待ちのどれでアガっても付くと言える割合。計算の端数の分だけ1から離す */
const SURE_SHARE = 0.995;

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

export function briefOf({ sight, drafts, candidates, compare, judgement, isSingle }: Input): Brief {
  const { view } = sight;
  const { me } = view;
  const best = candidates[0]!;
  const exposuresOf = new Map(drafts.map(({ candidate, input }) => [candidate.id, input.exposures]));
  const nodeOf = new Map(drafts.map(({ candidate, input }) => [candidate.id, input.node]));
  const isFold = best.plan === "fold";
  const isCall = ({ steps: [first] }: Candidate) => first.type === "pon" || first.type === "chi";
  const isRiichi = (candidate: Candidate) => discardOf(candidate)?.riichi ?? false;
  const kindOfDiscard = (candidate: Candidate) => { const discard = discardOf(candidate); return discard && kindOf(discard.tile); };
  const chanceOf = ({ forecast }: Candidate, id: YakuId) => forecast.yaku.find((each) => each.id === id)?.chance ?? 0;

  const counts = countKinds([...tilesOf(view.hand), ...(view.drawn ? [view.drawn.tile] : [])]);
  const seatWind = 27 + ((me - view.dealer + 4) % 4);
  const roundWind = 27 + view.roundWind;

  const yakuhaiKinds: Partial<Record<AimId, TileKind>> = {
    yakuhaiHaku: 31, yakuhaiHatsu: 32, yakuhaiChun: 33, yakuhaiSeat: seatWind, yakuhaiRound: roundWind,
  };
  /** もう刻子がある役牌は、狙うのではなく持っている */
  function isHeld(id: YakuId, hand = view.hand): boolean {
    const kind = yakuhaiKinds[id];
    return kind !== undefined && (counts[kind]! >= 3 || hand.melds.some(({ tiles: [first] }) => kindOf(first!) === kind));
  }

  const canHope = (candidate: Candidate) => candidate.plan !== "fold" && candidate.plan !== "win" && candidate.forecast.win >= aimLimitsOf(candidate).minWin;
  const shareIn = ({ forecast }: Candidate, id: AimId) => forecast.aims.find((aim) => aim.id === id)?.share ?? 0;

  /** その役に近いかを決める、手の中の数。牌を数えて言えない役はnull */
  function piecesFor(id: AimId, candidate: Candidate): number | null {
    const held = countKinds(nodeOf.get(candidate.id)!.hand.concealed);
    const yakuhai = yakuhaiKinds[id];
    if (yakuhai !== undefined) return held[yakuhai]!;
    if (id === "chiitoitsu") return held.filter((count) => count >= 2).length;
    return id === "tanyao" ? held.reduce((sum, count, kind) => sum + (isYaochu(kind) ? count : 0), 0) : null;
  }

  /** 割合が境目を越えるか、越えた候補と同じだけ役の牌を持っているか。割合だけで決めると、同じ対子の話が候補によって出たり消えたりする */
  function isNamed(id: AimId, candidate: Candidate): boolean {
    const share = shareIn(candidate, id);
    if (share > aimLimitsOf(candidate).share) return true;
    const pieces = piecesFor(id, candidate);
    return pieces !== null && candidates.some((other) => canHope(other) && shareIn(other, id) > aimLimitsOf(other).share
      && piecesFor(id, other) === pieces && share >= shareIn(other, id) * NAMED_SHARE);
  }

  /** 狙える役。まだ手に残る、その役に使えない牌も一緒に挙げる */
  function hopesOf(candidate: Candidate): Hope[] {
    if (!canHope(candidate)) return [];
    const tiles = nodeOf.get(candidate.id)!.hand.concealed;
    // 場の風と自分の風が同じなら、同じ牌の名前を二度並べない
    const isTwice = (id: string) => id === "yakuhaiRound" && seatWind === roundWind;
    return candidate.forecast.aims
      .filter(({ id }) => id !== "commonOnly" && !isTwice(id) && isNamed(id, candidate) && !COMMON_YAKU.includes(id) && !isHeld(id, nodeOf.get(candidate.id)!.hand))
      .sort((a, b) => b.share - a.share || b.points - a.points).slice(0, AIM.maxNamed)
      .flatMap(({ id, share }): Hope[] => {
        const isUsable = usableIn(id as YakuId, tiles);
        const blockers = isUsable ? tiles.filter((tile) => !isUsable(kindOf(tile))) : [];
        return blockers.length > MAX_BLOCKERS ? [] : [{ id: id as YakuId, blockers, isSure: candidate.shanten === 0 && blockers.length === 0 && share >= SURE_SHARE }];
      });
  }

  const canBeYaku = (kind: TileKind) => kind >= 31 || kind === seatWind || kind === roundWind;
  /** 一枚だけの字牌の使い道。0 = 雀頭にもならない、1 = 雀頭だけ、2以上 = 集めれば役になる */
  const worthOf = (kind: TileKind) => (canBeYaku(kind) && sight.unseen[kind]! >= 2 ? sight.unseen[kind]! : Math.min(1, sight.unseen[kind]!));

  /** 役牌がまだ一枚も出ていないときや、もっと使い道のない字牌が手に残るときは、切る理由にならないのでnull */
  function loneHonorOf(candidate: Candidate): LoneHonor | null {
    const [first] = candidate.steps;
    if (first.type !== "discard" || isFold || candidate.plan === "win" || candidate.shanten === 0) return null;
    const kind = kindOf(first.tile);
    if (!isHonor(kind) || counts[kind] !== 1) return null;
    const [isWind, isSeat, isRound] = [kind < 31, kind === seatWind, kind === roundWind];
    const seen = 3 - sight.unseen[kind]!;
    if (seen === 0 && canBeYaku(kind)) return null;
    if (counts.some((count, other) => count === 1 && isHonor(other) && worthOf(other) < worthOf(kind))) return null;
    const isUseful = candidate.forecast.aims.some(({ id, share }) => share >= AIM.share && HONOR_YAKU.includes(id as YakuId));
    if (isUseful && (seen < 3 || candidate.forecast.aims[0]!.id === "kokushi")) return null;
    return { tile: first.tile, seen, isWind, isSeat, isRound, evidence: locationsOf(sight, kind).filter(({ at }) => at !== "hand") };
  }

  function picksOf(): Choice[] {
    if (view.respondingTo || best.plan === "win" || isFold || !canWin(best)) return [];
    if (fork) return forkPicks(fork);
    const all = candidates.filter((each) => each.plan !== "win" && canWin(each) && (each === best || each.forecast.dealInNow - best.forecast.dealInNow < DANGER_GAP));
    const likely = all.reduce((a, b) => (b.forecast.win > a.forecast.win ? b : a));
    const winFor = ({ forecast }: Candidate, id: AimId) => (forecast.aims.find((aim) => aim.id === id)?.share ?? 0) * forecast.win;
    const isAlsoOwn = (each: Candidate, { ids: [id], win }: Aim) => each !== best && isFar(each) && win < winFor(best, id!) * AIM.far.apart;
    const highs = all.flatMap((each) => aimsOf(each).map((row) => ({ each, row })))
      .filter(({ each, row }) => !isAlsoOwn(each, row) && !COMMON_YAKU.includes(row.ids[0] as YakuId) && row.ids[0] !== "commonOnly" && row.win >= PICK.minWin && row.win >= likely.forecast.win * PICK.winRatio).sort((a, b) => b.row.points - a.row.points);
    // 点数がほぼ同じ役なら、推奨のまま狙える。
    const high = highs.find(({ each, row }) => each === best && row.points * PICK.points > highs[0]!.row.points) ?? highs[0];
    const own: Choice = { candidateId: best.id, labels: ["balance"] };
    const picks = [own];
    // 役では言えなくても、いちばんアガりやすい候補のほうが高ければ、推奨を高打点とは呼ばない
    const isOutdone = likely.forecast.win - best.forecast.win >= PICK.win && valueOf(likely, "points") > valueOf(best, "points") * PICK.points;
    if (!high || high.each === best || high.row.points <= valueOf(best, "points") * PICK.points) {
      if (isOutdone) picks.push({ candidateId: likely.id, labels: ["highPoints"] });
      else own.labels.push("highPoints");
    } else picks.push({ candidateId: high.each.id, labels: ["highPoints"] });
    const same = picks.find(({ candidateId }) => candidateId === likely.id);
    if (likely.forecast.win - best.forecast.win < PICK.win) own.labels.push("highChance");
    else if (same) same.labels.push("highChance");
    else picks.push({ candidateId: likely.id, labels: ["highChance"] });
    return picks;
  }

  /** 文で二つの道を言うときは、札も同じ二つに付ける */
  function forkPicks({ fast, high }: Fork): Choice[] {
    const labelsOf = (id: Candidate["id"]): Choice["labels"] => [...(id === best.id ? ["balance" as const] : []), ...(id === high.candidateId ? ["highPoints" as const] : []), ...(id === fast.candidateId ? ["highChance" as const] : [])];
    return [...new Set([best.id, high.candidateId, fast.candidateId])].map((candidateId) => ({ candidateId, labels: labelsOf(candidateId) }));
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

  /** アガる確率も期待点数も、どちらが上とは言えないほど近い */
  const isSameHand = (a: Candidate, b: Candidate) => [...lostBy(a, b), ...lostBy(b, a)].every((metric) => metric === "dealIn");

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

  /** 切ったり鳴いたりする前の、テンパイまでに要る枚数 */
  const shantenNow = candidates.find(({ steps: [first] }) => first.type === "pass")?.shanten ?? Math.min(...candidates.map(({ shanten }) => shanten));
  function fartherOf(candidate: Candidate): Cause {
    // 鳴いて減った分と、打牌で増えた分が打ち消し合うこともある
    if (candidate.shanten <= shantenNow) return { code: "STAYS", shanten: candidate.shanten };
    const tile = discardOf(candidate)?.tile;
    const before = tile ? [...nodeOf.get(candidate.id)!.hand.concealed, tile] : [];
    const broken = tile ? brokenShape(before, tile) : null;
    const remake = broken && remakeOf(before, tile!, broken, (kind) => canBeYaku(kind) && sight.unseen[kind]! > 0);
    return {
      code: "FARTHER", from: shantenNow, to: candidate.shanten, broken: broken && { shape: broken.shape, tiles: broken.tiles },
      // そろった面子を崩してテンパイでなくなるなら、作り直すことは言わなくても分かる
      remake: shantenNow === 0 && remake?.code === "SET" ? null : remake,
    };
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
      const { evidence, canBeKokushi: _, ...danger } = dangersOf(sight, exposuresOf.get(loser.id)!, safety.risky);
      if (safety.isRiichi && danger.hits.length > 0) return { cause: { code: "THREAT", ...danger }, evidence: danger.hits.length > 1 ? evidence : safety.evidence };
      const found = threatOf(sight, safety, safety.risky);
      return found && { cause: { code: "THREAT", tile: safety.risky, hits: [found.threat], worst: safety.player, safe: [] }, evidence: safety.evidence };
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
      const shape = broken && { shape: broken.shape, tiles: broken.tiles };
      if (loser.shanten > winner.shanten) return say(fartherOf(loser));
      if (shape) return say({ code: "BROKEN", ...shape });
      const kept = new Set(loser.ukeire.tiles.map(({ kind }) => kind));
      const kinds = winner.ukeire.tiles.filter(({ kind, count }) => count > 0 && !kept.has(kind)).map(({ kind }) => kind);
      // 「9萬を切ると9萬を受け入れられない」では、理由にならない
      const isSelfOnly = kinds.every((kind) => kind === kindOf(tile));
      if (loser.shanten === winner.shanten && !isSelfOnly && kinds.length <= MAX_LOST_KINDS) return say({ code: "TILES", kinds });
    }
    if (lossOf("LATER_WAITS")) return say({ code: "LATER_WAITS" });
    const [from, to] = [winner.ukeire.total, loser.ukeire.total];
    return loser.shanten === winner.shanten && from - to >= NOTABLE_UKEIRE ? say({ code: "FEWER", from, to, isWait: loser.shanten === 0, why: narrowingOf({ hand: nodeOf.get(loser.id)!.hand, ukeire: loser.ukeire }, { hand: nodeOf.get(winner.id)!.hand, ukeire: winner.ukeire }, tile) }) : null;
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

  function rivalAgainst(other: Candidate, by: Rival["by"]): Rival {
    const [metric] = lostBy(other, best);
    const found = (by === "win" ? costOf(other, best) : null) ?? (metric ? causeOf(metric, other, best) : costOf(other, best)) ?? (by === "ukeire" || by === "next" ? keptBy(other, best, metric) : null);
    return {
      candidateId: other.id, by, gap: metric && by !== "win" ? { metric, own: valueOf(best, metric), other: valueOf(other, metric) } : null,
      cause: found?.cause ?? null, evidence: found?.evidence ?? [],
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
    // 同じ牌を切るリーチのほうが速くて高ければ、なぜリーチしないのかが一番の疑問になる
    const betterRiichi = isRiichi(best) ? undefined : discards.find((each) => isRiichi(each) && kindOfDiscard(each) === kindOfDiscard(best)
      && isBetter("win", difference(each, best, "win")) && isBetter("points", difference(each, best, "points")));
    if (betterRiichi) return rivalAgainst(betterRiichi, "riichi");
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
    return next ? rivalAgainst(next, "next") : null;
  }

  function winOf(): Why {
    const win = drafts.find(({ candidate }) => candidate.id === best.id)!.input.win!;
    const { scores, endsGame } = settleWin(view, me, win.from, win.value.points);
    return { code: "WIN", points: valueOf(best, "points"), from: placeOf(view.scores, me), to: placeOf(scores, me), endsGame };
  }

  const { fork, chase, mainWhy, placeWhy } = createForks({ view, candidates, judgement, isFinal: !isSingle && isFinalRound(view), causeOf });
  const picks = picksOf();
  const rival = rivalOf();
  const division = divisionFor();
  const { why, effects } = createEffects({ sight, drafts, candidates, picks, rival, canBeYaku, causeOf, costOf, fartherOf, hopesOf, loneHonorOf, division, winOf, isSameHand, judgement, mainWhy, placeWhy });
  return { candidateId: best.id, isFold, division, picks, why, chase, rival, effects };

  /** 推奨が鳴きなら鳴いたあとの手を、見送りなら今の手を分ける */
  function divisionFor(): Brief["division"] {
    if (best.plan === "win") return null;
    const { hand } = nodeOf.get(best.id)!;
    const division = divisionOf(sight, hand, discardOf(best)?.tile ?? null);
    const called = isCall(best) ? hand.melds.at(-1)! : null;
    if (!division || !called) return division;
    return { ...division, blocks: [{ role: "set", held: sortTiles(called.tiles), needs: [], missing: 0 }, ...division.blocks] };
  }
}

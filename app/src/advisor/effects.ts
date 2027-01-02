import type { TileFace, TileKind, YakuId } from "@contract";
import type { Draft } from "./candidates";
import { ALIKE_WIN, CLOSE_GAP, LINKS_WIN, NOTABLE_POINTS, NOTABLE_POINT_RATIO, NOTABLE_UKEIRE, TOLD_DEAL_IN } from "./constants";
import { dangersOf } from "./danger";
import { canWin, shownPoints, valueOf } from "./metrics";
import { createOutlook } from "./outlook";
import type { Judgement } from "./ranking";
import { discardOf } from "./reasons";
import { brokenShape, isIsolated } from "./shapes";
import { type Crowd, crowdOf, riichiReadsOf } from "./ryanmen";
import { type Sight, genbutsuOf } from "./sight";
import { meanOf } from "./spread";
import { countDora, countKinds, faceOf, isHonor, kindOf, shifted, tilesOf } from "./tiles";
import { narrowingOf } from "./narrowing";
import type { Candidate, Cause, Chance, Choice, Division, Effect, Hope, Why, LoneHonor, Merit, Metric, Rival, Spread, TileRef, WinReason } from "./types";

type Found = { cause: Cause; evidence: TileRef[] } | null;
type Input = {
  sight: Sight; drafts: Draft[]; /** 良い順 */ candidates: Candidate[]; picks: Choice[]; rival: Rival | null;
  canBeYaku: (kind: TileKind) => boolean;
  causeOf: (metric: Metric, loser: Candidate, winner: Candidate) => Found;
  costOf: (loser: Candidate, winner: Candidate) => Found;
  /** テンパイまでに要る枚数の変化 */
  fartherOf: (candidate: Candidate) => Cause;
  hopesOf: (candidate: Candidate) => Hope[];
  loneHonorOf: (candidate: Candidate) => LoneHonor | null;
  /** 画面に出す、推奨のあとの手牌の分け方。文は、これと食い違うことを言わない */
  division: Division | null;
  winOf: () => Why;
  isSameHand: (a: Candidate, b: Candidate) => boolean;
  judgement: Judgement;
  /** 分かれ道や着順の理由があれば、ほかの理由より先に言う */
  mainWhy: Why | null;
  /** 着順の見込みで選んだときだけ */
  placeWhy: ((otherId: Candidate["id"]) => Why) | null;
};

/** 失うものを挙げるのは、危険も入れて二つまで */
const MAX_CAUSES = 2;
/** 遠くてリーチに向かえないと言うのは、テンパイまでこの枚数から */
const FAR_SHANTEN = 2;
/** 受け入れの広さをほめるのは、テンパイまでこの枚数まで。遠い手はほとんどの牌が入るので、理由にならない */
const TOLD_WIDEST = 2;
/** 受け入れが増えた、減ったと言うのは、枚数に加えて割合もこれだけ動いたとき */
const NOTABLE_UKEIRE_RATIO = 0.1;
const DRAGON_YAKU: readonly YakuId[] = ["yakuhaiHaku", "yakuhaiHatsu", "yakuhaiChun"];

/** 二つの見込みを「同じくらい」と言ってよいか。低い確率どうしは、差が小さくても比で見る */
const isAlikeWin = (a: number, b: number): boolean => Math.abs(a - b) < ALIKE_WIN.gap && Math.min(a, b) >= Math.max(a, b) * ALIKE_WIN.ratio;

/** 見えていない牌のうち、この牌とつながるものの枚数 */
export function linksOf(kind: TileKind, unseen: readonly number[]): number {
  return [0, -2, -1, 1, 2].reduce((sum, offset) => {
    const near = offset === 0 ? kind : shifted(kind, offset);
    return sum + (near === null ? 0 : unseen[near]!);
  }, 0);
}

export function createEffects({ sight, drafts, candidates, picks, rival, canBeYaku, causeOf, costOf, fartherOf, hopesOf, loneHonorOf, division, winOf, isSameHand, judgement, mainWhy, placeWhy }: Input): { why: Why; effects: Record<Candidate["id"], Effect> } {
  const { view, threats, unseen } = sight;
  const best = candidates[0]!;
  const isFold = best.plan === "fold";
  const isPairs = division?.blocks.every(({ role }) => role === "pair") ?? false;
  const inputOf = new Map(drafts.map(({ candidate, input }) => [candidate.id, input]));
  const isCall = ({ steps: [first] }: Candidate) => first.type === "pon" || first.type === "chi";
  const tileOf = (candidate: Candidate) => discardOf(candidate)?.tile ?? null;
  const restOf = (candidate: Candidate) => inputOf.get(candidate.id)!.node.hand.concealed;
  const winReasonOf = createOutlook(sight);
  const isRiichi = (candidate: Candidate) => discardOf(candidate)?.riichi ?? false;
  /** 同じ行動の中での、テンパイまでの近さと受け入れの最大 */
  const peersOf = (candidate: Candidate) => candidates.filter((each) => each.plan !== "win" && (each === candidate || (discardOf(each) !== null && isCall(each) === isCall(candidate))));
  const waitsOf = ({ ukeire }: Candidate) => ukeire.tiles.filter(({ count }) => count > 0).map(({ kind }) => kind);
  /** この手で、役がなくロンできない */
  const hasNoYaku = ({ shanten, value, ukeire }: Candidate) => shanten === 0 && ukeire.total > 0 && value.noYaku === "all";
  const why = mainWhy ?? checked(whyOf());
  return { why, effects: Object.fromEntries(candidates.map((candidate) => [candidate.id, effectOf(candidate)])) };

  /** 「同じくらい」と言う文は、画面の数でもそう見えるときだけ残す */
  function checked(found: Why): Why {
    const otherId = found.code === "ALIKE" ? found.otherId : found.code === "RIVAL" && found.rival.by !== "win" && !found.rival.cause && !found.rival.gap ? found.rival.candidateId : null;
    // アガれない手で受け入れの広さを理由にしても、勧める牌が上になったわけにはならない
    if (found.code === "RIVAL" && found.rival.by !== "win" && !judgement.isByStyle && !canWin(best)) return balanceWith(found.rival.candidateId);
    if (!otherId || isSameHand(best, candidates.find(({ id }) => id === otherId)!)) return found;
    if (judgement.isByStyle) return { code: "DISTANCE", shanten: best.shanten };
    return balanceWith(otherId);
  }

  function balanceWith(otherId: Candidate["id"]): Why {
    if (placeWhy) return placeWhy(otherId);
    const [own, other] = [best.id, otherId].map((id) => judgement.evaluations.find((each) => each.id === id)!.total);
    return { code: "BALANCE", otherId, isClose: own! - other! < CLOSE_GAP };
  }

  function whyOf(): Why {
    if (best.plan === "win") return winOf();
    if (isFold) return foldWhy();
    if (isCall(best)) return callWhy();
    if (rival && (rival.by === "call" || rival.by === "win")) return { code: "RIVAL", rival, wider: null };
    if (rival?.by === "ukeire" && (rival.cause || rival.gap)) {
      const other = candidates.find(({ id }) => id === rival.candidateId)!;
      return { code: "RIVAL", rival, wider: other.shanten < best.shanten ? "tenpai" : other.ukeire.total > best.ukeire.total ? "tiles" : null };
    }
    if (isRiichi(best)) return riichiWhy();
    if (rival?.by === "riichi") return { code: "RIVAL", rival, wider: null };
    if (best.shanten === 0) return { code: "WAITS", kinds: waitsOf(best), count: best.ukeire.total };
    const honor = loneHonorOf(best);
    if (honor) return { code: "HONOR", honor };
    return spareWhy();
  }

  function foldWhy(): Why {
    const near = Math.min(...candidates.map(({ shanten }) => shanten));
    if (near >= FAR_SHANTEN) return { code: "FAR", shanten: near, player: threats.length === 1 ? threats[0]! : null };
    const pushes = candidates.filter((each) => each.shanten === near && tileOf(each) !== null);
    const [safest] = [...pushes].sort((a, b) => a.forecast.dealInNow - b.forecast.dealInNow);
    const isCostly = safest && safest.forecast.dealInNow - best.forecast.dealInNow >= TOLD_DEAL_IN;
    return isCostly ? { code: "COSTLY", tile: tileOf(safest)!, isTenpai: near === 0 } : { code: "UNLIKELY" };
  }

  function callWhy(): Why {
    const pass = candidates.find(({ steps: [first] }) => first.type === "pass")!;
    const { melds } = inputOf.get(best.id)!.node.hand;
    const yaku = yakuMadeBy(kindOf(melds.at(-1)!.tiles[0]!), melds.at(-1)!.type === "pon");
    if (best.shanten >= pass.shanten && !yaku) return rival ? { code: "RIVAL", rival, wider: null } : { code: "ALIKE", otherId: pass.id };
    return { code: "CALL", from: pass.shanten, to: best.shanten, meld: melds.at(-1)!.tiles, yaku };
  }

  function yakuMadeBy(kind: TileKind, isPon: boolean): YakuId | null {
    if (!isPon || !canBeYaku(kind)) return null;
    return kind >= 31 ? DRAGON_YAKU[kind - 31]! : kind === 27 + view.roundWind ? "yakuhaiRound" : "yakuhaiSeat";
  }

  function riichiWhy(): Why {
    const dama = candidates.find((each) => !isRiichi(each) && tileOf(each) === tileOf(best));
    if (dama && hasNoYaku(dama)) return { code: "ONLY_RIICHI" };
    const [from, to] = [dama ? valueOf(dama, "points") : 0, valueOf(best, "points")];
    if (from > 0 && to >= from * NOTABLE_POINT_RATIO) return { code: "RIICHI_POINTS", from: shownPoints(from), to: shownPoints(to) };
    return { code: "WAITS", kinds: waitsOf(best), count: best.ukeire.total };
  }

  /** 推奨の牌が余るとき、次によい余り牌と比べて、実際に差を作ったものを言う */
  function spareWhy(): Why {
    const tile = tileOf(best)!;
    const next = rival && candidates.find(({ id }) => id === rival.candidateId)!;
    const isSpare = division?.left.includes(tile) && best.shanten === Math.min(...peersOf(best).map(({ shanten }) => shanten)) && brokenShape([...restOf(best), tile], tile) === null;
    const others = candidates.filter((each) => each !== best && each.shanten === best.shanten && each.plan !== "win" && tileOf(each) !== null
      && kindOf(tileOf(each)!) !== kindOf(tile) && brokenShape([...restOf(each), tileOf(each)!], tileOf(each)!) === null);
    // 数の差に名前の付く原因があれば、牌のつながりより先に言う。つながりだけでは、点や危険で決まった推奨を取り違える
    if (rival?.gap && rival.cause && rival.gap.metric !== "win") return { code: "RIVAL", rival, wider: null };
    const shown = [...new Set(others.map((each) => tileOf(each)!))].filter((face) => division?.left.includes(face));
    if (isSpare && !isPairs && !isHonor(kindOf(tile)) && shown.length > 0) {
      const count = linksOf(kindOf(tile), unseen);
      const isFewest = others.every((each) => count < linksOf(kindOf(tileOf(each)!), unseen) && best.forecast.win >= each.forecast.win - LINKS_WIN);
      if (isFewest) return { code: "LINKS", tile, others: shown, count };
    }
    if (rival?.cause) return { code: "RIVAL", rival, wider: null };
    if (isSpare && !(isPairs && countKinds(restOf(best))[kindOf(tile)]! > 0)) return { code: "SPARE", tile, isPairs };
    return rival?.gap ? { code: "RIVAL", rival, wider: null } : { code: "ALIKE", otherId: (next ?? best).id };
  }

  function effectOf(candidate: Candidate): Effect {
    const evidence: TileRef[] = [];
    const risk = riskOf(candidate, evidence);
    const isFolding = isFold && candidate.plan === "fold";
    const cost = candidate === best ? null : costOf(candidate, best);
    const isMissed = cost?.cause.code === "MISS_WIN";
    const isPlain = candidate.plan !== "win" && !isFolding && !isMissed;
    const merit = isPlain && candidate.plan !== "fold" ? meritOf(candidate) : null;
    if (merit?.code === "HONOR") evidence.push(...merit.honor.evidence);
    const causes = isMissed ? [cost.cause] : isPlain && candidate.plan !== "fold" ? causesOf(candidate, merit, risk) : [];
    // 残る役牌の話は、もう済んでいる
    const keptYaku = merit?.code === "VALUE_KEPT" ? yakuMadeBy(kindOf(merit.yaku), true) : null;
    return {
      candidateId: candidate.id, risk, safeLeft: isFolding ? Math.max(0, (candidate.safeTurns?.genbutsu ?? 0) - (tileOf(candidate) ? 1 : 0)) : 0,
      merit, causes,
      hopes: isPlain ? hopesOf(candidate).filter(({ id }) => id !== keptYaku) : [], chance: isPlain ? chanceOf(candidate, merit, causes, risk) : null, evidence,
    };
  }

  /** リーチした人がいれば必ず言う */
  function riskOf(candidate: Candidate, evidence: TileRef[]): Effect["risk"] {
    const tile = tileOf(candidate);
    if (!tile || candidate.plan === "win") return null;
    const { evidence: found, canBeKokushi, ...danger } = dangersOf(sight, inputOf.get(candidate.id)!.exposures, tile);
    evidence.push(...found);
    if (danger.hits.length === 0) return danger.safe.length > 0 ? { code: "SAFE", tile, safe: danger.safe, canBeKokushi } : null;
    const isLeast = isFold && candidate === best && candidates.every(({ forecast }) => forecast.dealInNow >= best.forecast.dealInNow);
    return { code: "THREAT", ...danger, isLeast, crowd: isLeast ? null : crowdFor(tile), isWorse: candidate !== best && tileOf(best) !== null && danger.hits.some(({ isRiichi }) => isRiichi) && candidate.forecast.dealInNow - best.forecast.dealInNow >= TOLD_DEAL_IN };
  }

  function crowdFor(tile: TileFace): Crowd | null {
    const [read, ...others] = riichiReadsOf(sight);
    const crowd = read && others.length === 0 ? crowdOf(read, kindOf(tile)) : null;
    if (!crowd) return null;
    const picked = tileOf(best);
    const ref = picked && genbutsuOf(sight, read!.player).get(kindOf(picked));
    return { ...crowd, safe: !ref ? null : ref.at === "river" && ref.player === read!.player ? "OWN" : "PASSED" };
  }

  function meritOf(candidate: Candidate): Merit | null {
    const tile = tileOf(candidate);
    const { shanten, ukeire } = candidate;
    const isNotable = (gap: number) => gap >= NOTABLE_UKEIRE && gap >= best.ukeire.total * NOTABLE_UKEIRE_RATIO;
    if (isCall(candidate)) {
      const { type, tiles } = inputOf.get(candidate.id)!.node.hand.melds.at(-1)!;
      const id = yakuMadeBy(kindOf(tiles[0]!), type === "pon");
      if (id && why.code !== "CALL") return { code: "YAKU_MADE", id };
    }
    // 待ちが推奨と同じなら、上の文か絵ですでに見えている
    const isSameWaits = candidate === best ? why.code === "WAITS" : best.shanten === 0 && waitsOf(candidate).join() === waitsOf(best).join();
    if (shanten === 0) return ukeire.total > 0 && !isSameWaits ? { code: "WAITS", kinds: waitsOf(candidate), count: ukeire.total } : null;
    if (candidate !== best && isCall(candidate) === isCall(best) && tile) {
      if (shanten < best.shanten) return { code: "NEARER", count: best.shanten - shanten };
      if (shanten === best.shanten && isNotable(ukeire.total - best.ukeire.total)) return { code: "WIDER", from: best.ukeire.total, to: ukeire.total };
    }
    if (!tile || isCall(candidate)) return null;
    const honor = why.code === "HONOR" && candidate === best ? null : loneHonorOf(candidate);
    if (honor) return { code: "HONOR", honor };
    const kept = valueKept(candidate, tile);
    if (kept) return kept;
    const peers = peersOf(candidate);
    const isNearest = shanten === Math.min(...peers.map((each) => each.shanten));
    if (!isNearest) return null;
    if (candidate !== best && !isHonor(kindOf(tile)) && isIsolated(restOf(candidate), tile)) return { code: "ISOLATED" };
    const widest = Math.max(...peers.filter((each) => each.shanten === shanten).map((each) => each.ukeire.total));
    return shanten <= TOLD_WIDEST && ukeire.total === widest && ukeire.total > 0 ? { code: "WIDEST", count: ukeire.total } : null;
  }

  function whyNarrower(own: Candidate, other: Candidate, tile: TileFace) {
    const [mine, theirs] = [own, other].map(({ id, ukeire }) => ({ hand: inputOf.get(id)!.node.hand, ukeire }));
    return narrowingOf(mine!, theirs!, tile);
  }

  function causesOf(candidate: Candidate, merit: Merit | null, risk: Effect["risk"]): Cause[] {
    const tile = tileOf(candidate);
    const { shanten, ukeire } = candidate;
    const found: Cause[] = [];
    const add = (cause: Cause | null | undefined) => {
      if (cause && cause.code !== "THREAT" && !found.some(({ code }) => code === cause.code)) found.push(cause);
    };
    const noYaku = candidate !== best && isCall(candidate) && !isCall(best) ? causeOf("win", candidate, best)?.cause : null;
    if (noYaku?.code === "NO_YAKU" || noYaku?.code === "NO_OPEN_YAKU") add(noYaku);
    if (isCall(candidate) && view.hand.melds.every(({ type }) => type === "ankan")) add({ code: "NO_RIICHI" });
    if (candidate !== best) add(costOf(candidate, best)?.cause);
    if (shanten === 0 && ukeire.total === 0) add({ code: "NO_WAITS" });
    else if (hasNoYaku(candidate) && !noYaku) add({ code: "NO_YAKU" });
    else if (shanten === 0 && candidate.isFuriten) add({ code: "FURITEN" });

    const sameAction = peersOf(candidate);
    // 推奨は、同じ行動の中で最も早い手と比べる。ほかの候補は、推奨と比べる
    const from = candidate === best || isCall(candidate) !== isCall(best) || !tile
      ? sameAction.filter((each) => each !== candidate).sort((a, b) => a.shanten - b.shanten || b.ukeire.total - a.ukeire.total)[0] : best;
    if (tile && from && shanten > from.shanten) add(fartherOf(candidate));
    else if (tile && from && merit?.code !== "WAITS" && shanten === from.shanten && from.ukeire.total - ukeire.total >= Math.max(NOTABLE_UKEIRE, from.ukeire.total * NOTABLE_UKEIRE_RATIO)) add({ code: "FEWER", from: from.ukeire.total, to: ukeire.total, isWait: shanten === 0, why: whyNarrower(candidate, from, tile) });
    // 崩れる形は、枚数の理由として言うか、もっと大きな理由に譲る
    const fewer = found.find((cause) => cause.code === "FEWER");
    if (fewer?.code === "FEWER" && fewer.why) found.splice(0, found.length, ...found.filter(({ code }) => code !== "BROKEN"));
    if (!tile && view.respondingTo && unseen[kindOf(view.respondingTo.tile)]! < 3) {
      const called = kindOf(view.respondingTo.tile);
      if (countKinds(restOf(candidate))[called]! >= 2) add({ code: "LAST", tile: view.respondingTo.tile, count: unseen[called]! });
    }
    if (candidate !== best && canWin(candidate) && isCall(candidate) === isCall(best)) {
      const lost = causeOf("points", candidate, best)?.cause;
      if (lost?.code === "YAKU" || lost?.code === "LEFT" || lost?.code === "DORA") add(lost);
    } else if (candidate === best && tile && countDora([tile], view.doraIndicators) > 0) add({ code: "DORA", tile });
    // 危険があれば、それも失うものの一つに数える。崩れるものと枚数を言う文は、それだけで長い
    const isLong = found.some((cause) => cause.code === "FARTHER" && cause.broken);
    // 危険の文があるときは、面子を作り直すことまで言う場所がない
    const told = found.map((cause) => (risk?.code === "THREAT" && cause.code === "FARTHER" && cause.remake?.code === "SET" ? { ...cause, remake: null } : cause));
    return told.slice(0, merit || risk?.code === "THREAT" || isLong ? 1 : MAX_CAUSES);
  }

  /** 役にならない字牌の対子は、切っても役牌が残るなら惜しくない */
  function valueKept(candidate: Candidate, tile: TileFace): Merit | null {
    const kind = kindOf(tile);
    const counts = countKinds(restOf(candidate));
    if (!isHonor(kind) || canBeYaku(kind) || counts[kind] !== 1) return null;
    for (const { tiles } of inputOf.get(candidate.id)!.node.hand.melds) counts[kindOf(tiles[0]!)]! += tiles.every((each) => each === tiles[0]) ? tiles.length : 0;
    const values = counts.flatMap((count, each) => (canBeYaku(each) && (count >= 3 || (count === 2 && unseen[each]! > 0)) ? [each] : []));
    const [most] = values.sort((a, b) => counts[b]! - counts[a]! || a - b);
    return most === undefined ? null : { code: "VALUE_KEPT", tile, yaku: faceOf(most), isMade: counts[most]! >= 3 };
  }

  /** 上の文か、この候補の文ですでに枚数を言ったものは、確率の理由として繰り返さない */
  function isTold(code: WinReason["code"], candidate: Candidate, merit: Merit | null, causes: Cause[]): boolean {
    const said: string[] = [...causes, ...(merit ? [merit] : [])].map((each) => each.code);
    const has = (...codes: (Cause | Merit)["code"][]) => codes.some((each) => said.includes(each));
    if (code === "DISTANCE") return has("FARTHER", "STAYS", "NEARER") || why.code === "FAR" || (why.code === "CALL" && candidate === best);
    if (code === "TILES") return has("WIDEST", "WIDER", "WAITS", "FEWER", "NARROW", "NO_WAITS") || (why.code === "WAITS" && candidate.shanten === 0);
    return false;
  }

  function chanceOf(candidate: Candidate, merit: Merit | null, causes: Cause[], risk: Effect["risk"]): Chance {
    const { win } = candidate.forecast;
    // 危険と、手の変わり方まで言うと、カードの高さに理由の入る場所がない
    const isFull = risk?.code === "THREAT" && (merit !== null || causes.length > 0);
    if (candidate.plan === "fold") return { win, than: "fold", points: null, reason: null };
    if (candidate === best || isFold || !canWin(candidate) || !canWin(best)) return { win, than: "own", points: null, reason: canWin(candidate) && !isFull ? winReasonOf(candidate, (code) => isTold(code, candidate, merit, causes)) : null };
    const labels = picks.find(({ candidateId }) => candidateId === candidate.id)?.labels ?? [];
    const gap = win - best.forecast.win;
    // 「確率」の札を付けた牌や、確率で劣るから勧めないと書いた牌を、同じくらいとは言わない
    const isNamed = labels.includes("highChance") || (rival?.candidateId === candidate.id && rival.gap?.metric === "win");
    const than = isAlikeWin(win, best.forecast.win) && !isNamed ? "same" : gap > 0 ? "more" : "less";
    return { win, than, points: pointsGap(candidate), reason: null };
  }

  /** 平均と、画面に出す分布の両方が同じ向きに開いたときだけ */
  function pointsGap({ forecast }: Candidate): Chance["points"] {
    const pairs = [[forecast.points, best.forecast.points], [forecast.spread && meanOf(forecast.spread), best.forecast.spread && meanOf(best.forecast.spread)]];
    const isUp = (a: number | null, b: number | null) => a !== null && b !== null && a - b >= NOTABLE_POINTS && a >= b * NOTABLE_POINT_RATIO;
    if (pairs.every(([own, other]) => isUp(own!, other!))) return "more";
    return pairs.every(([own, other]) => isUp(other!, own!)) ? "less" : null;
  }
}

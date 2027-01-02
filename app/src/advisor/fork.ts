import type { PlayerView } from "@contract";
import { CLOSE_GAP, COMMON_YAKU, DANGER_GAP, FINAL_PLACE_VALUES, FORK, NOTABLE_REACH, NOTABLE_UKEIRE, NOTABLE_WIN, PICK, YAKU_CAUSE } from "./constants";
import { canWin, shownPoints } from "./metrics";
import { aimedNeed, isAnyEnough, needFor, reachOf, shareFrom } from "./places";
import type { Judgement } from "./ranking";
import { discardOf } from "./reasons";
import { placeOf } from "./scoring";
import { PLAYERS } from "./tiles";
import type { Aim, Candidate, Cause, Chase, FastReason, Fork, HighReason, Metric, Place, Why } from "./types";

type Input = { view: PlayerView; /** 良い順 */ candidates: Candidate[]; judgement: Judgement; isFinal: boolean; causeOf: (metric: Metric, loser: Candidate, winner: Candidate) => { cause: Cause } | null };

const pointsOf = ({ forecast }: Candidate) => forecast.points ?? 0;
const isCall = ({ steps: [first] }: Candidate) => first.type === "pon" || first.type === "chi";
const isRiichi = (candidate: Candidate) => discardOf(candidate)?.riichi ?? false;

/** aは速く、bは高い。見積もりの揺れに埋もれる差では、分かれたとは言わない */
const isOpposite = (a: Candidate, b: Candidate) => a.forecast.win - b.forecast.win >= FORK.win && pointsOf(b) - pointsOf(a) >= FORK.points && pointsOf(b) >= pointsOf(a) * FORK.pointRatio;

type Pair = [fast: Candidate, high: Candidate];

/** 速さと点数の分かれ道と、最後の局の着順の話。解説の中心にする理由を決める */
export function createForks({ view, candidates, judgement, isFinal, causeOf }: Input) {
  const best = candidates[0]!;
  const isByPlace = judgement.basis.kind === "place";
  const totalOf = ({ id }: Candidate) => judgement.evaluations.find((each) => each.id === id)!.total;
  const lossOf = (each: Candidate) => totalOf(best) - totalOf(each);

  function forkOf(): Fork | null {
    // 遠い手の差は、見積もりの揺れに埋もれる
    if (judgement.isByStyle || best.plan === "win" || best.plan === "fold" || !canWin(best)) return null;
    const open = candidates.filter((each) => each === best || (each.plan !== "win" && each.plan !== "fold" && each.forecast.win >= FORK.minWin && each.forecast.points !== null));
    const near = nearPair(open.filter((each) => isByPlace || lossOf(each) < FORK.gap));
    // 最後の局では、損をしてまで別の道を選ぶかどうかも着順で決まる
    const pair = near ?? (isFinal ? null : costlyPair(open));
    if (!pair) return null;
    const [fast, high] = pair;
    const risk = high.forecast.dealIn - fast.forecast.dealIn;
    const riskNow = high.forecast.dealInNow - fast.forecast.dealInNow;
    const isRisky = (sign: 1 | -1) => risk * sign >= FORK.dealIn || riskNow * sign >= DANGER_GAP;
    return {
      fast: { candidateId: fast.id, reason: fastReason(fast, high) }, high: { candidateId: high.id, reason: highReason(high, fast) },
      riskier: isRisky(1) ? "high" : isRisky(-1) ? "fast" : null, isCostly: !near,
    };
  }

  function nearPair(pool: Candidate[]): Pair | null {
    const fastest = pool.reduce((a, b) => (b.forecast.win > a.forecast.win ? b : a));
    // 推奨とほとんど変わらない道を、別の道として並べない
    const fast = fastest.forecast.win - best.forecast.win < PICK.win ? best : fastest;
    const highest = pool.filter((each) => each.forecast.win >= fast.forecast.win * FORK.winRatio).reduce((a, b) => (pointsOf(b) > pointsOf(a) ? b : a), fast);
    const high = pointsOf(highest) <= pointsOf(best) * PICK.points ? best : highest;
    return isOpposite(fast, high) ? [fast, high] : null;
  }

  /** 損の大きい道は、いちばん速いものといちばん高いもののうち、損の小さい一つだけを言う。いま切る牌がはっきり危ないだけの道は、目標が違っても知らせない */
  function costlyPair(pool: Candidate[]): Pair | null {
    const pairs = pool.filter((each) => each.forecast.dealInNow - best.forecast.dealInNow < DANGER_GAP).map((each): Pair => (each.forecast.win > best.forecast.win ? [each, best] : [best, each]))
      .filter(([fast, high]) => isOpposite(fast, high) && high.forecast.win >= fast.forecast.win * FORK.winRatio);
    const fastest = pairs.filter(([, high]) => high === best).sort(([a], [b]) => b.forecast.win - a.forecast.win).slice(0, 1);
    const highest = pairs.filter(([fast]) => fast === best).sort(([, a], [, b]) => pointsOf(b) - pointsOf(a)).slice(0, 1);
    const lossIn = ([fast, high]: Pair) => lossOf(fast === best ? high : fast);
    return [...fastest, ...highest].sort((a, b) => lossIn(a) - lossIn(b))[0] ?? null;
  }

  function fastReason(fast: Candidate, other: Candidate): FastReason | null {
    if (fast.shanten < other.shanten) return isCall(fast) && !isCall(other) ? { code: "MELD" } : { code: "NEARER", from: other.shanten, to: fast.shanten };
    const [from, to] = [other.ukeire.total, fast.ukeire.total];
    return fast.shanten === other.shanten && to - from >= NOTABLE_UKEIRE ? { code: fast.shanten === 0 ? "WAITS" : "WIDER", from, to } : null;
  }

  function highReason(high: Candidate, other: Candidate): HighReason | null {
    if (isRiichi(high) && !isRiichi(other) && other.shanten === 0) return { code: "RIICHI" };
    const cause = causeOf("points", other, high)?.cause;
    if (cause?.code === "YAKU" || cause?.code === "LEFT") return { code: "YAKU", id: cause.id };
    if (cause?.code === "DORA") return { code: "DORA", tile: cause.tile };
    const shareIn = ({ forecast }: Candidate, id: Aim["ids"][number]) => forecast.aims.find((aim) => aim.id === id)?.share ?? 0;
    for (const { id, share } of high.forecast.aims) {
      if (id !== "commonOnly" && !COMMON_YAKU.includes(id) && share >= YAKU_CAUSE.share && share - shareIn(other, id) >= YAKU_CAUSE.drop) return { code: "YAKU", id };
    }
    return cause?.code === "NO_RIICHI" ? { code: "MENZEN" } : null;
  }

  const fork = forkOf();
  const isOver = best.plan === "win" || best.plan === "fold" || !canWin(best);
  const need = isFinal && !isOver ? aimedNeed(view, candidates) : null;

  function chaseOf(): Chase | null {
    if (!need) return null;
    const { spread, points } = best.forecast;
    const reach = reachOf(spread, need.ron);
    const isEnough = (points: number | null) => reach !== "sure" && reach !== "often" && points !== null && ["sure", "often"].includes(reachOf(spread, points) ?? "");
    return { ...need, reach, isAny: isAnyEnough(view, need, spread), usual: points === null ? null : shownPoints(points), isTsumoEnough: isEnough(need.tsumo), isDirectEnough: isEnough(need.direct) };
  }

  /** 着順の見込みで決まった推奨を、比べる候補との差で言う */
  function placeWhy(otherId: Candidate["id"]): Why {
    const other = candidates.find(({ id }) => id === otherId)!;
    const gapOf = (of: (candidate: Candidate) => number) => of(best) - of(other);
    const [win, points, safety] = [gapOf(({ forecast }) => forecast.win), gapOf(pointsOf), -gapOf(({ forecast }) => forecast.dealIn)];
    const reachGap = need?.ron && best.forecast.spread && other.forecast.spread ? shareFrom(best.forecast.spread, need.ron) - shareFrom(other.forecast.spread, need.ron) : 0;
    const by = reachGap >= NOTABLE_REACH ? "points" as const : safety >= DANGER_GAP && safety > win ? "dealIn" as const : win >= NOTABLE_WIN ? "win" as const : gapOf(totalOf) < CLOSE_GAP ? "even" as const : "place" as const;
    return {
      code: "PLACE", otherId, by, otherIs: -win >= NOTABLE_WIN ? "fast" : -points >= FORK.points ? "high" : null,
      place: cutOf(other), reason: by === "points" ? highReason(best, other) : null, lead: placeOf(view.scores, view.me) === 1 ? leadOf() : null,
    };
  }

  /** 見込みの差をいちばん大きく作っている着順。1なら、トップになる確率の差 */
  function cutOf({ id }: Candidate): Place {
    const [own, others] = [best.id, id].map((each) => judgement.basis.places!.get(each)!);
    const within = (chances: number[], place: Place) => chances.slice(0, place).reduce((sum, chance) => sum + chance, 0);
    const weightOf = (place: 1 | 2 | 3) => (within(own!, place) - within(others!, place)) * (FINAL_PLACE_VALUES[place - 1]! - FINAL_PLACE_VALUES[place]!);
    return ([1, 2, 3] as const).reduce((a, b) => (weightOf(b) > weightOf(a) ? b : a), 1);
  }

  function leadOf() {
    const second = Math.max(...PLAYERS.filter((player) => player !== view.me).map((player) => view.scores[player]));
    return { gap: view.scores[view.me] - second, isEnough: isAnyEnough(view, needFor(view, 1), best.forecast.spread) };
  }

  /** ほかの理由より先に言うもの。なければnull */
  function mainWhy(): Why | null {
    if (isOver) return null;
    const sides = fork && [fork.fast.candidateId, fork.high.candidateId];
    if (!isByPlace) return fork && { code: "FORK", ...fork };
    if (judgement.basis.roundTopId !== best.id) return placeWhy(judgement.basis.roundTopId);
    return sides ? placeWhy(sides.find((id) => id !== best.id)!) : null;
  }

  return { fork, chase: chaseOf(), mainWhy: mainWhy(), placeWhy: isByPlace ? placeWhy : null };
}

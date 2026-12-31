import type { PlayerIndex, TileFace, TileKind, YakuId } from "@contract";
import { BAD_GAP, CLOSE_GAP, COMMON_YAKU, DANGER_GAP, NOTABLE_DEAL_IN, NOTABLE_POINTS, NOTABLE_POINT_RATIO, NOTABLE_WIN, SAFER_GAP, SAME_HAND_GAP, SPLIT, TIE_GAP } from "./constants";
import type { Draft } from "./candidates";
import { exposureTo } from "./dealIn";
import { dangerOf } from "./danger";
import { type Evaluation, currentTurn } from "./evaluate";
import type { HandNode } from "./handGraph";
import { type Judgement, isNeedlessRisk } from "./ranking";
import { discardOf } from "./reasons";
import { afterRiichi, isFinalRound, placeOf, settleWin } from "./scoring";
import { brokenShape, isIsolated } from "./shapes";
import { type Sight, discardedCount, genbutsuOf, locationsOf } from "./sight";
import { PLAYERS, countDora, countKinds, doraKindOf, isDragon, isHonor, kindOf, shifted } from "./tiles";
import type { Candidate, Grade, Opinion, Point, PointsGap, SafetyBasis, TileRef } from "./types";

type Side = { draft: Draft; candidate: Candidate; evaluation: Evaluation };
type Comparison = Pick<Opinion, "losses" | "gains">;
type Input = { sight: Sight; drafts: Draft[]; candidates: Candidate[]; judgement: Judgement };
/** 二つの候補を比べて、前のほうが劣る点と優る点。どの組でも比べられる */
export type Compare = (id: Candidate["id"], againstId: Candidate["id"]) => Comparison;

/** 順位の単位1つが、点数にしておよそ何点か。速さと打点のどちらが効いたかを比べるときだけ使う */
const POINTS_PER_UNIT = 125;
/** 役を失う話をするのは、付く見込みが高く、点数もはっきり下がるときだけ */
const YAKU_LOSS = { chance: 0.5, drop: 0.3, pointRatio: 1.3 };
/** 平均の点数の差は、これより小さければ理由にならない */
const TELLABLE_POINTS = 250;
/** 遠い手の受け入れは、これくらい違わなければ速さに響かない */
const TRIVIAL_WIDTH = { shanten: 2, count: 4, ratio: 0.1 };
/** 同じ1位と言ってはいけない損。片方だけがアガれない手や、ロンできない手 */
const SEVERE: readonly Point["code"][] = ["NO_YAKU", "FURITEN", "MISS_WIN", "ENDS_GAME"];
const actionOf = ({ steps: [first] }: Candidate) => (first.type === "pon" || first.type === "chi" ? "call" : first.type);
const callOf = ({ steps: [first] }: Candidate) => (first.type === "pon" || first.type === "chi" ? `${first.type}:${first.use.join()}` : first.type);

export function opinionsOf({ sight, drafts, candidates, judgement }: Input): { opinions: Record<Candidate["id"], Opinion>; compare: Compare } {
  const { view, threats } = sight;
  const { me } = view;
  const { evaluations, ranks } = judgement;
  const draftOf = new Map(drafts.map((draft) => [draft.candidate.id, draft]));
  const candidateOf = new Map(candidates.map((candidate) => [candidate.id, candidate]));
  const sides = evaluations.map((evaluation): Side =>
    ({ evaluation, draft: draftOf.get(evaluation.id)!, candidate: candidateOf.get(evaluation.id)! }));
  const sideOf = new Map(sides.map((side) => [side.candidate.id, side]));
  const top = sides[0]!;
  const doras = view.doraIndicators.map(doraKindOf);
  const seatWind = 27 + ((me - view.dealer + 4) % 4);
  const isYakuhai = (kind: TileKind) => isDragon(kind) || kind === seatWind || kind === 27 + view.roundWind;
  const opponents = PLAYERS.filter((player) => player !== me).sort((a, b) => ((a - me + 4) % 4) - ((b - me + 4) % 4));
  const rateTo = opponents.map((player) => ({ player, rateOf: exposureTo(sight, player, currentTurn(view)) }));

  const winOf = ({ candidate: { forecast } }: Side) => forecast.win / (1 - forecast.dealInNow);
  const pointsOf = ({ candidate: { forecast } }: Side) => forecast.points ?? 0;
  const handOf = ({ evaluation: { attack, dealInNow } }: Side) => attack / (1 - dealInNow);

  /** aがbより劣る点と優る点。大きいものから並べる */
  const compare = (a: Side, b: Side): Comparison => ({ losses: lossesOf(a, b), gains: lossesOf(b, a) });

  /** aがbに比べて失うもの */
  function lossesOf(a: Side, b: Side): Point[] {
    const found: { size: number; point: Point }[] = [];
    const add = (size: number, point: Point | null) => { if (point) found.push({ size, point }); };
    if (b.candidate.plan === "win" && a.candidate.plan !== "win") return [{ code: "MISS_WIN", points: pointsOf(b) }];
    const { win } = a.draft.input;
    if (win && b.candidate.plan !== "win") {
      const settled = settleWin(view, me, win.from, win.value.points);
      if (settled.endsGame && placeOf(settled.scores, me) > 1) return [{ code: "ENDS_GAME", place: placeOf(settled.scores, me) }];
    }
    const [winA, winB] = [winOf(a), winOf(b)];
    const [pointsA, pointsB] = [pointsOf(a), pointsOf(b)];
    // 着順が変わらない局面では、打点や速さが下がっても手の価値は変わらない。それを損とは言わない。
    const isHandEqual = Math.abs(handOf(a) - handOf(b)) < SAME_HAND_GAP;
    const isFar = b.candidate.shanten >= 0 && winB < NOTABLE_WIN && winA < NOTABLE_WIN;

    const speed = ((winB - winA) * (pointsA + pointsB)) / 2 / POINTS_PER_UNIT;
    const isSlower = winB - winA >= NOTABLE_WIN;
    if (!isHandEqual && isSlower) add(speed, speedLoss(a, b));
    else if (a.candidate.shanten > b.candidate.shanten && (!isFar || callOf(a.candidate) !== callOf(b.candidate))) add(Math.max(speed, 0), shantenLoss(a, b));

    const cheaper = ((pointsB - pointsA) * (winA + winB)) / 2 / POINTS_PER_UNIT;
    if (!isHandEqual && pointsA > 0 && pointsB - pointsA >= NOTABLE_POINTS && pointsB >= pointsA * NOTABLE_POINT_RATIO) add(cheaper, pointsLoss(a, b));

    const risk = b.evaluation.risk - a.evaluation.risk;
    const riskier = a.candidate.forecast.dealInNow - b.candidate.forecast.dealInNow;
    const isOnlyDifference = isHandEqual && Math.abs(a.evaluation.keep - b.evaluation.keep) < SAME_HAND_GAP;
    if (riskier >= NOTABLE_DEAL_IN) add(Math.max(risk, 0), safetyLoss(a, b));
    else if (isOnlyDifference && riskier >= SAFER_GAP) add(0, visibleSafety(a, b));

    if (a.evaluation.keep < b.evaluation.keep) {
      // 鳴くかどうかを比べるときに、切る牌の使い道を言っても答えにならない。
      if (callOf(a.candidate) === callOf(b.candidate)) add(b.evaluation.keep - a.evaluation.keep, keepLoss(a));
    }
    if (a.candidate.plan === "fold" && b.candidate.plan === "fold") {
      const [mine, other] = [a, b].map(({ candidate: { safeTurns } }) => safeTurns?.lowRisk ?? 0);
      if (mine! < other!) add(handOf(b) - handOf(a), { code: "SAFE_TURNS", tile: discardOf(b.candidate)?.tile ?? null });
    }
    const [mineRiichi, otherRiichi] = [a, b].map(({ candidate }) => discardOf(candidate)?.riichi ?? false);
    if (mineRiichi && !otherRiichi && discardOf(a.candidate)?.tile === discardOf(b.candidate)?.tile) add(0, riichiLoss());
    if (actionOf(a.candidate) === "call" && actionOf(b.candidate) === "pass" && a.candidate.shanten === b.candidate.shanten && b.candidate.shanten > 0) {
      add(0, { code: "NOT_CLOSER", shanten: a.candidate.shanten });
    }
    if (found.length === 0 && b.evaluation.total - a.evaluation.total > TIE_GAP) add(0, faintLoss(a, b));
    if (found.length === 0 && b.evaluation.total - a.evaluation.total >= CLOSE_GAP) add(0, a.candidate.shanten > b.candidate.shanten ? shantenLoss(a, b) : { code: "OVERALL" });
    return found.sort((x, y) => y.size - x.size).map(({ point }) => point);
  }

  /** どれも目立たないが、合わせると差になるとき。最も大きいものを言う */
  function faintLoss(a: Side, b: Side): Point | null {
    const speed = (winOf(b) - winOf(a)) * pointsOf(b);
    const points = (pointsOf(b) - pointsOf(a)) * winOf(b);
    const risk = (b.evaluation.risk - a.evaluation.risk) * POINTS_PER_UNIT;
    // 大きい順に、言葉にできるものを探す。
    return [{ size: speed, of: speedLoss }, { size: points, of: pointsLoss }, { size: risk, of: visibleSafety }]
      .filter(({ size }) => size > 0).sort((x, y) => y.size - x.size)
      .reduce<Point | null>((found, { of }) => found ?? of(a, b), null);
  }

  function riichiLoss(): Point {
    const [now, after] = [placeOf(view.scores, me), placeOf(afterRiichi(view).scores, me)];
    if (isFinalRound(view) && after > now) {
      const below = view.scores.filter((score, player) => player !== me && score <= view.scores[me]);
      return { code: "STICK_PLACE", place: after, lead: view.scores[me] - Math.max(...below) };
    }
    return { code: "LOCKED", hasRiichi: threats.length > 0 };
  }

  function shantenLoss(a: Side, b: Side): Point {
    const discard = discardOf(a.candidate);
    const broken = discard && !isIsolated(a.draft.input.node.hand.concealed, discard.tile) && actionOf(a.candidate) === actionOf(b.candidate)
      ? brokenShape([...a.draft.input.node.hand.concealed, discard.tile], discard.tile) : null;
    return { code: "SHANTEN", from: b.candidate.shanten, to: a.candidate.shanten, broken };
  }

  function speedLoss(a: Side, b: Side): Point | null {
    const [mine, other] = [a.candidate, b.candidate];
    const ratio = winOf(a) / winOf(b);
    // 門前なら、テンパイまではリーチという役が残っている。
    const canLackYaku = !a.draft.input.node.isMenzen || mine.shanten === 0;
    if (canLackYaku && mine.value.noYaku === "all" && mine.shanten <= 1 && other.value.noYaku !== "all") return { code: "NO_YAKU", ratio };
    if (mine.isFuriten && !other.isFuriten) return { code: "FURITEN", ratio };
    if (mine.shanten > other.shanten) return shantenLoss(a, b);
    const only = onlyYakuLost(a, b);
    if (only) return only;
    const pair = callOf(mine) === callOf(other) ? yakuhaiPair(a) : null;
    if (pair) return pair;
    if (mine.shanten < other.shanten) return winLoss(a, b);
    const counts = new Map(mine.ukeire.tiles.map(({ kind, count }) => [kind, count]));
    const lost = other.ukeire.tiles.filter(({ kind }) => !counts.has(kind)).map(({ kind }) => kind);
    const count = other.ukeire.total - mine.ukeire.total;
    const isTrivial = mine.shanten >= TRIVIAL_WIDTH.shanten && (count < TRIVIAL_WIDTH.count || count < other.ukeire.total * TRIVIAL_WIDTH.ratio);
    if (count > 0 && !isTrivial) {
      return mine.shanten === 0 ? { code: "WAITS", count, kinds: lost }
        : { code: "WIDTH", count, own: mine.ukeire.total, other: other.ukeire.total, kinds: lost, shanten: mine.shanten };
    }
    const [waits, otherWaits] = [a, b].map(({ draft }) => waitsAtTenpai(draft.input.node));
    if (waits !== null && otherWaits !== null && otherWaits! - waits! >= 0.5) return { code: "LATER_WAITS" };
    return winLoss(a, b);
  }

  /** 百分率にして同じなら、違うとは言わない */
  function winLoss(a: Side, b: Side): Point | null {
    const [own, other] = [a, b].map(({ candidate: { forecast } }) => forecast.win) as [number, number];
    return Math.round(other * 100) > Math.round(own * 100) ? { code: "WIN", own, other } : null;
  }

  function pointsLoss(a: Side, b: Side): Point | null {
    const [mine, other] = [discardOf(a.candidate), discardOf(b.candidate)];
    const valueOf = (tile: TileFace | undefined) => (tile ? countDora([tile], view.doraIndicators) : 0);
    const gap: PointsGap = { points: pointsOf(b) - pointsOf(a), own: pointsOf(a), other: pointsOf(b) };
    if (gap.points < TELLABLE_POINTS) return null;
    if (other?.riichi && !mine?.riichi && mine?.tile === other.tile) return { code: "POINTS", by: "dama", ...gap };
    if (mine && valueOf(mine.tile) > valueOf(other?.tile)) return { code: "DORA", tile: mine.tile, ...gap };
    const yaku = b.candidate.forecast.yaku.find(({ id, chance }) => !COMMON_YAKU.includes(id) && chance >= YAKU_LOSS.chance &&
      chance - chanceOf(a, id) >= YAKU_LOSS.drop && pointsOf(b) >= pointsOf(a) * YAKU_LOSS.pointRatio);
    if (yaku) return { code: "YAKU", id: yaku.id, isOnly: false, ...gap };
    if (actionOf(a.candidate) === "call" && b.draft.input.node.isMenzen) return { code: "POINTS", by: "call", ...gap };
    return { code: "POINTS", by: "shape", ...gap };
  }

  const chanceOf = ({ candidate }: Side, id: YakuId) => candidate.forecast.yaku.find((each) => each.id === id)?.chance ?? 0;

  /** 鳴いた手で、ただ一つの役を失う */
  function onlyYakuLost(a: Side, b: Side): Point | null {
    // 門前の手には、リーチという別の役がある。
    if (a.draft.input.node.isMenzen || b.draft.input.node.isMenzen) return null;
    const own = b.candidate.forecast.yaku.filter(({ id }) => !COMMON_YAKU.includes(id));
    const [first, second] = own;
    if (!first || first.chance < 0.9 || (second && second.chance >= 0.1) || chanceOf(a, first.id) >= 0.5 || a.candidate.forecast.win === 0) return null;
    return { code: "YAKU", id: first.id, isOnly: true, points: 0, own: 0, other: 0 };
  }

  function yakuhaiPair({ candidate, draft }: Side): Point | null {
    const tile = discardOf(candidate)?.tile;
    if (!tile || candidate.shanten < 1) return null;
    const kind = kindOf(tile);
    const isPair = isYakuhai(kind) && countKinds(draft.input.node.hand.concealed)[kind] === 1 && sight.unseen[kind]! > 0;
    return isPair ? { code: "YAKUHAI_PAIR", tile } : null;
  }

  function keepLoss({ candidate, evaluation }: Side): Point | null {
    const tile = discardOf(candidate)?.tile;
    if (!tile || evaluation.keep >= 0) return null;
    const kind = kindOf(tile);
    if (isHonor(kind)) {
      if (isYakuhai(kind) && sight.unseen[kind]! >= 2) return { code: "KEEP", tile, use: "yakuhai" };
      return discardedCount(sight, kind) > 0 ? { code: "KEEP", tile, use: "safe" } : null;
    }
    return doras.some((dora) => dora === kind || [-2, -1, 1, 2].some((offset) => shifted(kind, offset) === dora)) ? { code: "KEEP", tile, use: "dora" } : null;
  }

  /** テンパイしたときの待ちの平均枚数。展開していない手はnull */
  function waitsAtTenpai({ shanten, draws }: HandNode): number | null {
    if (shanten !== 1 || !draws) return null;
    const reached = draws.map(({ count, children }) => ({ count, width: Math.max(0, ...children.map(({ ukeire }) => ukeire)) }));
    const total = reached.reduce((sum, { count }) => sum + count, 0);
    return total === 0 ? null : reached.reduce((sum, { count, width }) => sum + count * width, 0) / total;
  }

  /** 小さな差は、河や通った牌のような見える根拠があるときだけ理由にする。計算上の差だけでは、確かめようがない */
  function visibleSafety(a: Side, b: Side): Point | null {
    const point = safetyLoss(a, b);
    return point?.code === "SAFETY" && point.isSmall && point.basis === "other" ? null : point;
  }

  /** aの牌がbの牌より危ない相手と、そう言える卓上の根拠 */
  function safetyLoss(a: Side, b: Side): Point | null {
    const [risky, safer] = [discardOf(a.candidate)?.tile ?? null, discardOf(b.candidate)?.tile ?? null];
    if (!risky) return null;
    const rates = rateTo.map(({ player, rateOf }) => ({
      player, risky: rateOf(kindOf(risky)).rate, safer: safer ? rateOf(kindOf(safer)).rate : 0,
    }));
    const [worst] = [...rates].sort((x, y) => (y.risky - y.safer) - (x.risky - x.safer));
    if (!worst || worst.risky <= worst.safer) return null;
    const isRiichi = threats.includes(worst.player);
    const difference = a.candidate.forecast.dealInNow - b.candidate.forecast.dealInNow;
    const known = safer ? basisFor(worst.player, kindOf(safer)) : { basis: "other" as const, evidence: [] };
    return {
      code: "SAFETY", risky, safer, player: worst.player, isRiichi, melds: view.players[worst.player].melds.filter(({ type }) => type !== "ankan").length,
      basis: known.basis,
      evidence: [...known.evidence, ...threatRefs(worst.player)], isSmall: difference < NOTABLE_DEAL_IN,
      chance: a.candidate.forecast.dealInNow,
    };
  }

  /** その人が危ないと言える、卓上の印。リーチの宣言牌か、鳴いた面子 */
  function threatRefs(player: PlayerIndex): TileRef[] {
    const { river, melds } = view.players[player];
    const declared = threats.includes(player) ? river.find(({ riichi }) => riichi) : undefined;
    if (declared) return [{ at: "river", player, seq: declared.seq }];
    return melds.flatMap(({ type }, meldIndex): TileRef[] => (type === "ankan" ? [] : [{ at: "meld", player, meldIndex }]));
  }

  function basisFor(player: PlayerIndex, kind: TileKind): { basis: SafetyBasis; evidence: TileRef[] } {
    const passed = genbutsuOf(sight, player).get(kind);
    if (passed) return { basis: passed.at === "river" && passed.player === player ? "river" : "passed", evidence: [passed] };
    const danger = dangerOf(sight, player, kind);
    if (danger.label === "suji" || danger.label === "kabe") return { basis: danger.label, evidence: danger.evidence };
    const seen = 4 - sight.unseen[kind]!;
    if (seen >= 3) return { basis: "seen", evidence: locationsOf(sight, kind) };
    return { basis: "other", evidence: [] };
  }

  const gapOf = (a: Side, b: Side) => Math.max(0, b.evaluation.total - a.evaluation.total);

  const isNeedless = (a: Side, b: Side) => isNeedlessRisk(a.candidate.forecast, b.candidate.forecast);
  /** 評価が誤差の範囲で並び、言葉にできる損もない。どちらかだけがアガれない手は並べない */
  const isAlike = (side: Side, against: Side) => gapOf(side, against) <= TIE_GAP && side.evaluation.isBackward === against.evaluation.isBackward && !isNeedless(side, against) &&
    (ranks.get(side.candidate.id) === ranks.get(against.candidate.id)
      ? !lossesOf(side, against).some((point) => SEVERE.includes(point.code) || (point.code === "YAKU" && point.isOnly))
      : lossesOf(side, against).length === 0);

  function gradeOf(side: Side, against: Side): Grade {
    const gap = gapOf(side, against);
    if (isAlike(side, against)) return "same";
    if (isNeedless(side, against)) return gap < BAD_GAP ? "weaker" : "bad";
    if (gap < CLOSE_GAP || ranks.get(side.candidate.id) === 1) return "near";
    return gap < BAD_GAP ? "weaker" : "bad";
  }

  const evidenceOf = (points: Point[]): TileRef[] => points.flatMap((point) => ("evidence" in point ? point.evidence : []));

  function opinionOf(side: Side, against: Side): Opinion {
    const compared = compare(side, against);
    return { candidateId: side.candidate.id, againstId: against.candidate.id, grade: gradeOf(side, against), ...compared,
      evidence: evidenceOf([...compared.losses.filter((point, index) => index === 0 || point.code === "SAFETY"), ...compared.gains.slice(0, 1)]) };
  }

  /** 推奨との差が小さく、得るものが逆を向く候補。ほかの候補は、推奨とこの候補のうち近いほうと比べる */
  function splitRival(): Side | null {
    if (top.candidate.plan === "win") return null;
    const danger = dangerRival();
    if (top.candidate.plan === "fold") return danger;
    const chaser = placeRival();
    if (chaser) return chaser;
    if (danger) return danger;
    for (const other of sides.slice(1)) {
      if (gapOf(other, top) > SPLIT.gap || other.candidate.plan === "fold" || Math.abs(top.candidate.forecast.top - other.candidate.forecast.top) > SPLIT.top) continue;
      if (actionOf(other.candidate) !== actionOf(top.candidate) && view.respondingTo === null) continue;
      const win = winOf(top) - winOf(other);
      const points = pointsOf(top) - pointsOf(other);
      const [low, high] = [pointsOf(top), pointsOf(other)].sort((a, b) => a - b);
      const isOpposite = Math.min(winOf(top), winOf(other)) >= SPLIT.minWin && win * points < 0 && Math.abs(win) >= SPLIT.win && Math.abs(points) >= SPLIT.points && high! >= low! * SPLIT.pointRatio;
      if (isOpposite) return hasBothMerits(other, null) ? other : null;
      const dealIn = top.candidate.forecast.dealInNow - other.candidate.forecast.dealInNow;
      if (threats.length > 0 && Math.abs(dealIn) >= DANGER_GAP && win * dealIn > 0 && Math.abs(win) >= SPLIT.win) return hasBothMerits(other, dealIn > 0 ? top : other) ? other : null;
    }
    return null;
  }

  /** 同じ1位に、放銃率のはっきり違う牌が並ぶとき。危ないほうに得るものがなければ、順位の段階で外れている */
  function dangerRival(): Side | null {
    for (const other of sides.slice(1)) {
      if (ranks.get(other.candidate.id) !== 1) continue;
      const dealIn = top.candidate.forecast.dealInNow - other.candidate.forecast.dealInNow;
      if (Math.abs(dealIn) < DANGER_GAP) continue;
      if (hasBothMerits(other, dealIn > 0 ? top : other)) return other;
    }
    return null;
  }

  /** 平均の成績では1位が上でも、トップになる確率だけなら別の候補がはっきり上になる局面 */
  function placeRival(): Side | null {
    if (placeOf(view.scores, me) === 1) return null;
    const [chaser] = [...sides].sort((a, b) => b.candidate.forecast.top - a.candidate.forecast.top);
    if (!chaser || chaser === top || chaser.candidate.forecast.top - top.candidate.forecast.top < SPLIT.topOnly) return null;
    return hasBothMerits(chaser, null) ? chaser : null;
  }

  /** 双方に言葉にできる得がある。守るか押すかなら、危ないほうの損と、安全なほうの手の損の両方が要る */
  function hasBothMerits(other: Side, riskier: Side | null): boolean {
    const { losses, gains } = compare(top, other);
    const isRisk = ({ code }: Point) => code === "SAFETY";
    return losses.some((point) => riskier === null || isRisk(point) === (riskier === top)) &&
      gains.some((point) => riskier === null || isRisk(point) === (riskier === other));
  }

  const rival = splitRival();
  const bases = rival ? [top, rival] : [top];
  const distance = (a: Side, b: Side) => Math.abs(winOf(a) - winOf(b)) * 5 + Math.abs(pointsOf(a) - pointsOf(b)) / 5000 + Math.abs(a.candidate.forecast.dealInNow - b.candidate.forecast.dealInNow) * 10;
  /** 鳴く牌が同じならその中の最善と、違う行動なら推奨と比べる */
  const baseFor = (side: Side): Side => {
    if (view.respondingTo && callOf(side.candidate) !== callOf(top.candidate)) return top;
    return [...bases].sort((a, b) => distance(side, a) - distance(side, b))[0]!;
  };
  const opinions = Object.fromEntries(sides.map((side) => [side.candidate.id, bases.includes(side)
    ? { candidateId: side.candidate.id, againstId: null, grade: "best" as const, losses: [], gains: [], evidence: [] }
    : opinionOf(side, baseFor(side))]));
  return { opinions, compare: (id, againstId) => compare(sideOf.get(id)!, sideOf.get(againstId)!) };
}

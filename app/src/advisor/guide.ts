import type { PlayerIndex, TileFace, TileKind, YakuId } from "@contract";
import { BAD_GAP, CLOSE_GAP, DANGER_GAP, FAR_SHANTEN, NOTABLE_DEAL_IN, NOTABLE_POINTS, NOTABLE_POINT_RATIO, NOTABLE_WIN, SAFER_GAP, SAME_HAND_GAP, SPLIT, TIE_GAP } from "./constants";
import type { Draft } from "./candidates";
import { exposureTo } from "./dealIn";
import { dangerOf } from "./danger";
import { type Evaluation, currentTurn, drawsLeft } from "./evaluate";
import type { HandNode } from "./handGraph";
import { type Judgement, isNeedlessRisk } from "./ranking";
import { discardOf } from "./reasons";
import { afterRiichi, isFinalRound, placeOf, settleWin, totalPoints } from "./scoring";
import { brokenShape, isIsolated } from "./shapes";
import { type Sight, discardedCount, genbutsuOf, heldTiles, locationsOf } from "./sight";
import { PLAYERS, countDora, countKinds, doraKindOf, faceOf, isDragon, isHonor, kindOf, shifted } from "./tiles";
import type { Candidate, Goal, Grade, Guide, NextStep, Opinion, Point, PointsGap, PushReason, SafetyBasis, SameTrait, SplitOption, TileRef, Trait } from "./types";

type Side = { draft: Draft; candidate: Candidate; evaluation: Evaluation };
type Comparison = Pick<Opinion, "losses" | "gains" | "longShot">;
type Input = { sight: Sight; drafts: Draft[]; candidates: Candidate[]; judgement: Judgement; goal: Goal; /** 他家を気にしないときの1位 */ handFirstId: string };

/** 順位の単位1つが、点数にしておよそ何点か。速さと打点のどちらが効いたかを比べるときだけ使う */
const POINTS_PER_UNIT = 125;
/** 打点が下がっても評価が変わらない理由になる、和了率の低さと点数の差 */
const LONG_SHOT = { win: 0.05, points: 1000 };
/** 役を失う話をするのは、付く見込みが高く、点数もはっきり下がるときだけ */
const YAKU_LOSS = { chance: 0.5, drop: 0.3, pointRatio: 1.3 };
/** これより危ない牌を切る推奨は、なぜ押すのかを先に言う */
const PUSH_DEAL_IN = 0.03;
/** 平均の点数の差は、これより小さければ理由にならない */
const TELLABLE_POINTS = 250;
/** 跳満を狙えると言える確率 */
const BIG_HAND = { haneman: 0.35, points: 12000, pointRatio: 1.3 };
/** 遠い手の受け入れは、これくらい違わなければ速さに響かない */
const TRIVIAL_WIDTH = { shanten: 2, count: 4, ratio: 0.1 };
/** 危ない牌を切る理由と言える大きさ */
const PUSH = { points: 3900, averagePoints: 5000, waits: 6, draws: 4, win: 0.35, lowRisk: 0.05 };
/** 同じ1位と言ってはいけない損。片方だけがアガれない手や、ロンできない手 */
const SEVERE: readonly Point["code"][] = ["NO_YAKU", "FURITEN", "MISS_WIN", "ENDS_GAME"];
/** 次に切る牌を安全と呼べる、今の牌との放銃率の差 */
const CALM_DEAL_IN = 0.005;
/** 鳴いても打点が変わらないと言える割合 */
const KEPT_POINTS = 0.9;
/** 「3・6萬、5・6筒、3索」までなら一息で読める */
const MAX_LISTED_KINDS = 7;
const MAX_LISTED_GROUPS = 3;
const MAX_OPTIONS = 3;
/** 手を見ればわかる役と、必ず付く役。失う役としては数えない */
const COMMON_YAKU: readonly YakuId[] = ["riichi", "doubleRiichi", "ippatsu", "menzenTsumo", "haitei", "houtei", "rinshan", "chankan"];

const actionOf = ({ steps: [first] }: Candidate) => (first.type === "pon" || first.type === "chi" ? "call" : first.type);
const callOf = ({ steps: [first] }: Candidate) => (first.type === "pon" || first.type === "chi" ? `${first.type}:${first.use.join()}` : first.type);

export function guideOf({ sight, drafts, candidates, judgement, goal, handFirstId }: Input): { guide: Guide; opinions: Record<Candidate["id"], Opinion> } {
  const { view, threats } = sight;
  const { me } = view;
  const { evaluations, ranks } = judgement;
  const draftOf = new Map(drafts.map((draft) => [draft.candidate.id, draft]));
  const candidateOf = new Map(candidates.map((candidate) => [candidate.id, candidate]));
  const sides = evaluations.map((evaluation): Side =>
    ({ evaluation, draft: draftOf.get(evaluation.id)!, candidate: candidateOf.get(evaluation.id)! }));
  const sideOf = new Map(sides.map((side) => [side.candidate.id, side]));
  const top = sides[0]!;
  const kindOfDiscard = ({ candidate }: Side) => { const tile = discardOf(candidate)?.tile; return tile === undefined ? null : kindOf(tile); };
  const handFirst = sideOf.get(handFirstId) ?? top;
  const isTurned = view.respondingTo === null && kindOfDiscard(handFirst) !== null && kindOfDiscard(handFirst) !== kindOfDiscard(top);
  const doras = view.doraIndicators.map(doraKindOf);
  const held = heldTiles(view);
  const seatWind = 27 + ((me - view.dealer + 4) % 4);
  const isYakuhai = (kind: TileKind) => isDragon(kind) || kind === seatWind || kind === 27 + view.roundWind;
  const opponents = PLAYERS.filter((player) => player !== me).sort((a, b) => ((a - me + 4) % 4) - ((b - me + 4) % 4));
  const rateTo = opponents.map((player) => ({ player, rateOf: exposureTo(sight, player, currentTurn(view)), safe: genbutsuOf(sight, player) }));

  const winOf = ({ candidate: { forecast } }: Side) => forecast.win / (1 - forecast.dealInNow);
  const pointsOf = ({ candidate: { forecast } }: Side) => forecast.points ?? 0;
  const handOf = ({ evaluation: { attack, dealInNow } }: Side) => attack / (1 - dealInNow);

  /** aがbより劣る点と優る点。大きいものから並べる */
  function compare(a: Side, b: Side): Comparison {
    const cons = lossesOf(a, b);
    const pros = lossesOf(b, a);
    const [loss] = cons;
    const chance = Math.max(a.candidate.forecast.win, b.candidate.forecast.win);
    const isCheap = loss !== undefined && "points" in loss && loss.code !== "MISS_WIN" && loss.points >= LONG_SHOT.points;
    return { losses: cons, gains: pros, longShot: isCheap && chance < LONG_SHOT.win && gapOf(a, b) < CLOSE_GAP ? chance : null };
  }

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
    const isBig = isHaneman(b) && !isHaneman(a);
    const gap: PointsGap = { points: pointsOf(b) - pointsOf(a), own: pointsOf(a), other: pointsOf(b), haneman: isBig ? { kinds: hanemanWaits(b) } : null };
    if (gap.points < TELLABLE_POINTS) return null;
    if (other?.riichi && !mine?.riichi && mine?.tile === other.tile) return { code: "POINTS", by: "dama", dama: damaOf(a, b), ...gap };
    if (mine && valueOf(mine.tile) > valueOf(other?.tile)) return { code: "DORA", tile: mine.tile, ...gap };
    const yaku = b.candidate.forecast.yaku.find(({ id, chance }) => !COMMON_YAKU.includes(id) && chance >= YAKU_LOSS.chance &&
      chance - chanceOf(a, id) >= YAKU_LOSS.drop && pointsOf(b) >= pointsOf(a) * YAKU_LOSS.pointRatio);
    if (yaku) return { code: "YAKU", id: yaku.id, isOnly: false, ...gap };
    if (actionOf(a.candidate) === "call" && b.draft.input.node.isMenzen) return { code: "POINTS", by: "call", dama: null, ...gap };
    return { code: "POINTS", by: "shape", dama: null, ...gap };
  }

  const isHaneman = ({ candidate: { forecast } }: Side) => forecast.haneman >= BIG_HAND.haneman;
  const hanemanWaits = ({ candidate: { waits } }: Side) =>
    waits.flatMap(({ tile, count, tsumo }) => (count > 0 && tsumo.ok && totalPoints(tsumo.points) >= BIG_HAND.points * (me === view.dealer ? 1.5 : 1) ? [kindOf(tile)] : []));

  /** 裏ドラと一発を除いた、ロンの最低点どうしの比べ方。リーチしても上がらないなら言わない */
  function damaOf({ candidate: { value: own } }: Side, { candidate: { value: riichi } }: Side): Extract<Point, { code: "POINTS" }>["dama"] {
    if (own.noYaku !== "none" || own.basis !== "completions" || riichi.min <= own.min) return null;
    return { own: own.min, riichi: riichi.min, yaku: own.yaku.find((id) => !COMMON_YAKU.includes(id)) ?? null };
  }

  const chanceOf = ({ candidate }: Side, id: YakuId) => candidate.forecast.yaku.find((each) => each.id === id)?.chance ?? 0;

  /** 鳴いた手で、ただ一つの役を失う */
  function onlyYakuLost(a: Side, b: Side): Point | null {
    // 門前の手には、リーチという別の役がある。
    if (a.draft.input.node.isMenzen || b.draft.input.node.isMenzen) return null;
    const own = b.candidate.forecast.yaku.filter(({ id }) => !COMMON_YAKU.includes(id));
    const [first, second] = own;
    if (!first || first.chance < 0.9 || (second && second.chance >= 0.1) || chanceOf(a, first.id) >= 0.5 || a.candidate.forecast.win === 0) return null;
    return { code: "YAKU", id: first.id, isOnly: true, points: 0, own: 0, other: 0, haneman: null };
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
    const rates = rateTo.map(({ player, rateOf, safe }) => ({
      player, safe, risky: rateOf(kindOf(risky)).rate, safer: safer ? rateOf(kindOf(safer)).rate : 0,
    }));
    const [worst] = [...rates].sort((x, y) => (y.risky - y.safer) - (x.risky - x.safer));
    if (!worst || worst.risky <= worst.safer) return null;
    const isRiichi = threats.includes(worst.player);
    const difference = a.candidate.forecast.dealInNow - b.candidate.forecast.dealInNow;
    const known = safer ? basisFor(worst.player, kindOf(safer)) : { basis: "other" as const, evidence: [] };
    const riskyKind = kindOf(risky);
    return {
      code: "SAFETY", risky, safer, player: worst.player, isRiichi, melds: view.players[worst.player].melds.filter(({ type }) => type !== "ankan").length,
      basis: known.basis, block: safer ? blockOf(worst.player, kindOf(safer), known.basis) : null,
      isForAll: safer !== null && threats.every((player) => genbutsuOf(sight, player).has(kindOf(safer))),
      evidence: [...known.evidence, ...threatRefs(worst.player)], riskyLabel: dangerOf(sight, worst.player, riskyKind).label,
      // 安全なほうが通っている相手をそろえて言う。リーチ者は全員に通っているときだけ数える
      players: safer ? rates.filter(({ player, safe }) => (!isRiichi || threats.includes(player)) && safe.has(kindOf(safer))).map(({ player }) => player) : [], isSmall: difference < NOTABLE_DEAL_IN,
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

  function blockOf(player: PlayerIndex, kind: TileKind, basis: SafetyBasis): Extract<Point, { code: "SAFETY" }>["block"] {
    if (basis !== "suji" && basis !== "kabe") return null;
    const ryanmen = dangerOf(sight, player, kind).shapes.filter(({ shape }) => shape === "ryanmen");
    const passed = genbutsuOf(sight, player);
    const by = basis === "suji" ? ryanmen.flatMap(({ waits }) => waits.filter((wait) => wait !== kind))
      : ryanmen.flatMap(({ holds }) => holds.filter((held) => sight.unseen[held] === 0));
    return {
      by: [...new Set(by)].sort((a, b) => a - b), holds: ryanmen.map(({ holds }) => holds),
      isOwn: basis === "suji" && by.every((each) => { const ref = passed.get(each); return ref?.at === "river" && ref.player === player; }),
    };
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
    return { candidateId: side.candidate.id, againstId: against.candidate.id, grade: gradeOf(side, against),
      isHandFirst: isTurned && kindOfDiscard(side) === kindOfDiscard(handFirst), ...compared,
      evidence: evidenceOf([...compared.losses.filter((point, index) => index === 0 || point.code === "SAFETY"), ...compared.gains.slice(0, 1)]) };
  }

  /** 差が小さく、得るものが逆を向く候補。同じ行動の言い換えにならないよう、牌の違うものだけを並べる */
  function splitOptions(): SplitOption[] | null {
    if (top.candidate.plan === "win") return null;
    const danger = dangerOptions();
    if (top.candidate.plan === "fold") return danger;
    const places = placeOptions();
    if (places) return places;
    if (danger) return danger;
    for (const other of sides.slice(1)) {
      if (gapOf(other, top) > SPLIT.gap || other.candidate.plan === "fold" || Math.abs(top.candidate.forecast.top - other.candidate.forecast.top) > SPLIT.top) continue;
      if (actionOf(other.candidate) !== actionOf(top.candidate) && view.respondingTo === null) continue;
      const win = winOf(top) - winOf(other);
      const points = pointsOf(top) - pointsOf(other);
      const [low, high] = [pointsOf(top), pointsOf(other)].sort((a, b) => a - b);
      const isOpposite = Math.min(winOf(top), winOf(other)) >= SPLIT.minWin && win * points < 0 && Math.abs(win) >= SPLIT.win && Math.abs(points) >= SPLIT.points && high! >= low! * SPLIT.pointRatio;
      if (isOpposite) return pairOf(other, win > 0 ? ["fast", "big"] : ["big", "fast"]);
      const dealIn = top.candidate.forecast.dealInNow - other.candidate.forecast.dealInNow;
      if (threats.length > 0 && Math.abs(dealIn) >= DANGER_GAP && win * dealIn > 0 && Math.abs(win) >= SPLIT.win) return pairOf(other, dealIn > 0 ? ["push", "safe"] : ["safe", "push"]);
    }
    return null;
  }

  /** 同じ1位に、放銃率のはっきり違う牌が並ぶとき。危ないほうに得るものがなければ、順位の段階で外れている */
  function dangerOptions(): SplitOption[] | null {
    for (const other of sides.slice(1)) {
      if (ranks.get(other.candidate.id) !== 1) continue;
      const dealIn = top.candidate.forecast.dealInNow - other.candidate.forecast.dealInNow;
      if (Math.abs(dealIn) < DANGER_GAP) continue;
      const options = pairOf(other, dealIn > 0 ? ["push", "safe"] : ["safe", "push"]);
      if (options) return options;
    }
    return null;
  }

  /** 平均の成績では1位が上でも、トップになる確率だけなら別の候補がはっきり上になる局面 */
  function placeOptions(): SplitOption[] | null {
    if (placeOf(view.scores, me) === 1) return null;
    const [chaser] = [...sides].sort((a, b) => b.candidate.forecast.top - a.candidate.forecast.top);
    if (!chaser || chaser === top || chaser.candidate.forecast.top - top.candidate.forecast.top < SPLIT.topOnly) return null;
    return pairOf(chaser, ["steady", "first"]);
  }

  function pairOf(other: Side, [mine, theirs]: [Trait, Trait]): SplitOption[] | null {
    const compared = compare(top, other);
    // 守るか押すかの選択では、危険と手の得を必ず一つずつ並べる。
    const [mineIs, theirsIs] = [mine, theirs].map((trait) => (trait === "push" ? "risk" : trait === "safe" ? "hand" : null));
    const pick = (points: Point[], kind: "risk" | "hand" | null) => points.filter(({ code }) => kind === null || (code === "SAFETY") === (kind === "risk"));
    const [losses, gains] = [pick(compared.losses, mineIs!), pick(compared.gains, theirsIs!)];
    // 損得のどちらかを言葉にできなければ、分かれるとは言わない。
    if (losses.length === 0 || gains.length === 0) return null;
    return ([[top, mine, gains, losses], [other, theirs, losses, gains]] as const).slice(0, MAX_OPTIONS).map(([{ candidate }, trait, gain, cost]) => ({
      candidateId: candidate.id, trait, gain: gain[0]!, cost: cost[0]!, points: trait === "push" ? candidate.forecast.points : null, evidence: evidenceOf([gain[0]!, cost[0]!]),
    }));
  }

  function nextOf({ candidate, draft }: Side): NextStep | null {
    const { concealed } = draft.input.node.hand;
    if (candidate.plan === "win") return winNow(top);
    if (candidate.plan === "fold") {
      const own = discardOf(candidate);
      const isSafe = (kind: TileKind) => threats.every((player) => genbutsuOf(sight, player).has(kind));
      // 立直には通っていても、鳴いている人に危ない牌は「次も安全」と言えない。
      const isCalm = (kind: TileKind) => sides.some(({ candidate: { forecast }, candidate: other }) => {
        const tile = discardOf(other)?.tile;
        return tile !== undefined && kindOf(tile) === kind && forecast.dealInNow <= candidate.forecast.dealInNow + CALM_DEAL_IN;
      });
      const [safe] = concealed.filter((tile) => isSafe(kindOf(tile)) && isCalm(kindOf(tile))).sort((x, y) => Number(own !== null && kindOf(y) === kindOf(own.tile)) - Number(own !== null && kindOf(x) === kindOf(own.tile)));
      return safe ? { code: "SAFE_NEXT", tile: safe, isSame: own !== null && kindOf(own.tile) === kindOf(safe), everyone: threats.length > 1 } : null;
    }
    const kinds = candidate.ukeire.tiles.filter(({ count }) => count > 0).map(({ kind }) => kind);
    if (candidate.shanten === 0) {
      return kinds.length === 0 ? null : { code: "WAIT", kinds, count: candidate.ukeire.total, isFuriten: candidate.isFuriten, endsFirst: goal.kind === "final" && goal.target === 1 && goal.reach === "any" };
    }
    // 進むたびに一回、アガるのにもう一回ツモが要る。それだけ残っていなければ、次の牌の話をしても間に合わない。
    const canReach = drawsLeft(view, actionOf(candidate) === "pass") > candidate.shanten;
    const pass = sides.find((side) => actionOf(side.candidate) === "pass");
    if (pass && actionOf(candidate) === "call" && candidate.value.noYaku === "none" && pointsOf(top) >= pointsOf(pass) * KEPT_POINTS) {
      return { code: "CALL_KEEPS", yaku: candidate.value.yaku.find((id) => !COMMON_YAKU.includes(id)) ?? null };
    }
    if (!canReach) return null;
    if (candidate.shanten !== 1) {
      const isTellable = candidate.shanten <= FAR_SHANTEN && candidate.plan !== "detour" && candidate.ukeire.total > 0;
      return isTellable ? { code: "STEP_UP", shanten: candidate.shanten - 1, count: candidate.ukeire.total } : null;
    }
    const counts = countKinds(concealed);
    const pon = kinds.find((kind) => isYakuhai(kind) && counts[kind] === 2);
    if (pon !== undefined) return { code: "PON", tile: faceOf(pon) };
    const groups = new Set(kinds.map((kind) => (isHonor(kind) ? kind : Math.floor(kind / 9)))).size;
    return kinds.length > 0 && kinds.length <= MAX_LISTED_KINDS && groups <= MAX_LISTED_GROUPS ? { code: "ADVANCE", kinds, count: candidate.ukeire.total } : null;
  }

  function winNow({ candidate, draft }: Side): NextStep | null {
    const { win } = draft.input;
    if (!win) return null;
    const { scores, endsGame } = settleWin(view, me, win.from, win.value.points);
    return { code: "WIN_NOW", points: pointsOf({ ...top, candidate }), from: placeOf(view.scores, me), to: placeOf(scores, me), endsGame };
  }

  /** 危ない牌を切る理由。点数で足りなければ、降りられない事情や、当たりにくさ、アガりやすさを順に探す */
  function pushReason({ candidate, draft }: Side): PushReason | null {
    const { shanten, value, forecast, ukeire } = candidate;
    const tile = discardOf(candidate)?.tile;
    const canRon = shanten === 0 && !candidate.isFuriten && value.noYaku === "none";
    if (canRon && value.min >= PUSH.points) return { code: "RON", min: value.min, max: value.max };
    // 遠い手が高いのは、めったにアガれないからこそで、危ない牌を切る理由にはならない。
    if (shanten <= 1 && (forecast.points ?? 0) >= PUSH.averagePoints) return { code: "AVERAGE", points: forecast.points! };
    if (goal.kind === "final" && goal.target < goal.currentPlace && goal.reach !== "far") return { code: "LAST_CHANCE", place: goal.currentPlace };
    if (tile) {
      const player = [...threats].sort((x, y) => rateOn(y, tile) - rateOn(x, tile))[0]!;
      const { label } = dangerOf(sight, player, kindOf(tile));
      if (label === "suji" || label === "kabe") return { code: "NO_RYANMEN", player, basis: label, block: blockOf(player, kindOf(tile), label) };
    }
    const legal = view.legalActions.flatMap((action) => (action.type === "discard" ? [action.tile] : draft.input.node.hand.concealed));
    if (!legal.some((each) => threats.every((player) => genbutsuOf(sight, player).has(kindOf(each))))) return { code: "NO_SAFE_TILE" };
    if (shanten === 0 && ukeire.total >= PUSH.waits && !candidate.isFuriten) return { code: "WIDE_WAIT", count: ukeire.total };
    const draws = drawsLeft(view, false);
    if (shanten === 0 && draws <= PUSH.draws) return { code: "FEW_DRAWS", draws };
    if (forecast.win >= PUSH.win) return { code: "LIKELY_WIN", chance: forecast.win };
    if (forecast.dealInNow < PUSH.lowRisk) return { code: "LOW_RISK", chance: forecast.dealInNow };
    return null;
  }

  const rateOn = (player: PlayerIndex, tile: TileFace) => rateTo.find((each) => each.player === player)!.rateOf(kindOf(tile)).rate;

  /** 評価が近いかトップ率で上回り、跳満に届く手。安くても広い手を勧めるなら、これと比べて初めて納得できる */
  function bigRival(): Side | undefined {
    if (view.respondingTo) return undefined;
    return sides.slice(1).find((side) => kindOfDiscard(side) !== kindOfDiscard(top) && side.candidate.shanten === top.candidate.shanten &&
      // 平均では劣っても、トップになる確率で上回るなら、選ぶ人がいる。
      (gapOf(side, top) < BAD_GAP || side.candidate.forecast.top > top.candidate.forecast.top) &&
      winOf(side) >= SPLIT.minWin && isHaneman(side) && !isHaneman(top) &&
      pointsOf(side) >= pointsOf(top) * BIG_HAND.pointRatio && lossesOf(side, top).length > 0);
  }

  /** 迷いやすい相手。ダマを勧めるならリーチと、鳴きを決める番なら鳴くか見送るかの反対側と比べる */
  function rivalOf(): Side | null {
    const { candidate } = top;
    const discard = discardOf(candidate);
    if (view.respondingTo === null && candidate.shanten === 0 && discard && !discard.riichi) {
      const riichi = sides.find((side) => { const own = discardOf(side.candidate); return own?.riichi && own.tile === discard.tile; });
      if (riichi && lossesOf(riichi, top).length > 0) return riichi;
    }
    // 守りのために推奨が変わったなら、「なぜ手に要らないあの牌ではないのか」が最初の疑問になる。
    if (isTurned && lossesOf(handFirst, top).some((point) => point.code === "SAFETY" && !point.isSmall)) return handFirst;
    const big = bigRival();
    if (big) return big;
    // 言葉にできる差がない相手と比べても、選んだ理由にならない。
    // 鳴いた後に安全な牌も切れるなら、危ない牌を「切ることになる」とは言えない。鳴き方ごとに最善の一枚とだけ比べる。
    const isBestOfCall = (side: Side) => view.respondingTo === null || sides.find((each) => callOf(each.candidate) === callOf(side.candidate)) === side;
    const others = sides.slice(1).filter((side) => isBestOfCall(side) && lossesOf(side, top).length > 0);
    if (candidate.plan === "fold" && !view.respondingTo) {
      const risky = others.find((side) => lossesOf(side, top).some((point) => point.code === "SAFETY" && !point.isSmall));
      if (risky) return risky;
    }
    if (view.respondingTo) return others.find((side) => (actionOf(side.candidate) === "pass") !== (actionOf(candidate) === "pass")) ?? others[0] ?? null;
    return others.find((side) => { const own = discardOf(side.candidate); return !own || !discard || own.tile === discard.tile || kindOf(own.tile) !== kindOf(discard.tile); }) ?? others[0] ?? null;
  }

  function clearGuide(): Guide {
    const next = nextOf(top);
    // アガるだけの局面で「切ればアガりを逃す」と比べても、当たり前のことしか言えない。
    if (top.candidate.plan === "win") return { kind: "clear", candidateId: top.candidate.id, against: null, push: null, next, evidence: [] };
    const { dealInNow } = top.candidate.forecast;
    const isPush = threats.length > 0 && dealInNow >= PUSH_DEAL_IN && top.candidate.plan !== "fold";
    const safe = isPush ? sides.find((side) => side.candidate.forecast.dealInNow < dealInNow / 3 && actionOf(side.candidate) === actionOf(top.candidate)) : undefined;
    const rival = safe ?? rivalOf();
    if (!rival) return { kind: "clear", candidateId: top.candidate.id, against: null, push: null, next, evidence: [] };
    const against = opinionOf(rival, top);
    const danger = isPush ? safetyLoss(top, safe ?? { ...top, candidate: { ...top.candidate, steps: [{ type: "pass" }] } }) : null;
    return {
      kind: "clear", candidateId: top.candidate.id, against, push: danger ? { why: pushReason(top) } : null, next,
      evidence: [...against.evidence, ...(danger ? evidenceOf([danger]) : [])],
    };
  }

  /** 候補のすべてに言えること。なぜ同じなのかの答えになる順に探す */
  function sameTrait(tied: Side[]): SameTrait | null {
    if (tied.some((side) => callOf(side.candidate) !== callOf(top.candidate))) return null;
    const tiles = tied.map(({ candidate }) => discardOf(candidate)?.tile);
    const kinds = tiles.flatMap((tile) => (tile === undefined ? [] : [kindOf(tile)]));
    if (kinds.length < tied.length) return null;
    const isAlone = tied.every(({ draft }, index) => isIsolated(draft.input.node.hand.concealed, tiles[index]!));
    if (isAlone && kinds.every((kind) => isHonor(kind) && !isYakuhai(kind))) return { code: "IDLE_HONORS" };
    if (threats.length > 0) {
      const refs = threats.flatMap((player) => kinds.map((kind) => ({ player, ref: genbutsuOf(sight, player).get(kind) })));
      if (refs.every(({ ref }) => ref)) return { code: "SAFE", players: threats, isRiver: refs.every(({ player, ref }) => ref!.at === "river" && ref!.player === player) };
    }
    if (isAlone) return { code: "ISOLATED" };
    const [{ candidate: first }] = tied as [Side, ...Side[]];
    const isEqual = tied.every(({ candidate: { shanten, ukeire } }) => shanten === first.shanten && ukeire.total === first.ukeire.total);
    return isEqual && first.ukeire.total > 0 ? { code: first.shanten === 0 ? "WAITS" : "WIDTH", count: first.ukeire.total, shanten: first.shanten } : null;
  }

  function mainGuide(): Guide {
    if (sides.length === 1) return { kind: "clear", candidateId: top.candidate.id, against: null, push: null, next: nextOf(top), evidence: [] };
    const options = splitOptions();
    if (options) return { kind: "split", options };
    const tied = sides.filter((side) => side === top || isAlike(side, top));
    if (tied.length < 2 || top.candidate.plan === "win") return clearGuide();
    // 鳴くかどうかが同じ評価なら、切る牌の違いより先に、鳴きと見送りを比べる。
    const compared = compare(tied.find((side) => callOf(side.candidate) !== callOf(top.candidate)) ?? tied[1]!, top);
    const byRisk = [...tied].sort((a, b) => a.candidate.forecast.dealInNow - b.candidate.forecast.dealInNow);
    const [safest, riskiest] = [byRisk[0]!, byRisk.at(-1)!];
    // 並べた牌の中に危険の違うものがあれば、「同じ」とだけは言わない。
    const hidden = compared.losses.length === 0 && riskiest.candidate.forecast.dealInNow - safest.candidate.forecast.dealInNow >= NOTABLE_DEAL_IN ? safetyLoss(riskiest, safest) : null;
    return {
      kind: "same", candidateIds: tied.map(({ candidate }) => candidate.id), common: sameTrait(tied), ...compared, ...(hidden ? { losses: [hidden], gains: [] } : {}),
      against: isTurned && !tied.includes(handFirst) ? opinionOf(handFirst, top) : null,
    };
  }

  const guide = mainGuide();
  const bases = guide.kind === "split" ? guide.options.map(({ candidateId }) => sideOf.get(candidateId)!) : [top];
  const distance = (a: Side, b: Side) => Math.abs(winOf(a) - winOf(b)) * 5 + Math.abs(pointsOf(a) - pointsOf(b)) / 5000 + Math.abs(a.candidate.forecast.dealInNow - b.candidate.forecast.dealInNow) * 10;
  /** 鳴く牌が同じならその中の最善と、違う行動なら推奨と比べる */
  const baseFor = (side: Side): Side => {
    if (view.respondingTo && callOf(side.candidate) !== callOf(top.candidate)) return top;
    return [...bases].sort((a, b) => distance(side, a) - distance(side, b))[0]!;
  };
  const opinions = Object.fromEntries(sides.map((side) => [side.candidate.id, bases.includes(side)
    ? { candidateId: side.candidate.id, againstId: null, grade: "best" as const, isHandFirst: false, losses: [], gains: [], longShot: null, evidence: [] }
    : opinionOf(side, baseFor(side))]));
  return { guide, opinions };
}

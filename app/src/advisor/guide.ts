import type { PlayerIndex, TileFace, TileKind, YakuId } from "@contract";
import { BAD_GAP, CLOSE_GAP, SAFER_GAP, SAME_HAND_GAP, SPLIT, TIE_GAP } from "./constants";
import type { Draft } from "./candidates";
import { exposureTo } from "./dealIn";
import { dangerOf } from "./danger";
import { type Evaluation, currentTurn } from "./evaluate";
import type { HandNode } from "./handGraph";
import type { Judgement } from "./ranking";
import { discardOf } from "./reasons";
import { afterRiichi, isFinalRound, placeOf } from "./scoring";
import { brokenShape, isIsolated, waitShapeOf } from "./shapes";
import { type Sight, discardedCount, genbutsuOf, heldTiles, locationsOf } from "./sight";
import { PLAYERS, countDora, countKinds, doraKindOf, faceOf, isDragon, isHonor, kindOf, shifted } from "./tiles";
import type { Candidate, Grade, Guide, NextStep, Opinion, Point, SafetyBasis, SplitOption, TileRef, Trait } from "./types";

type Side = { draft: Draft; candidate: Candidate; evaluation: Evaluation };
type Comparison = Pick<Opinion, "losses" | "gains">;
type Input = { sight: Sight; drafts: Draft[]; candidates: Candidate[]; judgement: Judgement };

/** 順位の単位1つが、点数にしておよそ何点か。速さと打点のどちらが効いたかを比べるときだけ使う */
const POINTS_PER_UNIT = 125;
/** 速さと打点の差は、これ以上でなければ言葉にしない */
const NOTABLE_WIN = 0.02;
const NOTABLE_POINTS = 500;
const NOTABLE_POINT_RATIO = 1.1;
const NOTABLE_DEAL_IN = 0.005;
/** 役を失う話をするのは、付く見込みが高く、点数もはっきり下がるときだけ */
const YAKU_LOSS = { chance: 0.5, drop: 0.3, pointRatio: 1.3 };
/** これより危ない牌を切る推奨は、なぜ押すのかを先に言う */
const PUSH_DEAL_IN = 0.03;
const MAX_LISTED_KINDS = 5;
const MAX_OPTIONS = 3;
/** 手を見ればわかる役と、必ず付く役。失う役としては数えない */
const COMMON_YAKU: readonly YakuId[] = ["riichi", "doubleRiichi", "ippatsu", "menzenTsumo", "haitei", "houtei", "rinshan", "chankan"];

const actionOf = ({ steps: [first] }: Candidate) => (first.type === "pon" || first.type === "chi" ? "call" : first.type);
const callOf = ({ steps: [first] }: Candidate) => (first.type === "pon" || first.type === "chi" ? `${first.type}:${first.use.join()}` : first.type);

export function guideOf({ sight, drafts, candidates, judgement }: Input): { guide: Guide; opinions: Record<Candidate["id"], Opinion> } {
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
  const held = heldTiles(view);
  const seatWind = 27 + ((me - view.dealer + 4) % 4);
  const isYakuhai = (kind: TileKind) => isDragon(kind) || kind === seatWind || kind === 27 + view.roundWind;
  const opponents = PLAYERS.filter((player) => player !== me);
  const rateTo = opponents.map((player) => ({ player, rateOf: exposureTo(sight, player, currentTurn(view)), safe: genbutsuOf(sight, player) }));

  const winOf = ({ candidate: { forecast } }: Side) => forecast.win / (1 - forecast.dealInNow);
  const pointsOf = ({ candidate: { forecast } }: Side) => forecast.points ?? 0;
  const handOf = ({ evaluation: { attack, dealInNow } }: Side) => attack / (1 - dealInNow);

  /** aがbより劣る点と優る点。大きいものから並べる */
  function compare(a: Side, b: Side): Comparison {
    const cons = lossesOf(a, b);
    const pros = lossesOf(b, a);
    return { losses: cons, gains: pros };
  }

  /** aがbに比べて失うもの */
  function lossesOf(a: Side, b: Side): Point[] {
    const found: { size: number; point: Point }[] = [];
    const add = (size: number, point: Point | null) => { if (point) found.push({ size, point }); };
    const [winA, winB] = [winOf(a), winOf(b)];
    const [pointsA, pointsB] = [pointsOf(a), pointsOf(b)];
    // 着順が変わらない局面では、打点や速さが下がっても手の価値は変わらない。それを損とは言わない。
    const isHandEqual = Math.abs(handOf(a) - handOf(b)) < SAME_HAND_GAP;
    const isFar = b.candidate.shanten >= 0 && winB < NOTABLE_WIN && winA < NOTABLE_WIN;

    const speed = ((winB - winA) * (pointsA + pointsB)) / 2 / POINTS_PER_UNIT;
    const isSlower = winB - winA >= NOTABLE_WIN;
    if (!isHandEqual && isSlower) add(speed, speedLoss(a, b));
    else if (a.candidate.shanten > b.candidate.shanten && !isFar) add(Math.max(speed, 0), shantenLoss(a, b));

    const cheaper = ((pointsB - pointsA) * (winA + winB)) / 2 / POINTS_PER_UNIT;
    if (!isHandEqual && pointsA > 0 && pointsB - pointsA >= NOTABLE_POINTS && pointsB >= pointsA * NOTABLE_POINT_RATIO) add(cheaper, pointsLoss(a, b));

    const risk = b.evaluation.risk - a.evaluation.risk;
    const riskier = a.candidate.forecast.dealInNow - b.candidate.forecast.dealInNow;
    const isOnlyDifference = isHandEqual && Math.abs(a.evaluation.keep - b.evaluation.keep) < SAME_HAND_GAP;
    if (riskier >= NOTABLE_DEAL_IN || (isOnlyDifference && riskier >= SAFER_GAP)) add(Math.max(risk, 0), safetyLoss(a, b));

    if (a.evaluation.keep < b.evaluation.keep) add(b.evaluation.keep - a.evaluation.keep, keepLoss(a));
    if (a.candidate.plan === "fold" && b.candidate.plan === "fold") {
      const [mine, other] = [a, b].map(({ candidate: { safeTurns } }) => safeTurns?.lowRisk ?? 0);
      if (mine! < other!) add(handOf(b) - handOf(a), { code: "SAFE_TURNS", tile: discardOf(b.candidate)?.tile ?? null });
    }
    const [mineRiichi, otherRiichi] = [a, b].map(({ candidate }) => discardOf(candidate)?.riichi ?? false);
    if (mineRiichi && !otherRiichi && b.candidate.shanten === 0) add(0, riichiLoss());
    return found.sort((x, y) => y.size - x.size).map(({ point }) => point);
  }

  function riichiLoss(): Point {
    const [now, after] = [placeOf(view.scores, me), placeOf(afterRiichi(view).scores, me)];
    if (isFinalRound(view) && after > now) return { code: "STICK_PLACE", place: after };
    return { code: "LOCKED" };
  }

  function shantenLoss(a: Side, b: Side): Point {
    const discard = discardOf(a.candidate);
    const broken = discard && !isIsolated(a.draft.input.node.hand.concealed, discard.tile) && actionOf(a.candidate) === actionOf(b.candidate)
      ? brokenShape([...a.draft.input.node.hand.concealed, discard.tile], discard.tile) : null;
    return { code: "SHANTEN", from: b.candidate.shanten, to: a.candidate.shanten, broken };
  }

  function speedLoss(a: Side, b: Side): Point {
    const [mine, other] = [a.candidate, b.candidate];
    if (mine.value.noYaku === "all" && mine.shanten <= 1 && other.value.noYaku !== "all") return { code: "NO_YAKU", isOpen: !a.draft.input.node.isMenzen };
    if (mine.isFuriten && !other.isFuriten) return { code: "FURITEN", kinds: mine.ukeire.tiles.map(({ kind }) => kind) };
    if (mine.shanten > other.shanten) return shantenLoss(a, b);
    const only = onlyYakuLost(a, b);
    if (only) return only;
    const pair = yakuhaiPair(a);
    if (pair) return pair;
    if (mine.shanten < other.shanten) return { code: "WIN" };
    const counts = new Map(mine.ukeire.tiles.map(({ kind, count }) => [kind, count]));
    const lost = other.ukeire.tiles.filter(({ kind }) => !counts.has(kind)).map(({ kind }) => kind);
    const count = other.ukeire.total - mine.ukeire.total;
    if (count > 0) return mine.shanten === 0 ? { code: "WAITS", count, kinds: lost } : { code: "WIDTH", count, kinds: lost, shanten: mine.shanten };
    const [waits, otherWaits] = [a, b].map(({ draft }) => waitsAtTenpai(draft.input.node));
    if (waits !== null && otherWaits !== null && otherWaits! - waits! >= 0.5) return { code: "LATER_WAITS" };
    return { code: "WIN" };
  }

  function pointsLoss(a: Side, b: Side): Point {
    const [mine, other] = [discardOf(a.candidate), discardOf(b.candidate)];
    const valueOf = (tile: TileFace | undefined) => (tile ? countDora([tile], view.doraIndicators) : 0);
    if (mine && valueOf(mine.tile) > valueOf(other?.tile)) return { code: "DORA", tile: mine.tile };
    const points = Math.round((pointsOf(b) - pointsOf(a)) / 100) * 100;
    if (other?.riichi && !mine?.riichi) return { code: "POINTS", points, by: "dama" };
    const yaku = b.candidate.forecast.yaku.find(({ id, chance }) => !COMMON_YAKU.includes(id) && chance >= YAKU_LOSS.chance &&
      chance - chanceOf(a, id) >= YAKU_LOSS.drop && pointsOf(b) >= pointsOf(a) * YAKU_LOSS.pointRatio);
    if (yaku) return { code: "YAKU", id: yaku.id, isOnly: false };
    if (actionOf(a.candidate) === "call" && b.draft.input.node.isMenzen) return { code: "POINTS", points, by: "call" };
    return { code: "POINTS", points, by: "shape" };
  }

  const chanceOf = ({ candidate }: Side, id: YakuId) => candidate.forecast.yaku.find((each) => each.id === id)?.chance ?? 0;

  /** 鳴いた手で、ただ一つの役を失う */
  function onlyYakuLost(a: Side, b: Side): Point | null {
    if (b.draft.input.node.isMenzen) return null;
    const own = b.candidate.forecast.yaku.filter(({ id }) => !COMMON_YAKU.includes(id));
    const [first, second] = own;
    if (!first || first.chance < 0.9 || (second && second.chance >= 0.1) || chanceOf(a, first.id) >= 0.5 || a.candidate.forecast.win === 0) return null;
    return { code: "YAKU", id: first.id, isOnly: true };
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
      basis: known.basis, evidence: known.evidence, riskyLabel: dangerOf(sight, worst.player, riskyKind).label,
      // 安全なほうが通っている相手をそろえて言う。リーチ者は全員に通っているときだけ数える
      players: safer ? rates.filter(({ safe }) => safe.has(kindOf(safer))).map(({ player }) => player) : [], isSmall: difference < NOTABLE_DEAL_IN,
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

  function gradeOf(side: Side, against: Side): Grade {
    const gap = gapOf(side, against);
    if (ranks.get(side.candidate.id) === ranks.get(against.candidate.id) && gap <= TIE_GAP) return "same";
    if (gap < CLOSE_GAP || ranks.get(side.candidate.id) === 1) return "near";
    return gap < BAD_GAP ? "weaker" : "bad";
  }

  const evidenceOf = (points: Point[]): TileRef[] => points.flatMap((point) => ("evidence" in point ? point.evidence : []));

  function opinionOf(side: Side, against: Side): Opinion {
    const compared = compare(side, against);
    return { candidateId: side.candidate.id, againstId: against.candidate.id, grade: gradeOf(side, against), ...compared, evidence: evidenceOf([...compared.losses.slice(0, 1), ...compared.gains.slice(0, 1)]) };
  }

  /** 差が小さく、得るものが逆を向く候補。同じ行動の言い換えにならないよう、牌の違うものだけを並べる */
  function splitOptions(): SplitOption[] | null {
    if (top.candidate.plan === "win" || top.candidate.plan === "fold") return null;
    const places = placeOptions();
    if (places) return places;
    for (const other of sides.slice(1)) {
      if (gapOf(other, top) > SPLIT.gap || other.candidate.plan === "fold" || Math.abs(top.candidate.forecast.top - other.candidate.forecast.top) > SPLIT.top) continue;
      if (actionOf(other.candidate) !== actionOf(top.candidate) && view.respondingTo === null) continue;
      const win = winOf(top) - winOf(other);
      const points = pointsOf(top) - pointsOf(other);
      const [low, high] = [pointsOf(top), pointsOf(other)].sort((a, b) => a - b);
      const isOpposite = win * points < 0 && Math.abs(win) >= SPLIT.win && Math.abs(points) >= SPLIT.points && high! >= low! * SPLIT.pointRatio;
      if (isOpposite) return pairOf(other, win > 0 ? ["fast", "big"] : ["big", "fast"]);
      const dealIn = top.candidate.forecast.dealInNow - other.candidate.forecast.dealInNow;
      if (threats.length > 0 && Math.abs(dealIn) >= SPLIT.dealIn && win * dealIn > 0 && Math.abs(win) >= SPLIT.win) return pairOf(other, dealIn > 0 ? ["push", "safe"] : ["safe", "push"]);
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
    const { losses, gains } = compare(top, other);
    // 損得のどちらかを言葉にできなければ、分かれるとは言わない。
    if (losses.length === 0 || gains.length === 0) return null;
    return ([[top, mine, gains, losses], [other, theirs, losses, gains]] as const).slice(0, MAX_OPTIONS).map(([{ candidate }, trait, gain, cost]) => ({
      candidateId: candidate.id, trait, gain: gain[0]!, cost: cost[0]!, evidence: evidenceOf([gain[0]!, cost[0]!]),
    }));
  }

  function nextOf({ candidate, draft }: Side): NextStep | null {
    const { concealed } = draft.input.node.hand;
    if (candidate.plan === "win") return null;
    if (candidate.plan === "fold") {
      const own = discardOf(candidate);
      const isSafe = (kind: TileKind) => threats.every((player) => genbutsuOf(sight, player).has(kind));
      const [safe] = concealed.filter((tile) => isSafe(kindOf(tile))).sort((x, y) => Number(own !== null && kindOf(y) === kindOf(own.tile)) - Number(own !== null && kindOf(x) === kindOf(own.tile)));
      return safe ? { code: "SAFE_NEXT", tile: safe, isSame: own !== null && kindOf(own.tile) === kindOf(safe), everyone: threats.length > 1 } : null;
    }
    const kinds = candidate.ukeire.tiles.filter(({ count }) => count > 0).map(({ kind }) => kind);
    if (candidate.shanten === 0) {
      return kinds.length === 0 ? null : { code: "WAIT", kinds, count: candidate.ukeire.total, isFuriten: candidate.isFuriten, shape: waitShapeOf(draft.input.node.hand, kinds) };
    }
    if (candidate.shanten !== 1) return null;
    const counts = countKinds(concealed);
    const pon = kinds.find((kind) => isYakuhai(kind) && counts[kind] === 2);
    if (pon !== undefined) return { code: "PON", tile: faceOf(pon) };
    return kinds.length > 0 && kinds.length <= MAX_LISTED_KINDS ? { code: "ADVANCE", kinds } : null;
  }

  /** 迷いやすい相手。ダマを勧めるならリーチと、鳴きを決める番なら鳴くか見送るかの反対側と比べる */
  function rivalOf(): Side | null {
    const { candidate } = top;
    const discard = discardOf(candidate);
    const others = sides.slice(1);
    if (view.respondingTo) return others.find((side) => (actionOf(side.candidate) === "pass") !== (actionOf(candidate) === "pass")) ?? others[0] ?? null;
    if (candidate.shanten === 0 && discard && !discard.riichi) {
      const riichi = others.find((side) => { const own = discardOf(side.candidate); return own?.riichi && own.tile === discard.tile; });
      if (riichi) return riichi;
    }
    return others.find((side) => { const own = discardOf(side.candidate); return !own || !discard || own.tile === discard.tile || kindOf(own.tile) !== kindOf(discard.tile); }) ?? others[0] ?? null;
  }

  function clearGuide(): Guide {
    const next = nextOf(top);
    const { dealInNow } = top.candidate.forecast;
    const isPush = threats.length > 0 && dealInNow >= PUSH_DEAL_IN && top.candidate.plan !== "fold";
    const safe = isPush ? sides.find((side) => side.candidate.forecast.dealInNow < dealInNow / 3 && actionOf(side.candidate) === actionOf(top.candidate)) : undefined;
    const rival = safe ?? rivalOf();
    if (!rival) return { kind: "clear", candidateId: top.candidate.id, against: null, push: null, next, evidence: [] };
    const against = opinionOf(rival, top);
    const push = isPush ? safetyLoss(top, safe ?? { ...top, candidate: { ...top.candidate, steps: [{ type: "pass" }] } }) : null;
    return { kind: "clear", candidateId: top.candidate.id, against, push, next, evidence: [...against.evidence, ...(push ? evidenceOf([push]) : [])] };
  }

  function mainGuide(): Guide {
    if (sides.length === 1) return { kind: "clear", candidateId: top.candidate.id, against: null, push: null, next: nextOf(top), evidence: [] };
    const options = splitOptions();
    if (options) return { kind: "split", options };
    const tied = sides.filter((side) => ranks.get(side.candidate.id) === 1 && gapOf(side, top) <= TIE_GAP);
    if (tied.length < 2 || top.candidate.plan === "win") return clearGuide();
    const { losses, gains } = compare(tied[1]!, top);
    const tiles = tied.map(({ candidate }) => discardOf(candidate)?.tile);
    const isIdle = tied.every(({ draft }, index) => {
      const tile = tiles[index];
      return tile !== undefined && isHonor(kindOf(tile)) && !isYakuhai(kindOf(tile)) && isIsolated(draft.input.node.hand.concealed, tile);
    });
    return { kind: "same", candidateIds: tied.map(({ candidate }) => candidate.id), common: isIdle ? "idleHonors" : null, losses, gains };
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
    ? { candidateId: side.candidate.id, againstId: null, grade: "best" as const, losses: [], gains: [], evidence: [] }
    : opinionOf(side, baseFor(side))]));
  return { guide, opinions };
}

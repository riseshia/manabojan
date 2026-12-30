import type { PlayerIndex, TileFace, TileKind, YakuId } from "@contract";
import { DRAW_TENPAI_WALL, NOTABLE_OPEN_DANGER } from "./constants";
import type { Draft } from "./candidates";
import { dangerOf } from "./danger";
import { type Evaluation, canStillRiichi, drawsLeft, isKokushiHand, isYakumanHand } from "./evaluate";
import type { HandGraph } from "./handGraph";
import type { Judgement } from "./ranking";
import { type Scores, type Standing, afterRiichi, isFinalRound, placeOf, pointSteps, settleWin, totalPoints } from "./scoring";
import { brokenShape, isIsolated, waitShapeOf } from "./shapes";
import { type Sight, discardedCount, heldTiles, locationsOf } from "./sight";
import { PLAYERS, countDora, countKinds, isDragon, isHonor, isYaochu, kindOf, tilesOf } from "./tiles";
import type { CallComparison, Candidate, DangerByOpponent, DiscardAction, Rank, Reason, ReasonBody, ReasonCode, TileRef } from "./types";

type Side = Reason["side"];
type Options = { evidence?: TileRef[]; level?: Reason["level"]; isEstimated?: boolean };
type Component = "attack" | "risk" | "keep";

type Input = { sight: Sight; graph: HandGraph; drafts: Draft[]; judgement: Judgement };

/** 큰 것부터 보여줄 차례. 순위 계산에는 쓰지 않는다 */
const WEIGHT: Record<ReasonCode, number> = {
  WIN_NOW: 100, CALL_NO_YAKU: 98, WIN_ENDS_FIRST: 90, FURITEN: 85, SHANTEN_BACK: 80, WORTH_COST: 79, SHANTEN_ADVANCED: 78,
  YAKU_CONFIRMED: 76, YAKU_KEPT: 37, GENBUTSU: 74, WAIT: 72, UKEIRE: 70, UKEIRE_LESS: 68, UKEIRE_LOST: 68, UKEIRE_MORE: 68, WAIT_LESS: 68,
  CALL_COMPARED: 88, SAFETY_BY_PLAYER: 75, MUSUJI: 66, KATASUJI: 65, SUJI: 64, KABE: 64, OPEN_HAND_DANGER: 62, HONOR_DANGER: 60, SAFE_TURNS: 58, SHANTEN_KEPT: 56,
  RIICHI_RAISES_VALUE: 55, DAMA_NO_YAKU: 54, CALL_YAKU_UNSURE: 53, REVERSAL_EASIER: 52, VALUE_LESS: 50, VALUE_MORE: 50,
  DORA_LOST: 48, DEAL_IN_PLACE: 47, WIN_PLACE: 46, RIICHI_LOCKS: 45, DAMA_RON: 44, DAMA_CAN_FOLD: 43, FAR_FROM_WIN: 42,
  SHAPE_BROKEN: 40, CALLED_TILE_LEFT: 36, TILE_USEFUL: 34, SAFE_TILE_LATER: 33,
  WAIT_VALUES: 30, DRAW_TENPAI: 32, VALUE_RANGE: 28, ISOLATED: 26, ALMOST_EQUAL: 0,
};

/** 1위보다 나쁜 후보의 한 줄 이유로 고르는 순서 */
const LOSS_ORDER: Record<Component, readonly ReasonCode[]> = {
  risk: ["SAFETY_BY_PLAYER", "MUSUJI", "KATASUJI", "OPEN_HAND_DANGER", "HONOR_DANGER", "SUJI", "KABE"],
  attack: [
    "CALL_NO_YAKU", "CALL_COMPARED", "SHANTEN_BACK", "SHANTEN_KEPT", "FURITEN", "WAIT_LESS", "UKEIRE_LESS", "VALUE_LESS", "REVERSAL_EASIER",
    "RIICHI_LOCKS",
    "SAFE_TURNS", "DORA_LOST", "SHAPE_BROKEN", "CALL_YAKU_UNSURE",
  ],
  keep: ["DORA_LOST", "TILE_USEFUL", "SAFE_TILE_LATER", "SHAPE_BROKEN"],
};
/** 1위 후보의 한 줄 이유로 고르는 순서 */
const TOP_ORDER: Record<"win" | "threat" | "quiet", readonly ReasonCode[]> = {
  win: ["WIN_NOW"],
  threat: ["CALL_COMPARED", "SAFETY_BY_PLAYER", "GENBUTSU", "KABE", "SUJI", "HONOR_DANGER", "WORTH_COST", "WAIT", "RIICHI_RAISES_VALUE", "DAMA_RON", "SHANTEN_KEPT", "UKEIRE"],
  quiet: [
    "WIN_ENDS_FIRST", "CALL_COMPARED", "WORTH_COST", "YAKU_CONFIRMED", "SHANTEN_ADVANCED", "RIICHI_RAISES_VALUE", "WAIT", "UKEIRE_MORE", "UKEIRE", "YAKU_KEPT",
    "SHANTEN_KEPT", "ISOLATED",
  ],
};
const LOW_COMBINATIONS = 6;
const MIN_VALUE_GAP = 1000;
/** 울고 나서 버틸 수 있는 순이 이보다 많이 남으면 수비가 약해진다고 말하지 않는다 */
const FEW_SAFE_TURNS = 3;

export function discardOf({ steps }: Pick<Candidate, "steps">): DiscardAction | null {
  const last = steps.at(-1);
  return last?.type === "discard" ? last : null;
}

const isCall = ({ steps }: Candidate) => steps[0].type === "pon" || steps[0].type === "chi";
/** 1위가 치르는 대가. 요약에서 숨기지 않는다 */
export const COST_CODES: readonly ReasonCode[] = ["SHANTEN_BACK", "SHAPE_BROKEN"];
const callKey = ({ steps: [first] }: Candidate) => (first.type === "pon" || first.type === "chi" ? `${first.type}:${first.use.join()}` : first.type);
const isRiichi = (candidate: Candidate) => discardOf(candidate)?.riichi ?? false;

export function explainReasons({ sight, graph, drafts, judgement }: Input): { candidates: Candidate[]; rankBy: (ranks: Map<string, number>) => Rank[] } {
  const { view } = sight;
  const { me } = view;
  const { evaluations, ranks } = judgement;
  const draftOf = new Map(drafts.map((draft) => [draft.candidate.id, draft]));
  const evaluationOf = new Map(evaluations.map((evaluation) => [evaluation.id, evaluation]));
  const top = draftOf.get(evaluations[0]!.id)!.candidate;
  const isTurn = view.respondingTo === null;
  /** 울기 결정이면 지금 손, 내 차례면 가장 좋은 타패 뒤의 샹텐 */
  const baseShanten = isTurn
    ? Math.min(...drafts.map(({ candidate }) => candidate.shanten))
    : graph.shantenOf(view.hand);

  const canCall = view.legalActions.some(({ type }) => type === "pon" || type === "chi");
  /** 버리기 전의 손이 받을 수 있는 패: 샹텐을 유지하는 타패들의 유효패를 모두 합친 것 */
  const accepted = new Map(drafts
    .filter(({ candidate }) => isTurn && candidate.shanten === baseShanten)
    .flatMap(({ candidate }) => candidate.ukeire.tiles.map(({ kind, count }) => [kind, count] as const)));

  /** rival은 견줄 1위. null이면 이 후보만의 사실을 낸다 */
  function reasonsOf(draft: Draft, rival: Candidate | null): Reason[] {
    const { candidate } = draft;
    const reasons: Reason[] = [];
    const add = (side: Side, body: ReasonBody, { evidence = [], level = "detail", isEstimated = false }: Options = {}) => {
      reasons.push({ ...body, side, level, weight: WEIGHT[body.code], basis: isEstimated ? "estimated" : "calculated", evidence });
    };
    if (candidate.plan === "win") {
      addWin(candidate, add);
      return reasons;
    }
    addSpeed(candidate, rival, add);
    addValue(candidate, rival, add);
    if (candidate.shanten === 0) addWaits(draft, rival, add);
    if (!isTurn) addCall(draft, rival !== null, add);
    const discard = discardOf(candidate);
    if (discard) {
      addTileUse(draft, discard.tile, add);
      if (rival === null) addLost(draft, discard.tile, reasons.some(({ code }) => code === "SHAPE_BROKEN"), add);
      const isSplit = addSafetyByPlayer(draft, discard.tile, add);
      for (const danger of candidate.danger) if (!isSplit || danger.label !== "genbutsu") addDanger(discard.tile, danger, add);
      addOpenHands(draft, discard.tile, add);
      addSafeTurns(candidate, discard.tile, add);
    }
    addScore(candidate, add);
    if (rival !== null && ranks.get(candidate.id) === 1 && reasons.some(({ code }) => COST_CODES.includes(code))) {
      const worth = worthOf(draft, reasons);
      if (worth) add("pro", worth, { level: "summary" });
    }
    return withoutRepeats(reasons).sort((a, b) => b.weight - a.weight);
  }

  /** 울기를 견준 말이 이미 담고 있는 이유는 따로 말하지 않는다 */
  function withoutRepeats(reasons: Reason[]): Reason[] {
    const compared = reasons.find((reason) => reason.code === "CALL_COMPARED");
    if (compared?.code !== "CALL_COMPARED") return reasons;
    const { lead, shanten: [passed, called], yaku } = compared;
    const repeated: ReasonCode[] = lead === "gain" ? (called < passed ? ["SHANTEN_ADVANCED"] : ["YAKU_CONFIRMED"])
      : yaku === "none" && reasons.some(({ code }) => code === "CALL_NO_YAKU") ? ["CALL_COMPARED"] : [];
    return reasons.filter(({ code }) => !repeated.includes(code));
  }

  type Add = (side: Side, body: ReasonBody, options?: Options) => void;

  function addWin(candidate: Candidate, add: Add): void {
    const [outcome] = candidate.outcomes;
    add("pro", { code: "WIN_NOW", points: outcome!.points }, { level: "summary" });
    if (outcome!.endsGame && outcome!.place === 1) add("pro", { code: "WIN_ENDS_FIRST", points: outcome!.points });
  }

  /** 대가를 치르지 않는 후보 가운데 가장 좋은 것보다 무엇이 나은가 */
  function worthOf({ candidate, input }: Draft, reasons: Reason[]): ReasonBody | null {
    const isBack = reasons.some(({ code }) => code === "SHANTEN_BACK");
    const found = evaluations.map(({ id }) => draftOf.get(id)!).find((draft) => {
      const discard = discardOf(draft.candidate);
      if (!discard || draft.candidate.shanten > baseShanten) return false;
      return isBack || isKokushiHand(draft.input.node.hand) || !brokenShape([...draft.input.node.hand.concealed, discard.tile], discard.tile);
    });
    if (!found) return isBack || candidate.shanten > baseShanten ? null : { code: "WORTH_COST", by: "unavoidable" };
    const other = found.candidate;
    const { value, ukeire } = candidate;
    if (value.max >= other.value.max + MIN_VALUE_GAP && value.basis === other.value.basis) {
      return { code: "WORTH_COST", by: "value", max: value.max, against: other.id, otherMax: other.value.max };
    }
    if (ukeire.total > other.ukeire.total) {
      return { code: "WORTH_COST", by: "width", count: ukeire.total, against: other.id, otherCount: other.ukeire.total };
    }
    const [growth, otherGrowth] = [input, found.input].map(({ widenings }) => widenings.reduce((sum, { count }) => sum + count, 0));
    if (candidate.shanten !== other.shanten || growth! <= otherGrowth!) return null;
    return { code: "WORTH_COST", by: "growth", count: growth!, against: other.id, otherCount: otherGrowth! };
  }

  function addSpeed(candidate: Candidate, rival: Candidate | null, add: Add): void {
    const { shanten, ukeire } = candidate;
    const count = ukeire.total;
    const kinds = ukeire.tiles.map(({ kind }) => kind);
    const rivalDiscard = rival && discardOf(rival);
    if (shanten > baseShanten) add("con", { code: "SHANTEN_BACK", from: baseShanten, to: shanten }, { level: "summary" });
    if (shanten < baseShanten) add("pro", { code: "SHANTEN_ADVANCED", from: baseShanten, to: shanten }, { level: "summary" });
    if (shanten <= 0) return;
    if (baseShanten >= 3 && sight.threats.length > 0) add("con", { code: "FAR_FROM_WIN", shanten: baseShanten });
    if (shanten === baseShanten) add(rival && rival.shanten < baseShanten ? "con" : "pro", { code: "SHANTEN_KEPT", shanten });
    if (shanten > baseShanten) return;

    const isComparable = rival !== null && candidate !== rival && shanten === rival.shanten && isCall(candidate) === isCall(rival);
    const difference = isComparable ? count - rival.ukeire.total : 0;
    if (!isComparable || !rivalDiscard || difference === 0) {
      add("pro", { code: "UKEIRE", shanten, kinds, count }, { level: "summary" });
      return;
    }
    const compared = { count, kinds: kinds.length, bestCount: rival.ukeire.total, bestTile: rivalDiscard.tile };
    if (difference < 0) add("con", { code: "UKEIRE_LESS", ...compared }, { level: "summary" });
    else add("pro", { code: "UKEIRE_MORE", ...compared });
  }

  function addValue(candidate: Candidate, rival: Candidate | null, add: Add): void {
    const { value, shanten } = candidate;
    if (value.noYaku === "all") return;
    const isOutline = value.basis === "outline";
    // 멀리 있는 손의 어림값은 다른 후보와 비교할 만큼 정확하지 않다.
    if (isOutline) return;
    // 남은 쯔모로는 텐파이할 수 없으면 화료했을 때의 점수는 뜻이 없다. 후리텐이면 론 타점을 말하지 않는다.
    if (candidate.isFuriten || shanten > drawsLeft(view, discardOf(candidate) === null)) return;
    if (shanten > 0) {
      add("pro", { code: "VALUE_RANGE", min: value.min, max: value.max, riichi: value.riichi, isOutline }, { isEstimated: isOutline });
    }
    if (!rival || candidate === rival || rival.value.basis === "outline" || rival.value.noYaku === "all" || rival.plan === "win") return;
    if (value.max + MIN_VALUE_GAP <= rival.value.max) add("con", { code: "VALUE_LESS", max: value.max, bestMax: rival.value.max });
    if (value.max >= rival.value.max + MIN_VALUE_GAP) add("pro", { code: "VALUE_MORE", max: value.max, otherMax: rival.value.max });
  }

  function addWaits({ candidate, input }: Draft, rival: Candidate | null, add: Add): void {
    const { waits, ukeire } = candidate;
    const kinds = ukeire.tiles.map(({ kind }) => kind);
    const shape = waitShapeOf(input.node.hand, kinds);
    add("pro", { code: "WAIT", kinds, count: ukeire.total, shape }, { level: "summary" });
    if (rival && candidate !== rival && rival.shanten === 0 && ukeire.total < rival.ukeire.total) {
      add("con", { code: "WAIT_LESS", kinds, count: ukeire.total, bestCount: rival.ukeire.total }, { level: "summary" });
    }
    const values = waits.map(({ tile, ron }) => ({
      tile,
      ron: ron.ok ? totalPoints(ron.points) : null,
      han: ron.ok ? ron.han : 0,
      fu: ron.ok ? ron.fu : 0,
    }));
    const isLocked = view.players[me].riichi.status !== "none";
    const riichi = isRiichi(candidate) || isLocked;
    if (!candidate.isFuriten && values.some(({ ron }) => ron !== null)) add("pro", { code: "WAIT_VALUES", riichi, values });
    if (waits.some(({ tsumo }) => tsumo.ok)) {
      const canRon = view.legalActions.some(({ type }) => type === "ron");
      const isPassing = canRon && discardOf(candidate) === null;
      if (candidate.isFuriten) add("con", { code: "FURITEN", kinds, by: isPassing && isLocked ? "missed" : "river" }, { level: "summary" });
      else if (isPassing) add("con", { code: "FURITEN", kinds, by: "untilDraw" });
    }
    if (isLocked || isCall(candidate)) return;

    const discard = discardOf(candidate);
    if (discard?.riichi) {
      const dama = drafts.find(({ candidate: other }) => {
        const action = discardOf(other);
        return action !== null && !action.riichi && action.tile === discard.tile;
      });
      if (dama && !candidate.isFuriten && candidate.value.max > dama.candidate.value.max) {
        add("pro", { code: "RIICHI_RAISES_VALUE", from: dama.candidate.value.max, to: candidate.value.max });
      }
      add("con", { code: "RIICHI_LOCKS" });
      return;
    }
    if (!input.node.isMenzen) return;
    const noYaku = [...new Set(waits.filter(({ ron }) => !ron.ok).map(({ tile }) => kindOf(tile)))];
    if (noYaku.length > 0) add("con", { code: "DAMA_NO_YAKU", kinds: noYaku, isAll: noYaku.length === kinds.length });
    else if (candidate.value.yaku.length > 0 && !candidate.isFuriten) add("pro", { code: "DAMA_RON", yaku: candidate.value.yaku });
    if (sight.threats.length > 0) add("pro", { code: "DAMA_CAN_FOLD" });
  }

  function addCall(draft: Draft, isRanked: boolean, add: Add): void {
    const { candidate, reach } = draft;
    if (!canCall) return; // 론을 넘길지만 정하는 자리다
    addComparison(draft, isRanked, add);
    if (!isCall(candidate)) {
      if (view.legalActions.some(({ type }) => type === "pon")) {
        const kind = kindOf(view.respondingTo!.tile);
        add("con", { code: "CALLED_TILE_LEFT", kind, count: sight.unseen[kind]! });
      }
      return;
    }
    const { value } = candidate;
    if (value.noYaku === "all" && reach.tsumo > 0) {
      add("con", { code: "CALL_YAKU_UNSURE", isTsumoOnly: true }, { level: "summary" });
    } else if (value.noYaku === "all") {
      add("con", { code: "CALL_NO_YAKU" }, { level: "summary" });
      if (candidate.shanten <= Math.min(1, drawsLeft(view, false)) && view.wallCount <= DRAW_TENPAI_WALL) add("pro", { code: "DRAW_TENPAI" });
    } else if (value.noYaku === "none" && value.yaku.length > 0) {
      const gained = value.yaku.filter((id) => !isYakuHeld(id));
      const [call] = candidate.steps;
      if (gained.length > 0) add("pro", { code: "YAKU_CONFIRMED", yaku: gained }, { level: "summary" });
      else if (call.type === "pon" || call.type === "chi") {
        add("pro", { code: "YAKU_KEPT", yaku: value.yaku, type: call.type, tile: view.respondingTo!.tile });
      }
    } else add("con", { code: "CALL_YAKU_UNSURE", isTsumoOnly: false }, { level: "summary" });
  }

  /** 울 때와 울지 않을 때를 견준다. 순위를 아는 자리면 1위에는 유리한 쪽을, 나머지에는 불리한 쪽을 앞세운다 */
  function addComparison({ candidate }: Draft, isRanked: boolean, add: Add): void {
    const isCalling = isCall(candidate);
    const pass = drafts.find(({ candidate: { steps } }) => steps[0].type === "pass");
    const call = isCalling ? draftOf.get(candidate.id)! : callToCompare(isRanked);
    if (!pass || !call) return;
    const comparison = compareCall(pass, call);
    const { shanten: [passed, called], yaku, gained, points, safeTurns, losesRiichi } = comparison;
    const hasGain = called < passed || gained.length > 0;
    const hasCost = yaku !== "sure" || called >= passed || points !== null || safeTurns !== null || losesRiichi;
    if (!hasGain && !hasCost) return;
    const isWanted = isRanked ? ranks.get(candidate.id) === 1 : !isCalling || hasGain;
    const wanted = isWanted === isCalling ? "gain" : "cost";
    const lead = (wanted === "gain" ? hasGain : hasCost) ? wanted : wanted === "gain" ? "cost" : "gain";
    add((lead === "gain") === isCalling ? "pro" : "con", { code: "CALL_COMPARED", lead, ...comparison }, { level: "summary" });
  }

  /** 스루와 견줄 울기. 순위를 말하면 안 되는 자리에서는 텐파이에 가장 가까운 것으로 고른다 */
  function callToCompare(isRanked: boolean): Draft | undefined {
    const calls = drafts.filter(({ candidate }) => isCall(candidate));
    if (isRanked) return evaluations.map(({ id }) => draftOf.get(id)!).find(({ candidate }) => isCall(candidate));
    return calls.sort(({ candidate: a }, { candidate: b }) => a.shanten - b.shanten || b.ukeire.total - a.ukeire.total)[0];
  }

  function compareCall(pass: Draft, call: Draft): CallComparison {
    const [before, after] = [pass.candidate, call.candidate];
    const isKnown = [before, after].every(({ value, isFuriten }) => value.basis === "completions" && value.noYaku !== "all" && !isFuriten);
    const isCheaper = before.value.max - after.value.max >= MIN_VALUE_GAP;
    const [passTurns, callTurns] = [before, after].map(({ safeTurns }) => safeTurns?.lowRisk ?? 0);
    const hasMenzen = view.hand.melds.every(({ type }) => type === "ankan");
    const { noYaku, yaku } = after.value;
    return {
      shanten: [before.shanten, after.shanten],
      yaku: noYaku === "all" ? (call.reach.tsumo > 0 ? "tsumoOnly" : "none") : noYaku === "none" && yaku.length > 0 ? "sure" : "some",
      gained: noYaku === "none" ? yaku.filter((id) => !isYakuHeld(id)) : [],
      points: isKnown && isCheaper ? [before.value.max, after.value.max] : null,
      safeTurns: sight.threats.length > 0 && callTurns! < passTurns! && callTurns! <= FEW_SAFE_TURNS ? [passTurns!, callTurns!] : null,
      losesRiichi: hasMenzen && canStillRiichi(view, before.shanten, true),
    };
  }

  /** 울기 전부터 석 장을 갖춘 역패인가 */
  function isYakuHeld(id: YakuId): boolean {
    const seat = 27 + ((me - view.dealer + 4) % 4);
    const kind = { yakuhaiHaku: 31, yakuhaiHatsu: 32, yakuhaiChun: 33, yakuhaiSeat: seat, yakuhaiRound: 27 + view.roundWind }[id as string];
    return kind !== undefined && countKinds(tilesOf(view.hand))[kind]! >= 3;
  }

  /** 이 패를 버려서 받을 수 없게 되는 것 */
  function addLost({ candidate, input }: Draft, tile: TileFace, hasBroken: boolean, add: Add): void {
    if (candidate.shanten !== baseShanten) return;
    const own = new Set(candidate.ukeire.tiles.map(({ kind }) => kind));
    const lost = [...accepted].filter(([kind]) => !own.has(kind)).sort(([a], [b]) => a - b);
    if (lost.length === 0) return;
    const count = lost.reduce((sum, [, left]) => sum + left, 0);
    add("con", { code: "UKEIRE_LOST", kinds: lost.map(([kind]) => kind), count, isWait: candidate.shanten === 0 }, { level: "summary" });
    // 4566처럼 슌쯔에 붙은 또이쯔는 짜임새 점수로는 드러나지 않는다.
    if (hasBroken || isKokushiHand(input.node.hand) || countKinds(heldTiles(view))[kindOf(tile)] !== 2) return;
    add("con", { code: "SHAPE_BROKEN", shape: "pair", tiles: [tile, tile] }, { evidence: [{ at: "hand", tile }] });
  }

  function addTileUse({ candidate, input }: Draft, tile: TileFace, add: Add): void {
    const rest = input.node.hand.concealed;
    const kind = kindOf(tile);
    const handRef: TileRef = { at: "hand", tile };
    const dora = countDora([tile], view.doraIndicators);
    const isYakuman = isYakumanHand(input.node, view);
    // 역만은 도라가 줄어도 점수가 그대로다.
    if (dora > 0 && !isYakuman) {
      const indicators = view.doraIndicators.flatMap((face, index): TileRef[] =>
        countDora([tile], [face]) > countDora([tile], []) ? [{ at: "indicator", index }] : [],
      );
      add("con", { code: "DORA_LOST", tile, han: dora }, { evidence: [handRef, ...indicators] });
    }
    if (isKokushiHand(input.node.hand)) return;
    const broken = brokenShape([...rest, tile], tile);
    if (broken) add("con", broken, { evidence: broken.tiles.map((face): TileRef => ({ at: "hand", tile: face })) });
    if (!isIsolated(rest, tile)) return;
    add("pro", { code: "ISOLATED", tile }, { evidence: [handRef] });
    // 역패의 쓸모는 두 장이 더 남아 있어야 말할 수 있다.
    if (candidate.shanten < 2) {
      if (isHonor(kind) && sight.threats.length === 0) addSafeTile(tile, kind, add);
      return;
    }
    const seat = 27 + ((me - view.dealer + 4) % 4);
    const isYakuhai = isDragon(kind) || kind === seat || kind === 27 + view.roundWind;
    if (isYakuhai && sight.unseen[kind]! >= 2) add("con", { code: "TILE_USEFUL", tile, use: "yakuhai" });
    else if (!isYaochu(kind)) add("con", { code: "TILE_USEFUL", tile, use: "connect" });
    if (isHonor(kind) && sight.threats.length === 0) addSafeTile(tile, kind, add);
  }

  function addSafeTile(tile: TileFace, kind: TileKind, add: Add): void {
    const discarded = discardedCount(sight, kind);
    if (discarded < 2) return;
    const evidence = locationsOf(sight, kind).filter(({ at }) => at === "river");
    add("con", { code: "SAFE_TILE_LATER", tile, discarded }, { evidence });
  }

  function addDanger(tile: TileFace, danger: DangerByOpponent, add: Add): void {
    const { player, label, combinations, shapes, evidence } = danger;
    const kind = kindOf(tile);
    const remaining = shapes.filter((shape) => shape.combinations > 0);
    const ryanmen = shapes.filter(({ shape }) => shape === "ryanmen");
    const opposite = (waits: TileKind[]) => waits.find((wait) => wait !== kind)!;
    const blockedByRiver = ryanmen.filter(({ blockedBy }) => blockedBy === "genbutsu");
    const blocked = ryanmen.filter(({ blockedBy }) => blockedBy !== null).map(({ holds }) => holds);
    const common = { tile, player, remaining, combinations };
    const options: Options = { evidence, level: "summary" };
    switch (label) {
      case "genbutsu":
        return add("pro", { code: "GENBUTSU", tile, player }, options);
      case "suji":
        return add("pro", { code: "SUJI", ...common, by: blockedByRiver.map(({ waits }) => opposite(waits)), blocked }, options);
      case "kabe": {
        const wall = [...new Set(ryanmen.flatMap(({ holds }) => holds).filter((held) => sight.unseen[held] === 0))];
        return add("pro", { code: "KABE", ...common, wall, blocked }, options);
      }
      case "katasuji":
        return add("con", { code: "KATASUJI", ...common, by: opposite(blockedByRiver[0]!.waits), blocked }, options);
      case "musuji": {
        const missing = ryanmen.filter(({ blockedBy }) => blockedBy === null).map(({ waits }) => opposite(waits));
        return add("con", { code: "MUSUJI", ...common, missing }, options);
      }
      case "honor":
        return add(combinations <= LOW_COMBINATIONS ? "pro" : "con", { code: "HONOR_DANGER", ...common }, options);
    }
  }

  /** 조심할 사람마다 안전한 정도가 갈리는지. 말했으면 true */
  function addSafetyByPlayer({ candidate, input }: Draft, tile: TileFace, add: Add): boolean {
    const isNotable = ({ player, rate }: Draft["input"]["exposures"][number]) =>
      rate >= NOTABLE_OPEN_DANGER && meldCount(player) > 0 && !sight.threats.includes(player);
    const open = input.exposures.filter(isNotable).map(({ player }) => dangerOf(sight, player, kindOf(tile)));
    const dangers = [...candidate.danger, ...open];
    if (dangers.length < 2 || candidate.danger.every(({ label }) => label !== "genbutsu")) return false;
    const labels = dangers.map(({ player, label }) => ({ player, label, melds: sight.threats.includes(player) ? 0 : meldCount(player) }));
    const isSafe = dangers.every(({ label, combinations }) => !["musuji", "katasuji"].includes(label) && (label !== "honor" || combinations <= LOW_COMBINATIONS));
    add(isSafe ? "pro" : "con", { code: "SAFETY_BY_PLAYER", tile, labels }, { evidence: dangers.flatMap(({ evidence }) => evidence), level: "summary" });
    return true;
  }

  const meldCount = (player: PlayerIndex) => view.players[player].melds.filter(({ type }) => type !== "ankan").length;

  function addOpenHands({ input }: Draft, tile: TileFace, add: Add): void {
    for (const { player, rate, cause } of input.exposures) {
      const melds = view.players[player].melds.flatMap(({ type }, meldIndex): Extract<TileRef, { at: "meld" }>[] =>
        type === "ankan" ? [] : [{ at: "meld", player, meldIndex }]);
      if (rate < NOTABLE_OPEN_DANGER || melds.length === 0) continue;
      add("con", { code: "OPEN_HAND_DANGER", tile, player, melds: melds.length, cause }, { evidence: melds, level: "summary", isEstimated: true });
    }
  }

  function addSafeTurns({ danger, safeTurns }: Candidate, tile: TileFace, add: Add): void {
    if (!safeTurns) return;
    const isGenbutsu = danger.every(({ label }) => label === "genbutsu");
    const turns = isGenbutsu ? safeTurns.genbutsu : safeTurns.lowRisk;
    const copies = countKinds(heldTiles(view))[kindOf(tile)]!;
    if (turns >= 2 && (isGenbutsu || copies >= 2)) add("pro", { code: "SAFE_TURNS", tile, copies, turns });
  }

  function addScore(candidate: Candidate, add: Add): void {
    const currentPlace = placeOf(view.scores, me);
    const isFinal = isFinalRound(view);
    const wins = candidate.outcomes.filter(({ event }) => event !== "dealIn");
    const cheapest = Math.min(...wins.map(({ points }) => points));
    if (isFinal && wins.length > 0 && wins.every(({ place, endsGame }) => place === 1 && endsGame)) {
      add("pro", { code: "WIN_ENDS_FIRST", points: cheapest }, { level: "summary" });
    } else if (currentPlace !== 1 || isFinal) {
      const places: Extract<ReasonBody, { code: "WIN_PLACE" }>[] = [];
      const isNearEnd = isFinal || view.roundNumber === 3;
      for (const win of isNearEnd ? wins : []) {
        const { scores } = settleWin(isRiichi(candidate) ? afterRiichi(view) : view, me, win.player, pointsOf(candidate, win));
        const best = Math.max(...PLAYERS.filter((player) => player !== me).map((player) => scores[player]));
        const gapToFirst = Math.max(0, best - win.score);
        const same = places.find((place) =>
          place.method === win.event && place.points === win.points && place.gapToFirst === gapToFirst && place.score === win.score);
        if (same && win.player !== null) same.from.push(win.player);
        else {
          places.push({
            code: "WIN_PLACE", method: win.event === "tsumo" ? "tsumo" : "ron", from: win.player === null ? [] : [win.player],
            points: win.points, score: win.score, place: win.place, gapToFirst,
          });
        }
      }
      for (const place of places) add(place.place < currentPlace ? "pro" : "con", place);
    }
    for (const { event, player, points, score, place } of candidate.outcomes) {
      if (event !== "dealIn" || player === null || place <= currentPlace) continue;
      add("con", { code: "DEAL_IN_PLACE", player, points, score, place }, { isEstimated: true });
    }
    if (isRiichi(candidate) && isFinal && currentPlace === 1) {
      const reversal = reversalAfterRiichi(view, view.scores);
      if (reversal) add("con", { code: "REVERSAL_EASIER", ...reversal }, { level: "summary" });
    }
  }

  function headlineOf(candidate: Candidate, reasons: Reason[], used: Set<ReasonCode>, ranks: Map<string, number>): Reason {
    // 같은 울기에서 버릴 패만 다른 후보는 울기의 득실이 같다. 가장 나은 하나에만 말하고, 나머지는 버리는 패로 견준다.
    const first = evaluations.find(({ id }) => callKey(draftOf.get(id)!.candidate) === callKey(candidate));
    const usable = first!.id === candidate.id ? reasons : reasons.filter(({ code }) => code !== "CALL_COMPARED");
    const find = (codes: readonly ReasonCode[], side?: Side) =>
      codes.flatMap((code) => usable.find((reason) => reason.code === code && (!side || reason.side === side)) ?? [])[0];
    // 화료할 수 없게 된다는 사실은 순위와 상관없이 가장 먼저 보여야 한다.
    const noYaku = find(["CALL_NO_YAKU"]);
    if (noYaku) return noYaku;
    const isTenpai = candidate.shanten === 0;
    const isJointTop = ranks.get(candidate.id) === 1;
    if (isJointTop) {
      const order = TOP_ORDER[candidate.plan === "win" ? "win" : sight.threats.length > 0 ? "threat" : "quiet"];
      const found = find(order.filter((code) => !isTenpai || !used.has(code)), "pro") ?? find(order, "pro") ?? usable.find(({ side }) => side === "pro");
      if (found) {
        if (isTenpai) used.add(found.code);
        return found;
      }
      // 내세울 이유가 없어도 1위를 자기 자신과 견주지 않는다. 지금 손의 사실만 말한다.
      const { shanten, ukeire } = candidate;
      return {
        code: "UKEIRE", shanten, kinds: ukeire.tiles.map(({ kind }) => kind), count: ukeire.total,
        side: "pro", level: "summary", weight: 0, basis: "calculated", evidence: [],
      };
    } else {
      for (const component of deficits(evaluationOf.get(candidate.id)!, evaluations[0]!)) {
        const found = find(LOSS_ORDER[component], component === "risk" ? undefined : "con");
        if (found) return found;
      }
      const largest = usable.find(({ side }) => side === "con");
      if (largest) return largest;
    }
    return {
      code: "ALMOST_EQUAL", bestTile: discardOf(top)?.tile ?? view.respondingTo?.tile ?? view.drawn!.tile,
      side: "con", level: "summary", weight: 0, basis: "estimated", evidence: [],
    };
  }

  const candidates = drafts.map((draft) => {
    draft.candidate.plan = evaluationOf.get(draft.candidate.id)!.plan;
    draft.candidate.forecast = judgement.forecasts.get(draft.candidate.id)!;
    return { ...draft.candidate, reasons: [] as Reason[], hintReasons: [] as Reason[] };
  });
  for (const candidate of candidates) {
    candidate.reasons = reasonsOf(draftOf.get(candidate.id)!, top);
    candidate.hintReasons = reasonsOf(draftOf.get(candidate.id)!, null);
  }
  const candidateOf = new Map(candidates.map((candidate) => [candidate.id, candidate]));
  /** 順位は、解説の結論に合わせてから決まる */
  const rankBy = (ranks: Map<string, number>): Rank[] => {
    const used = new Set<ReasonCode>();
    return [...evaluations]
      .sort((a, b) => ranks.get(a.id)! - ranks.get(b.id)!)
      .map(({ id }): Rank => {
        const candidate = candidateOf.get(id)!;
        return { rank: ranks.get(id)!, candidateId: id, headline: headlineOf(candidate, candidate.reasons, used, ranks) };
      });
  };
  return { candidates, rankBy };
}

const MIN_DEFICIT = 0.02;

/** 1위에 뒤지는 요소를 많이 뒤지는 순으로 */
function deficits(evaluation: Evaluation, best: Evaluation): Component[] {
  const components: Component[] = ["attack", "risk", "keep"];
  return components
    .filter((component) => best[component] - evaluation[component] > MIN_DEFICIT)
    .sort((a, b) => best[b] - evaluation[b] - (best[a] - evaluation[a]));
}

function pointsOf({ waits }: Candidate, { event, points }: Candidate["outcomes"][number]) {
  const value = waits.map(({ ron, tsumo }) => (event === "tsumo" ? tsumo : ron))
    .find((win) => win.ok && totalPoints(win.points) === points);
  if (!value?.ok) throw new Error("화료패에 없는 점수");
  return value.points;
}

/** 리치봉을 내면 2위가 나를 넘는 데 필요한 점수가 얼마나 줄어드는가 */
function reversalAfterRiichi(standing: Standing, scores: Scores) {
  const { me, dealer } = standing;
  const rival = PLAYERS.find((player) => placeOf(scores, player) === 2)!;
  const other = PLAYERS.find((player) => player !== me && player !== rival)!;
  const needed = (situation: Standing, from: PlayerIndex): number | null => {
    const points = pointSteps(rival === dealer, "ron").find((step) => {
      const settled = settleWin(situation, rival, from, step).scores;
      return placeOf(settled, rival) < placeOf(settled, me);
    });
    return points ? totalPoints(points) : null;
  };
  const after = afterRiichi(standing);
  const [ronFrom, ronTo, directFrom, directTo] =
    [needed(standing, other), needed(after, other), needed(standing, me), needed(after, me)];
  if (ronFrom === null || ronTo === null || directFrom === null || directTo === null || ronTo >= ronFrom) return null;
  return { rival, ron: [ronFrom, ronTo] as [number, number], direct: [directFrom, directTo] as [number, number] };
}

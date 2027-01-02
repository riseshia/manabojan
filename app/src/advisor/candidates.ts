import { core } from "@core";
import type { Action, Hand, Meld, NoWin, PlayerIndex, TileFace, TileKind, WaitValue, WinValue, YakuId } from "@contract";
import { dangerOf, safeTurnsOf } from "./danger";
import { exposureTo } from "./dealIn";
import type { EvaluationInput } from "./evaluate";
import { canStillRiichi, currentTurn, drawsLeft, outlineValue } from "./evaluate";
import { COMMON_YAKU } from "./constants";
import { type HandGraph, type HandNode, type LeafValue, asDoubleRiichi, leavesOf, winContext } from "./handGraph";
import { afterRiichi, placeOf, pointsFor, settleWin, totalPoints } from "./scoring";
import { type Sight, heldTiles } from "./sight";
import { PLAYERS, countDora, faceOf, kindOf, removeTiles, shifted, sortTiles, tilesOf, uniqueFaces } from "./tiles";
import type { Callable, Candidate, DangerByOpponent, DiscardAction, Forecast, HeldDora, ScoreOutcome, ValueRange } from "./types";

type CallAction = Extract<Action, { type: "pon" | "chi" }>;
/** 評価が終わったら埋める */
const PENDING_FORECAST: Forecast = { win: 0, dealIn: 0, dealInNow: 0, points: null, han: null, yaku: [], aims: [], spread: null, mangan: 0, haneman: 0, top: 0 };
/** 方針、予測、理由を埋める前の候補 */
export type Draft = {
  candidate: Candidate;
  input: EvaluationInput;
  /** この手で届く、最も高いロンとツモ。目標を狙えるかを見るのに使う */
  reach: { ron: number; tsumo: number };
};

export function candidateId(steps: Candidate["steps"]): string {
  return steps
    .map((action) => {
      if (action.type === "discard") {
        return `discard:${action.tile}${action.tsumogiri ? ":tsumogiri" : ""}${action.riichi ? ":riichi" : ""}`;
      }
      return action.type === "pon" || action.type === "chi" ? `${action.type}:${action.use.join("")}` : action.type;
    })
    .join(">");
}

function winPointsRange(node: HandNode, isRiichi: boolean, isDealer: boolean, method: "ron" | "tsumo" = "ron"): Omit<ValueRange, "basis"> {
  const waits = [...leavesOf(node)].flatMap((leaf) => leaf.waits).filter(({ count }) => count > 0);
  const values = waits.map((wait) => method === "ron" ? (isRiichi ? wait.ron : wait.damaRon) : isRiichi ? wait.tsumo : wait.damaTsumo);
  const winning = values.filter((value) => value !== null);
  if (winning.length === 0) return { min: 0, max: 0, yaku: [], riichi: isRiichi, noYaku: "all" };
  const points = winning.map(({ han, fu, yakuman }) => totalPoints(pointsFor(han, fu, isDealer, method, yakuman)));
  const common = winning.map(({ yaku }) => yaku).reduce((a, b) => a.filter((id) => b.includes(id)));
  return {
    min: Math.min(...points),
    max: Math.max(...points),
    yaku: common,
    riichi: isRiichi,
    noYaku: winning.length === values.length ? "none" : "some",
  };
}

function heldDora(node: HandNode, indicators: readonly TileFace[]): HeldDora | null {
  const doraOf = (tiles: readonly TileFace[]) => tiles.filter((tile) => countDora([tile], indicators) > 0);
  const held = doraOf(tilesOf(node.hand));
  const count = countDora(held, indicators);
  if (count === 0) return null;
  if (node.shanten === 0) return { count, isFixed: true };
  if (node.shanten > 1 || !node.draws) return { count, isFixed: false };
  const isCommon = (value: LeafValue | null) => value !== null && value.yaku.length > 0 && value.yaku.every((id) => COMMON_YAKU.includes(id));
  const kept = [...leavesOf(node)].filter(({ waits }) => waits.some(({ ron, tsumo }) => isCommon(ron) || isCommon(tsumo)))
    .map(({ hand }) => {
      const rest = tilesOf(hand);
      return countDora(uniqueFaces(held).flatMap((tile) => [held, rest].map((tiles) => tiles.filter((each) => each === tile)).sort((a, b) => a.length - b.length)[0]!), indicators);
    });
  return kept.every((left) => left === 0) ? null : { count, isFixed: kept.every((left) => left === count) };
}

export function createDrafts(sight: Sight, graph: HandGraph): Draft[] {
  const { view } = sight;
  const { me, dealer, legalActions, respondingTo } = view;
  const isDealer = me === dealer;
  const isLocked = view.players[me].riichi.status !== "none";
  const dangers = new Map<TileKind, DangerByOpponent[]>();
  const dangerFor = (kind: TileKind) => {
    const known = dangers.get(kind) ?? sight.threats.map((player) => dangerOf(sight, player, kind));
    dangers.set(kind, known);
    return known;
  };

  const opponents = PLAYERS.filter((player) => player !== me).map((player) => ({ player, rateOf: exposureTo(sight, player, currentTurn(view)) }));
  const exposuresOf = (kind: TileKind) =>
    opponents.map(({ player, rateOf }) => rateOf(kind, dangerFor(kind).find((danger) => danger.player === player)));

  function valueRange(node: HandNode, isRiichi: boolean, method: "ron" | "tsumo" = "ron"): ValueRange {
    if (node.draws || node.shanten <= 0) {
      return { ...winPointsRange(node, isRiichi, isDealer, method), basis: "completions" };
    }
    const value = outlineValue(node.hand, view);
    if (!value) return { min: 0, max: 0, yaku: [], riichi: false, noYaku: "all", basis: "outline" };
    // 門前なら、ツモでも1翻付く。
    const extra = method === "tsumo" && node.isMenzen ? 1 : 0;
    const at = (han: number) => totalPoints(pointsFor(han + extra, value.fu, isDealer, method, value.yakuman));
    return {
      min: at(Math.floor(value.han)), max: at(Math.ceil(value.han)), yaku: [], riichi: isRiichi, noYaku: "none",
      basis: "outline",
    };
  }

  function outcomesOf(waits: WaitValue[], danger: DangerByOpponent[], isRiichi: boolean, isFuriten: boolean): ScoreOutcome[] {
    const standing = isRiichi && !isLocked ? afterRiichi(view) : view;
    const outcomes: ScoreOutcome[] = [];
    const add = (event: ScoreOutcome["event"], player: PlayerIndex | null, winner: PlayerIndex, points: WinValue["points"]) => {
      // 宣言牌で放銃したら、リーチ棒は出さない。
      const { scores, endsGame } = settleWin(event === "dealIn" ? view : standing, winner, event === "dealIn" ? me : player, points);
      outcomes.push({ event, player, points: totalPoints(points), score: scores[me], place: placeOf(scores, me), endsGame });
    };
    for (const points of isFuriten ? [] : extremes(waits.map(({ ron }) => ron))) {
      for (const from of PLAYERS) if (from !== me) add("ron", from, me, points);
    }
    for (const points of extremes(waits.map(({ tsumo }) => tsumo))) add("tsumo", null, me, points);
    for (const { player, label } of danger) {
      if (label !== "genbutsu") add("dealIn", player, player, { ron: player === dealer ? 12000 : 8000 });
    }
    return outcomes;
  }

  /** 打牌まで済ませた手を評価する */
  function draft(steps: Candidate["steps"], hand: Hand, discard: DiscardAction | null, visibleFaces: TileFace[]): Draft {
    const isRiichi = discard?.riichi ?? false;
    const node = graph.nodeOf(hand);
    const danger = discard ? dangerFor(kindOf(discard.tile)) : [];
    const restKinds = hand.concealed.map(kindOf);
    restKinds.forEach(dangerFor);
    const hasThreat = sight.threats.length > 0;
    const safeTurns = !hasThreat ? null
      : discard ? safeTurnsOf(kindOf(discard.tile), restKinds, dangers)
      : safeTurnsOfHand(restKinds, dangers);
    const isTenpai = node.shanten === 0;
    const riichiContext = isRiichi || isLocked;
    const waits: WaitValue[] = isTenpai
      ? core.waitValues(hand, visibleFaces, winContext(sight, {
          riichi: riichiContext ? (isDoubleRiichi(discard !== null) ? "double" : "riichi") : "none",
        }))
      : [];
    const discardedKinds = new Set(view.players[me].river.map(({ tile }) => kindOf(tile)));
    if (discard) discardedKinds.add(kindOf(discard.tile));
    const canRiichi = node.isMenzen && canStillRiichi(view, node.shanten, discard === null);
    const value = isTenpai
      ? tenpaiRange(waits, riichiContext)
      : valueRange(node, canRiichi);
    const isMissingRon = isLocked && legalActions.some(({ type }) => type === "ron");
    const isFuriten = isTenpai &&
      (core.waits(hand).some((kind) => discardedKinds.has(kind)) || view.furiten.riichi || isMissingRon);
    const isReachable = node.shanten <= drawsLeft(view, discard === null);
    const tsumo = isTenpai
      ? Math.max(0, ...extremes(waits.map((wait) => wait.tsumo)).map(totalPoints))
      : valueRange(node, canRiichi, "tsumo").max;
    const reach = isReachable ? { ron: isFuriten ? 0 : value.max, tsumo } : { ron: 0, tsumo: 0 };
    const id = candidateId(steps);
    const candidate: Candidate = {
      id,
      steps,
      shanten: node.shanten,
      ukeire: isTenpai ? tenpaiUkeire(waits) : graph.ukeireOf(hand),
      callable: respondingTo ? callables(node, hand) : [],
      value,
      dora: heldDora(node, view.doraIndicators),
      waits,
      isFuriten,
      danger,
      safeTurns,
      outcomes: outcomesOf(waits, danger, isRiichi, isFuriten),
      plan: "build",
      forecast: PENDING_FORECAST,
      reasons: [],
      hintReasons: [],
    };
    return { candidate, reach, input: { id, node: isRiichi && isDoubleRiichi(true) ? asDoubleRiichi(node) : node, widenings: node.shanten > 0 ? graph.wideningsOf(hand) : [], isOutlined: false, standard: null, stepsBack: 0, discard: discard?.tile ?? null, isRiichi, danger, exposures: discard ? exposuresOf(kindOf(discard.tile)) : [], safeTurns, win: null } };
  }

  function isDoubleRiichi(isDeclaring: boolean): boolean {
    if (isLocked) return view.players[me].riichi.double;
    return isDeclaring && currentTurn(view) === 1 && view.players.every(({ melds }) => melds.length === 0);
  }

  /** 鳴くとシャンテンが進む有効牌 */
  function callables(node: HandNode, hand: Hand): Callable[] {
    if (node.shanten <= 0) return [];
    return graph.ukeireOf(hand).tiles.flatMap(({ kind }): Callable[] => {
      const calls = callOptions(hand, kind).flatMap(({ type, use }) => {
        const melded = meldAfter(hand, type, faceOf(kind), use, me);
        const next = bestAfterCall(melded, kind, use, type);
        return next.shanten < node.shanten ? [{ type, node: next }] : [];
      });
      if (calls.length === 0) return [];
      const keepsYaku = calls.some(({ node: next }) => valueRange(next, false).noYaku !== "all");
      return [{ kind, by: [...new Set(calls.map(({ type }) => type))], keepsYaku }];
    });
  }

  function bestAfterCall(hand: Hand, called: TileKind, use: TileFace[], type: "pon" | "chi"): HandNode {
    const forbidden = forbiddenAfterCall(type, called, use.map(kindOf));
    return uniqueFaces(hand.concealed)
      .filter((tile) => !forbidden.includes(kindOf(tile)))
      .map((tile) => ({ ...hand, concealed: removeTiles(hand.concealed, [tile]) }))
      .sort((a, b) => graph.shantenOf(a) - graph.shantenOf(b))
      .slice(0, 1)
      .map(graph.nodeOf)[0]!;
  }

  function winDraft(action: Extract<Action, { type: "ron" | "tsumo" }>): Draft {
    const isTsumo = action.type === "tsumo";
    const tile = isTsumo ? view.drawn!.tile : respondingTo!.tile;
    const { riichi, river } = view.players[me];
    const evaluated = core.evaluateWin(view.hand, tile, winContext(sight, {
      method: isTsumo ? "tsumo" : "ron",
      riichi: riichi.status === "none" ? "none" : riichi.double ? "double" : "riichi",
      ippatsu: riichi.ippatsu,
      rinshan: isTsumo && view.drawn!.from === "rinshan",
      chankan: respondingTo?.kind === "kakan",
      lastTile: view.wallCount === 0,
      firstTurn: isTsumo && river.length === 0 && view.players.every(({ melds }) => melds.length === 0),
    }));
    if (!evaluated.ok) throw new Error(`화료할 수 없는 손패다: ${evaluated.reason}`);
    const from = isTsumo ? null : respondingTo!.from;
    const points = totalPoints(evaluated.points);
    const { scores, endsGame } = settleWin(view, me, from, evaluated.points);
    const id = candidateId([action]);
    const candidate: Candidate = {
      id,
      steps: [action],
      shanten: -1,
      ukeire: { shanten: -1, tiles: [], total: 0 },
      callable: [],
      value: {
        min: points, max: points, yaku: evaluated.yaku.map(({ id: yaku }): YakuId => yaku),
        riichi: riichi.status !== "none", noYaku: "none", basis: "completions",
      },
      dora: null,
      waits: [],
      isFuriten: false,
      danger: [],
      safeTurns: null,
      outcomes: [{
        event: isTsumo ? "tsumo" : "ron", player: from, points, score: scores[me], place: placeOf(scores, me), endsGame,
      }],
      plan: "win",
      forecast: PENDING_FORECAST,
      reasons: [],
      hintReasons: [],
    };
    const node = graph.nodeOf(view.hand);
    return {
      candidate,
      reach: { ron: isTsumo ? 0 : points, tsumo: isTsumo ? points : 0 },
      input: { id, node, widenings: [], isOutlined: false, standard: null, stepsBack: 0, discard: null, isRiichi: false, danger: [], exposures: [], safeTurns: null, win: { value: evaluated, from } },
    };
  }

  function discardDraft(action: DiscardAction): Draft {
    const tiles = heldTiles(view);
    const hand = { ...view.hand, concealed: sortTiles(removeTiles(tiles, [action.tile])) };
    return draft([action], hand, action, [...sight.visibleFaces, action.tile]);
  }

  function callDrafts(action: CallAction): Draft[] {
    const called = respondingTo!.tile;
    const melded = meldAfter(view.hand, action.type, called, action.use, respondingTo!.from);
    const forbidden = forbiddenAfterCall(action.type, kindOf(called), action.use.map(kindOf));
    const visible = removeTiles(sight.visibleFaces, [called]);
    return uniqueFaces(melded.concealed)
      .filter((tile) => !forbidden.includes(kindOf(tile)))
      .map((tile) => {
        const discard: DiscardAction = { type: "discard", tile, tsumogiri: false, riichi: false };
        const hand = { ...melded, concealed: removeTiles(melded.concealed, [tile]) };
        return draft([action, discard], hand, discard, [...visible, tile]);
      });
  }

  const drafts = dedupeDiscards(legalActions).flatMap((action): Draft[] => {
    switch (action.type) {
      case "tsumo":
      case "ron":
        return [winDraft(action)];
      case "discard":
        return [discardDraft(action)];
      case "pon":
      case "chi":
        return callDrafts(action);
      case "pass":
        return [draft([action], view.hand, null, sight.visibleFaces)];
      default:
        return [];
    }
  });
  const nearest = Math.min(...drafts.map(({ candidate }) => candidate.shanten));
  return drafts.map(({ candidate, input, reach }) => ({
    candidate, reach, input: { ...input, isOutlined: nearest >= 2, standard: nearest >= 2 ? graph.standardOf(input.node.hand) : null, stepsBack: candidate.shanten - nearest },
  }));
}

/** 最も安いアガリと最も高いアガリ */
function extremes(values: (WinValue | NoWin)[]): WinValue["points"][] {
  const sorted = values.flatMap((value) => (value.ok ? [value.points] : [])).sort((a, b) => totalPoints(a) - totalPoints(b));
  const [first, last] = [sorted[0], sorted.at(-1)];
  if (!first || !last) return [];
  return totalPoints(first) === totalPoints(last) ? [first] : [first, last];
}

/** 同じ牌のツモ切りと手出しは結果が同じなので、ツモ切りだけを残す */
function dedupeDiscards(actions: Action[]): Action[] {
  const isTsumogiriLegal = (tile: TileFace) =>
    actions.some((action) => action.type === "discard" && action.tsumogiri && action.tile === tile);
  return actions.filter((action) =>
    action.type !== "discard" || action.tsumogiri || !isTsumogiriLegal(action.tile),
  );
}

function safeTurnsOfHand(kinds: TileKind[], dangers: Map<TileKind, DangerByOpponent[]>) {
  const [first, ...rest] = [...kinds].sort((a, b) => rankOf(a, dangers) - rankOf(b, dangers));
  return safeTurnsOf(first!, rest, dangers);
}

function rankOf(kind: TileKind, dangers: Map<TileKind, DangerByOpponent[]>): number {
  return dangers.get(kind)!.reduce((sum, { combinations }) => sum + combinations, 0);
}

function tenpaiUkeire(waits: WaitValue[]): Candidate["ukeire"] {
  const counts = new Map<TileKind, number>();
  for (const { tile, count } of waits) counts.set(kindOf(tile), (counts.get(kindOf(tile)) ?? 0) + count);
  const tiles = [...counts].map(([kind, count]) => ({ kind, count }));
  return { shanten: 0, tiles, total: tiles.reduce((sum, { count }) => sum + count, 0) };
}

function tenpaiRange(waits: WaitValue[], riichi: boolean): ValueRange {
  const winning = waits.flatMap(({ ron }) => (ron.ok ? [ron] : []));
  if (winning.length === 0) return { min: 0, max: 0, yaku: [], riichi, noYaku: "all", basis: "completions" };
  const points = winning.map((value) => totalPoints(value.points));
  const ids = winning.map(({ yaku }) => yaku.map(({ id }) => id));
  return {
    min: Math.min(...points),
    max: Math.max(...points),
    yaku: ids.reduce((a, b) => a.filter((id) => b.includes(id))),
    riichi,
    noYaku: winning.length === waits.length ? "none" : "some",
    basis: "completions",
  };
}

/** 鳴いた直後に切れない種類。同じ牌とスジ */
function forbiddenAfterCall(type: "pon" | "chi", called: TileKind, used: TileKind[]): TileKind[] {
  if (type === "pon") return [called];
  const isLow = called < Math.min(...used);
  const isHigh = called > Math.max(...used);
  const opposite = isLow ? shifted(called, 3) : isHigh ? shifted(called, -3) : null;
  return opposite === null ? [called] : [called, opposite];
}

function meldAfter(hand: Hand, type: "pon" | "chi", called: TileFace, use: TileFace[], from: PlayerIndex): Hand {
  const meld: Meld = { type, tiles: sortTiles([...use, called]), calledTile: called, from, seq: null };
  return { concealed: removeTiles(hand.concealed, use), melds: [...hand.melds, meld] };
}

function callOptions(hand: Hand, kind: TileKind): { type: "pon" | "chi"; use: [TileFace, TileFace] }[] {
  const find = (target: TileKind | null) => hand.concealed.find((tile) => target !== null && kindOf(tile) === target);
  const same = hand.concealed.filter((tile) => kindOf(tile) === kind);
  const options: { type: "pon" | "chi"; use: [TileFace, TileFace] }[] = [];
  if (same.length >= 2) options.push({ type: "pon", use: [same[0]!, same[1]!] });
  for (const [low, high] of [[-2, -1], [-1, 1], [1, 2]] as const) {
    const a = find(shifted(kind, low));
    const b = find(shifted(kind, high));
    if (a && b) options.push({ type: "chi", use: [a, b] });
  }
  return options;
}

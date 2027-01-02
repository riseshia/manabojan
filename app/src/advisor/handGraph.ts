import { core } from "@core";
import type { Hand, NoWin, TileFace, TileKind, WinContext, WinValue, YakuId } from "@contract";
import { type Sight, heldTiles } from "./sight";
import { countKinds, faceOf, isMenzen, kindOf, removeTiles, shifted, sortTiles, tilesOf, uniqueFaces } from "./tiles";

export type LeafValue = { han: number; fu: number; yakuman: number; points: number; yaku: YakuId[] };
export type LeafWait = {
  kind: TileKind;
  count: number;
  ron: LeafValue | null;
  tsumo: LeafValue | null;
  /** リーチしなかったとき。鳴いた手なら上と同じ */
  damaRon: LeafValue | null;
  damaTsumo: LeafValue | null;
};
export type HandDraw = { kind: TileKind; count: number; by: ("pon" | "chi")[]; children: HandNode[] };
/** シャンテンはそのままで、手が広がるツモ。widthは広がったあとの受け入れの枚数 */
export type Widening = { count: number; width: number };
/** 13枚の手一つと、そこからツモで進める手 */
export type HandNode = {
  hand: Hand;
  shanten: number;
  ukeire: number;
  isMenzen: boolean;
  waits: LeafWait[];
  /** 展開していない手ならnull */
  draws: HandDraw[] | null;
};

/** full = 進んだシャンテンを保つ打牌のすべて、narrow = そのうち最も広い一つだけ */
type Breadth = "full" | "narrow";

export type HandGraph = {
  nodeOf: (hand: Hand) => HandNode;
  ukeireOf: (hand: Hand) => ReturnType<typeof core.ukeire>;
  wideningsOf: (hand: Hand) => Widening[];
  shantenOf: (hand: Hand) => number;
  availableOf: (hand: Hand) => number[];
  /** 七対子か国士のほうが近い手の、四面子一雀頭で数えた遠さと受け入れ。面子のほうが近ければnull */
  standardOf: (hand: Hand) => { shanten: number; ukeire: number } | null;
};

function leafValue(value: WinValue | NoWin): LeafValue | null {
  if (!value.ok) return null;
  const { points } = value;
  return {
    han: value.han,
    fu: value.fu,
    yakuman: value.yakuman,
    points: "ron" in points ? points.ron : points.fromNonDealer * (points.fromDealer === null ? 3 : 2) + (points.fromDealer ?? 0),
    yaku: value.yaku.map(({ id }) => id),
  };
}

/** リーチの翻を引く。リーチのほかに役がなければアガれない。pointsは求め直さないので、hanとfuだけを使う */
function withoutRiichi(value: LeafValue | null): LeafValue | null {
  if (!value || value.yakuman > 0) return value;
  const yaku = value.yaku.filter((id) => id !== "riichi" && id !== "doubleRiichi");
  if (yaku.length === 0) return null;
  return { ...value, yaku, han: value.han - (value.yaku.includes("doubleRiichi") ? 2 : 1) };
}

export function winContext(sight: Sight, change: Partial<WinContext>): WinContext {
  const { me, dealer, roundWind, doraIndicators } = sight.view;
  return {
    method: "ron", seatWind: ((me - dealer + 4) % 4) as WinContext["seatWind"], roundWind,
    riichi: "none", ippatsu: false, rinshan: false, chankan: false, lastTile: false, firstTurn: false,
    doraIndicators, uraIndicators: [], ...change,
  };
}

/** 5だけにある赤5の表記 */
function redFaceOf(kind: TileKind): TileFace | null {
  const face = faceOf(kind);
  return face[0] === "5" && face[1] !== "z" ? `0${face[1]}` : null;
}

/** この打牌でダブルリーチを宣言した手。同じ手が後の番のテンパイとしても使われるので、グラフの中では普通のリーチのままにする */
export function asDoubleRiichi(node: HandNode): HandNode {
  const raise = (value: LeafValue | null): LeafValue | null => value && value.yakuman === 0
    ? { ...value, han: value.han + 1, yaku: value.yaku.map((id) => (id === "riichi" ? "doubleRiichi" : id)) } : value;
  return { ...node, waits: node.waits.map((wait) => ({ ...wait, ron: raise(wait.ron), tsumo: raise(wait.tsumo) })) };
}

/** 1回の分析だけで使い捨てるグラフ。同じ手は一度だけ計算する */
export function createHandGraph(sight: Sight, canRiichi: boolean): HandGraph {
  const { unseen, view } = sight;
  const held = countKinds([...heldTiles(view), ...view.hand.melds.flatMap((meld) => meld.tiles)]);
  /** すでに見えている赤5は、待ちに残っていない */
  const seenFaces = new Set([
    ...sight.visibleFaces, ...heldTiles(view), ...view.hand.melds.flatMap((meld) => meld.tiles),
    ...(view.respondingTo ? [view.respondingTo.tile] : []),
  ]);
  const nodes = new Map<string, HandNode>();
  const shantens = new Map<string, number>();
  const ukeires = new Map<string, ReturnType<typeof core.ukeire>>();

  const keyOf = (hand: Hand) => `${hand.concealed.join("")}|${hand.melds.map((meld) => meld.tiles.join("")).join()}`;

  function remember<T>(cache: Map<string, T>, key: string, create: () => T): T {
    const known = cache.get(key);
    if (known !== undefined) return known;
    const created = create();
    cache.set(key, created);
    return created;
  }

  const shantenOf = (hand: Hand) => remember(shantens, keyOf(hand), () => core.shanten(hand).min);

  /** まだツモれる枚数。展開しながら仮に引いた牌は除く */
  function availableOf(hand: Hand): number[] {
    const own = countKinds(tilesOf(hand));
    // 鳴いて取った牌は河ですでに見えているので、新しく引いた牌には数えない。
    const hasCalled = hand.melds.length > view.hand.melds.length;
    const called = hasCalled ? kindOf(view.respondingTo!.tile) : null;
    return unseen.map((count, kind) => {
      const known = held[kind]! + (kind === called ? 1 : 0);
      return Math.max(0, count - Math.max(0, own[kind]! - known));
    });
  }

  function ukeireOf(hand: Hand) {
    return remember(ukeires, keyOf(hand), () => {
      const own = countKinds(tilesOf(hand));
      return core.ukeire(hand, availableOf(hand).map((count, kind) => 4 - own[kind]! - count));
    });
  }

  const { status, double: isDouble } = view.players[view.me].riichi;
  /** 宣言できるかどうかは、これからリーチする手だけの条件。リーチした手には残り枚数や持ち点にかかわらず役がつく */
  const riichiOf = (hand: Hand): WinContext["riichi"] =>
    status !== "none" ? (isDouble ? "double" : "riichi") : isMenzen(hand) && canRiichi ? "riichi" : "none";

  function leafWaits(hand: Hand): LeafWait[] {
    const available = availableOf(hand);
    const riichi = riichiOf(hand);
    return core.waits(hand).flatMap((kind): LeafWait[] => {
      const count = available[kind]!;
      const red = redFaceOf(kind);
      const isRedLeft = red !== null && count > 0 && !seenFaces.has(red);
      if (!isRedLeft) return [waitOf(hand, faceOf(kind), count, riichi)];
      return [waitOf(hand, faceOf(kind), count - 1, riichi), waitOf(hand, red, 1, riichi)];
    });
  }

  function waitOf(hand: Hand, tile: TileFace, count: number, riichi: WinContext["riichi"]): LeafWait {
    const evaluate = (method: "ron" | "tsumo") =>
      leafValue(core.evaluateWin(hand, tile, winContext(sight, { method, riichi })));
    const ron = evaluate("ron");
    const tsumo = evaluate("tsumo");
    const toDama = riichi === "none" ? (value: LeafValue | null) => value : withoutRiichi;
    return { kind: kindOf(tile), count, ron, tsumo, damaRon: toDama(ron), damaTsumo: toDama(tsumo) };
  }

  function callsFor(hand: Hand, kind: TileKind): ("pon" | "chi")[] {
    const counts = countKinds(hand.concealed);
    const has = (offset: number) => {
      const near = shifted(kind, offset);
      return near !== null && counts[near]! > 0;
    };
    const canChi = (has(-2) && has(-1)) || (has(-1) && has(1)) || (has(1) && has(2));
    return [...(counts[kind]! >= 2 ? (["pon"] as const) : []), ...(canChi ? (["chi"] as const) : [])];
  }

  function childrenOf(hand: Hand, kind: TileKind, target: number, breadth: Breadth): HandNode[] {
    const tiles = sortTiles([...hand.concealed, faceOf(kind)]);
    const hands = uniqueFaces(tiles)
      .filter((tile) => kindOf(tile) !== kind)
      .map((tile): Hand => ({ ...hand, concealed: removeTiles(tiles, [tile]) }))
      .filter((next) => shantenOf(next) === target);
    if (breadth === "full" || hands.length <= 1) return hands.map((next) => create(next, breadth));
    const width = (next: Hand) =>
      target === 0
        ? core.waits(next).reduce((sum, wait) => sum + availableOf(next)[wait]!, 0)
        : ukeireOf(next).total;
    const widest = hands.map((next) => ({ next, width: width(next) })).sort((a, b) => b.width - a.width)[0]!.next;
    return [create(widest, breadth)];
  }

  function create(hand: Hand, breadth: Breadth): HandNode {
    return remember(nodes, `${breadth}:${keyOf(hand)}`, () => {
      const shanten = shantenOf(hand);
      const base = { hand, shanten, isMenzen: isMenzen(hand) };
      if (shanten <= 0) {
        const waits = leafWaits(hand);
        return { ...base, waits, draws: null, ukeire: waits.reduce((sum, { count }) => sum + count, 0) };
      }
      const { tiles, total } = ukeireOf(hand);
      if (shanten >= 3) return { ...base, waits: [], draws: null, ukeire: total };
      const draws = tiles.map(({ kind, count }): HandDraw => ({
        kind, count, by: callsFor(hand, kind),
        children: childrenOf(hand, kind, shanten - 1, shanten === 2 ? "narrow" : breadth),
      }));
      return { ...base, waits: [], draws, ukeire: total };
    });
  }

  function wideningsOf(hand: Hand): Widening[] {
    const { shanten, tiles, total } = ukeireOf(hand);
    const advancing = new Set(tiles.map(({ kind }) => kind));
    return availableOf(hand).flatMap((count, kind): Widening[] => {
      if (count === 0 || advancing.has(kind)) return [];
      const drawn = sortTiles([...hand.concealed, faceOf(kind)]);
      const widths = uniqueFaces(drawn)
        .filter((tile) => kindOf(tile) !== kind)
        .map((tile): Hand => ({ ...hand, concealed: removeTiles(drawn, [tile]) }))
        .filter((next) => shantenOf(next) === shanten)
        .map((next) => ukeireOf(next).total);
      const width = Math.max(0, ...widths);
      return width > total ? [{ count, width }] : [];
    });
  }

  function standardOf(hand: Hand) {
    const { min, standard } = core.shanten(hand);
    if (standard === min) return null;
    const ukeire = availableOf(hand).reduce((sum, count, kind) =>
      sum + (count > 0 && core.shanten({ ...hand, concealed: [...hand.concealed, faceOf(kind)] }).standard < standard ? count : 0), 0);
    return { shanten: standard, ukeire };
  }

  return { nodeOf: (hand) => create(hand, "full"), wideningsOf, ukeireOf, shantenOf, availableOf, standardOf };
}

/** グラフから届くテンパイのすべて */
export function leavesOf(node: HandNode, found = new Set<HandNode>()): Set<HandNode> {
  if (found.has(node)) return found;
  if (node.shanten <= 0) found.add(node);
  for (const { children } of node.draws ?? []) for (const child of children) leavesOf(child, found);
  return found;
}

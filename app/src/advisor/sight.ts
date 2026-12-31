import type { PlayerIndex, PlayerView, TileFace, TileKind } from "@contract";
import type { TileRef } from "./types";
import { PLAYERS, countKinds, kindOf } from "./tiles";

/** 自分の席から見える牌をまとめたもの */
export type Sight = {
  view: PlayerView;
  /** 自分の手を除いた、見えている牌 */
  visibleFaces: TileFace[];
  /** 種類ごとの見えない枚数。自分が何を切っても変わらない */
  unseen: number[];
  unseenTotal: number;
  threats: PlayerIndex[];
};

export function heldTiles({ hand, drawn }: PlayerView): TileFace[] {
  return drawn ? [...hand.concealed, drawn.tile] : hand.concealed;
}

export function sightOf(view: PlayerView): Sight {
  const visibleFaces = [
    ...view.doraIndicators,
    ...view.players.flatMap(({ river, melds }, player) => [
      ...river.filter(({ calledBy }) => calledBy === null).map(({ tile }) => tile),
      ...(player === view.me ? [] : melds.flatMap((meld) => meld.tiles)),
    ]),
  ];
  const mine = [...heldTiles(view), ...view.hand.melds.flatMap((meld) => meld.tiles)];
  const unseen = countKinds([...visibleFaces, ...mine]).map((count) => 4 - count);
  return {
    view,
    visibleFaces,
    unseen,
    unseenTotal: unseen.reduce((sum, count) => sum + count, 0),
    threats: PLAYERS.filter((p) => p !== view.me && view.players[p].riichi.status !== "none"),
  };
}

/** その人にロンされない種類と、根拠の牌。本人の捨て牌と、リーチ後に通った牌 */
export function genbutsuOf({ view }: Sight, player: PlayerIndex): Map<TileKind, TileRef> {
  const safe = new Map<TileKind, TileRef>();
  const add = (tile: TileFace, ref: TileRef) => {
    if (!safe.has(kindOf(tile))) safe.set(kindOf(tile), ref);
  };
  const { river } = view.players[player];
  for (const { tile, seq } of river) add(tile, { at: "river", player, seq });

  const riichiSeq = river.find(({ riichi }) => riichi)?.seq;
  if (riichiSeq === undefined) return safe;
  for (const other of PLAYERS) {
    for (const { tile, seq } of view.players[other].river) {
      if (seq > riichiSeq) add(tile, { at: "river", player: other, seq });
    }
    view.players[other].melds.forEach((meld, meldIndex) => {
      if (meld.seq !== null && meld.seq > riichiSeq) add(meld.tiles[0]!, { at: "meld", player: other, meldIndex });
    });
  }
  return safe;
}

/**
 * その人の手が最後に変わったあと(手出しか鳴きのあと)に、ほかの人が捨ててロンされなかった種類。
 * 手がそのままなので、今もロンされない。リーチしていない人にも使える。
 */
export function passedSinceChange({ view }: Sight, player: PlayerIndex): Set<TileKind> {
  const others = PLAYERS.filter((other) => other !== player).flatMap((other) => view.players[other].river);
  const changedAt = Math.max(
    -1,
    ...view.players[player].river.filter(({ tsumogiri }) => !tsumogiri).map(({ seq }) => seq),
    ...others.filter(({ calledBy }) => calledBy === player).map(({ seq }) => seq),
  );
  return new Set(others.filter(({ seq }) => seq > changedAt).map(({ tile }) => kindOf(tile)));
}

/** ある種類が見えている場所のすべて。壁の根拠に使う */
export function locationsOf({ view }: Sight, kind: TileKind): TileRef[] {
  const isKind = (tile: TileFace) => kindOf(tile) === kind;
  return [
    ...PLAYERS.flatMap((player) => [
      ...view.players[player].river
        .filter(({ tile, calledBy }) => calledBy === null && isKind(tile))
        .map(({ seq }): TileRef => ({ at: "river", player, seq })),
      ...view.players[player].melds.flatMap(({ tiles }, meldIndex): TileRef[] =>
        tiles.some(isKind) ? [{ at: "meld", player, meldIndex }] : [],
      ),
    ]),
    ...view.doraIndicators.flatMap((tile, index): TileRef[] => (isKind(tile) ? [{ at: "indicator", index }] : [])),
    ...heldTiles(view).filter(isKind).slice(0, 1).map((tile): TileRef => ({ at: "hand", tile })),
  ];
}

export function discardedCount({ view }: Sight, kind: TileKind): number {
  return view.players.flatMap(({ river }) => river).filter(({ tile }) => kindOf(tile) === kind).length;
}

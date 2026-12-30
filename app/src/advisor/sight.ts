import type { PlayerIndex, PlayerView, TileFace, TileKind } from "@contract";
import type { TileRef } from "./types";
import { PLAYERS, countKinds, kindOf } from "./tiles";

/** 내 자리에서 보이는 패를 정리한 것 */
export type Sight = {
  view: PlayerView;
  /** 내 손을 뺀, 보이는 패 */
  visibleFaces: TileFace[];
  /** 종류마다 안 보이는 장수. 내가 무엇을 버려도 바뀌지 않는다 */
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

/** 그 사람에게 론당하지 않는 종류와 근거 패: 본인의 버림패, 리치 뒤에 통과한 패 */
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
 * 그 사람의 손이 마지막으로 바뀐 뒤(손에서 내거나 운 뒤)에 남이 버렸는데 론하지 않은 종류.
 * 손이 그대로이니 지금도 론하지 못한다. 리치하지 않은 사람에게도 통한다.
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

/** 어떤 종류가 보이는 자리 전부. 벽의 근거로 쓴다 */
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

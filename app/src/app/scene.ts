import type { Meld, PlayerView, TileFace, PlayerIndex } from "@contract";
import type { SeatScene, TableScene, WallSceneTile, Side } from "../table/types";

export const SIDES = ["me", "right", "across", "left"] as const;
const WINDS = ["東", "南", "西", "北"] as const;
export const roundName = ({ roundWind, roundNumber }: Pick<PlayerView, "roundWind" | "roundNumber">) =>
  WINDS[roundWind] + "一二三四"[roundNumber - 1]! + "局";
export type Reveals = Partial<Record<PlayerIndex, { hand: TileFace[]; drawn?: TileFace }>>;

export type Identity = { keys: string[]; previous?: TableScene; selected?: string };
function wallOf(view: PlayerView, keys: string[]) {
  const kans = view.players.flatMap((p) => p.melds).filter((m) => m.tiles.length === 4).length;
  const wall: WallSceneTile[] = [];
  // The last two stacks are drawn from the break backwards, upper tile first.
  for (let i = 122 - view.wallCount - kans; i < 136; i++) {
    const stack = Math.floor(i / 2);
    // Put the seven dead stacks at columns 0–6 across from the dealer.
    const pos = (stack - 61 + 34 + 17 * (view.me - view.dealer) + 136) % 68;
    const isUpper = i % 2 === 0;
    if (stack >= 66 && (67 - stack) * 2 + Number(!isUpper) < kans) continue;
    const indicator = 65 - stack;
    wall.push({
      key: keys[i]!,
      side: (["me", "left", "across", "right"] as const)[Math.floor(pos / 17)]!,
      column: pos % 17,
      layer: isUpper ? "upper" : "lower",
      isDeadWall: i >= 122 - kans,
      face: isUpper && indicator >= 0 && indicator < 5 ? (view.doraIndicators[indicator] ?? null) : null,
    });
  }
  return wall;
}

function meldOf(m: Meld, owner: number, key: string, added?: TileFace) {
  const faces = [...m.tiles];
  let sideways = -1;
  if (m.calledTile !== null && m.from !== null) {
    faces.splice(faces.indexOf(m.calledTile), 1);
    if (m.type === "kakan" && added) faces.push(...faces.splice(faces.indexOf(added), 1));
    const direction = (m.from - owner + 4) % 4;
    sideways = direction === 3 ? 0 : direction === 2 ? 1 : m.type === "minkan" ? 3 : 2;
    faces.splice(sideways, 0, m.calledTile);
  } else if (faces[0]?.startsWith("0")) {
    faces.unshift(faces.splice(1, 1)[0]!);
  }
  const tiles = faces.map((face, i) => ({
    key: key + "-" + i,
    face: m.type === "ankan" && (i === 0 || i === 3) ? null : face,
    sideways: i === sideways || (m.type === "kakan" && i === 3),
    isStacked: m.type === "kakan" && i === 3,
  }));
  if (m.type === "kakan") tiles.splice(sideways + 1, 0, tiles.pop()!);
  return { key, tiles };
}

export function sceneOf(
  view: PlayerView,
  reveals: Reveals | undefined,
  addedTiles: Record<number, TileFace>,
  identity: Identity,
): TableScene {
  const { keys, previous, selected } = identity;
  const wall = wallOf(view, keys);
  const removed = previous?.wall.find((old) => !wall.some((t) => t.key === old.key));
  const seats = {} as Record<Side, SeatScene>;
  const last = view.players
    .flatMap((p, from) => p.river.slice(-1).map((r) => ({ ...r, from })))
    .sort((a, b) => b.seq - a.seq)[0];
  const turn = view.respondingTo?.from ?? last?.calledBy ?? (last ? (last.from + 1) % 4 : view.dealer);
  for (const [offset, side] of SIDES.entries()) {
    const index = ((view.me + offset) % 4) as PlayerIndex;
    const p = view.players[index];
    const isTurn = !reveals && index === turn;
    const reveal = reveals?.[index];
    const isCall = isTurn && last?.calledBy === index && p.melds.at(-1)?.tiles.length === 3;
    const faces =
      reveal?.hand ??
      (side === "me"
        ? view.hand.concealed
        : Array<null>(13 - 3 * p.melds.length + Number(isCall)).fill(null));
    const drawn = reveal?.drawn ?? (side === "me" ? view.drawn?.tile : undefined);
    seats[side] = {
      name: side === "me" ? "あなた" : "CPU " + offset,
      wind: WINDS[(index - view.dealer + 4) % 4]!,
      score: view.scores[index],
      isDealer: view.dealer === index,
      isTurn,
      riichi: p.riichi.status,
      hand: faces.map((face, i) => ({ key: keys[index * 13 + i]!, face })),
      drawn:
        drawn || (side !== "me" && isTurn && !isCall && !view.respondingTo)
          ? { key: removed?.key ?? previous?.seats[side].drawn?.key ?? keys[52]!, face: drawn ?? null }
          : null,
      river: p.river.map((r) => ({
        key: "river-" + r.seq,
        face: r.tile,
        sideways: r.riichi,
        isCalled: r.calledBy !== null,
        isTsumogiri: r.tsumogiri,
      })),
      melds: p.melds.map((m, i) =>
        meldOf(m, index, side + "-meld-" + i, m.seq === null ? undefined : addedTiles[m.seq]),
      ),
    };
    if (previous) keepKeys(seats[side], previous, side, selected);
  }
  return {
    seats,
    wall,
    roundLabel: roundName(view),
    wallCount: view.wallCount,
    honba: view.honba,
    deposits: view.deposits,
  };
}

// Only public transitions are matched. Hidden hands never use a tile's real sorted index.
function keepKeys(seat: SeatScene, previous: TableScene, side: Side, selected?: string) {
  const old = previous.seats[side];
  const pool = [...old.hand];
  if (old.drawn && old.drawn.key !== seat.drawn?.key) pool.push(old.drawn);
  const take = (index: number) => pool.splice(index, 1)[0]!.key;
  seat.river.forEach((tile, i) => {
    const before = old.river[i];
    if (tile.isCalled) return; // The empty slot keeps its own marker, not the called tile's identity.
    if (before) {
      tile.key = before.key;
      return;
    }
    if (tile.isTsumogiri) tile.key = take(pool.length - 1);
    else if (side !== "me") tile.key = take(Math.floor(old.hand.length / 2));
    else {
      const exact = pool.findIndex((t) => t.key === selected && t.face === tile.face);
      tile.key = take(exact >= 0 ? exact : pool.findIndex((t) => t.face === tile.face));
    }
  });
  seat.melds.forEach((meld, i) => {
    const prior = old.melds[i];
    if (prior && prior.tiles.length === meld.tiles.length) {
      meld.tiles = prior.tiles;
      return;
    }
    const base = prior ? [...prior.tiles] : [];
    for (const tile of meld.tiles) {
      if (prior && !tile.isStacked) {
        tile.key = base.shift()!.key;
        continue;
      }
      if (tile.sideways && !tile.isStacked) {
        const called = Object.values(previous.seats)
          .find((s) => s.isTurn)
          ?.river.at(-1);
        if (called) tile.key = called.key;
      } else if (tile.face !== null) {
        tile.key = take(side === "me" ? pool.findIndex((t) => t.face === tile.face) : 0);
      }
    }
  });
  // Match visible tiles first so face-down ends of a closed kan cannot consume a red five.
  for (const tile of seat.hand)
    tile.key = take(side === "me" ? pool.findIndex((t) => t.face === tile.face) : 0);
  for (const meld of seat.melds.slice(old.melds.length))
    for (const tile of meld.tiles) if (tile.face === null) tile.key = take(0);
}

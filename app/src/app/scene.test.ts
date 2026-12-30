import { describe, it, expect } from "vitest";
import { newGame } from "./game";
import { sceneOf as convert, SIDES, type Reveals } from "./scene";
const keys = Array.from({ length: 136 }, () => crypto.randomUUID());
function sceneOf(view: Parameters<typeof convert>[0], reveals?: Reveals, added = {}) {
  return convert(view, reveals, added, { keys });
}

describe("sceneOf", () => {
  it("rotates winds and keeps all other hands concealed", () => {
    const view = { ...newGame().view, me: 0 as const };
    const seats = sceneOf({ ...view, me: 2 }).seats;
    expect(SIDES.map((s) => seats[s].wind)).toEqual(["西", "北", "東", "南"]);
    expect(seats.across.isDealer).toBe(true);
    for (const side of ["left", "right", "across"] as const) {
      expect(seats[side].hand).toHaveLength(13);
      expect(seats[side].hand.every((t) => t.face === null)).toBe(true);
    }
  });
  it("draws upper then lower, continuing clockwise around the table", () => {
    const view = { ...newGame().view, me: 0 as const };
    const wall = (wallCount: number) => sceneOf({ ...view, wallCount }).wall;
    expect(wall(70)[0]).toMatchObject({ side: "right", column: 16, layer: "upper" });
    expect(wall(69)[0]).toMatchObject({ side: "right", column: 16, layer: "lower" });
    expect(wall(68)[0]).toMatchObject({ side: "me", column: 0, layer: "upper" });
    expect(wall(34)[0]).toMatchObject({ side: "left", column: 0, layer: "upper" });
    expect(wall(0)).toHaveLength(14);
    expect(wall(0).filter((t) => t.face)).toEqual([
      expect.objectContaining({ face: view.doraIndicators[0], side: "across", column: 4, layer: "upper" }),
    ]);
    expect(wall(69).map((t) => t.key)).toEqual(
      wall(70)
        .slice(1)
        .map((t) => t.key),
    );
  });
  it("replenishes the dead wall from the live tail, independently of indicator timing", () => {
    const view = { ...newGame().view, me: 0 as const };
    const original = sceneOf(view).wall;
    for (let i = 1; i <= 4; i++) {
      view.players[i % 2]!.melds.push({
        type: "ankan",
        tiles: Array(4).fill(i + "p"),
        from: null,
        calledTile: null,
        seq: null,
      });
      view.wallCount--;
      const wall = sceneOf(view).wall;
      expect(wall.filter((t) => t.isDeadWall)).toHaveLength(14);
      expect(wall[0]).toEqual(original[0]);
      expect(wall.filter((t) => !t.isDeadWall)).toHaveLength(69 - i);
      expect(wall.filter((t) => t.face)).toHaveLength(i);
      expect(wall.map((t) => t.key)).not.toContain(keys[[134, 135, 132, 133][i - 1]!]);
      view.doraIndicators.push(i + "s");
      expect(
        sceneOf(view)
          .wall.filter((t) => t.face)
          .map((t) => t.face),
      ).toEqual([...view.doraIndicators].reverse());
    }
  });
  it("retains called discards and stacks the added red five above the called tile", () => {
    const view = { ...newGame().view, me: 0 as const };
    view.players[3].river.push({ tile: "5p", seq: 0, calledBy: 0, riichi: true, tsumogiri: false });
    view.players[0].melds.push({
      type: "kakan",
      tiles: ["0p", "5p", "5p", "5p"],
      from: 3,
      calledTile: "5p",
      seq: 1,
    });
    const seats = sceneOf(view, undefined, { 1: "0p" }).seats;
    expect(seats.left.river[0]).toMatchObject({ sideways: true, isCalled: true });
    const tiles = seats.me.melds[0]!.tiles;
    expect(tiles[0]).toMatchObject({ sideways: true, face: "5p" });
    expect(tiles[1]).toMatchObject({ sideways: true, isStacked: true, face: "0p" });
  });
  it("shows only the supplied end-of-round reveals", () => {
    const view = { ...newGame().view, me: 0 as const };
    const seats = sceneOf(view, { 1: { hand: ["1s"], drawn: "2s" } }).seats;
    expect(seats.right.drawn?.face).toBe("2s");
    expect(seats.right.hand[0]?.face).toBe("1s");
    expect(seats.left.hand.every((t) => !t.face)).toBe(true);
    expect(SIDES.some((s) => seats[s].isTurn)).toBe(false);
  });
});

it("tracks the active seat and separates a drawn tile from a post-pon discard", () => {
  const view = { ...newGame().view, me: 0 as const };
  view.drawn = null;
  view.players[0].river.push({ tile: "1m", seq: 0, calledBy: null, riichi: false, tsumogiri: false });
  expect(sceneOf(view).seats.right.drawn).toMatchObject({ face: null });
  view.players[0].river[0]!.calledBy = 2;
  view.players[2].melds.push({
    type: "pon",
    tiles: ["1m", "1m", "1m"],
    from: 0,
    calledTile: "1m",
    seq: null,
  });
  const seat = sceneOf(view).seats.across;
  expect(seat.isTurn).toBe(true);
  expect(seat.drawn).toBeNull();
  expect(seat.hand).toHaveLength(11);
  expect(seat.melds[0]?.tiles[1]?.sideways).toBe(true);
});

import { describe, expect, it } from "vitest";
import type { SeatScene, Side, TableScene } from "../table/types.ts";
import { calloutsBetween } from "./callouts.ts";
import { DEMO_CASES } from "./demo/scenes.ts";

const base = DEMO_CASES.study!.scene;
const withSeat = (scene: TableScene, side: Side, seat: Partial<SeatScene>): TableScene => ({
  ...scene,
  seats: { ...scene.seats, [side]: { ...scene.seats[side], ...seat } },
});
const meld = (...faces: (string | null)[]): SeatScene["melds"] => [
  { key: "meld", tiles: faces.map((face, index) => ({ key: `meld-${index}`, face, sideways: false, isStacked: false })) },
];

describe("calloutsBetween", () => {
  it.each([
    ["riichi", { riichi: "declared" as const }],
    ["pon", { melds: meld("5p", "0p", "5p") }],
    ["chi", { melds: meld("4p", "0p", "6p") }],
    ["kan", { melds: meld(null, "1z", "1z", null) }],
  ])("%s", (kind, seat) => {
    expect(calloutsBetween(base, withSeat(base, "left", seat))).toEqual([{ side: "left", kind }]);
  });

  it("加槓もカンと呼ぶ", () => {
    const before = withSeat(base, "me", { melds: meld("1z", "1z", "1z") });
    expect(calloutsBetween(before, withSeat(base, "me", { melds: meld("1z", "1z", "1z", "1z") }))).toEqual([{ side: "me", kind: "kan" }]);
  });

  it("供託が受け取られただけでは、もう一度リーチと呼ばない", () => {
    const before = withSeat(base, "me", { riichi: "declared" });
    expect(calloutsBetween(before, withSeat(base, "me", { riichi: "accepted" }))).toEqual([]);
  });

  it("新しい局に移ったときは何も出さない", () => {
    const before = { ...withSeat(base, "me", { melds: meld("1z", "1z", "1z") }), wallCount: 3 };
    expect(calloutsBetween(before, { ...base, wallCount: 69 })).toEqual([]);
  });
});

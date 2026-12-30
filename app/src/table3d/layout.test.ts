import { describe, expect, it } from "vitest";
import { createCamera, projectTile } from "./camera.ts";
import { DEMO_CASES } from "./demo/scenes.ts";
import { doraIndicators, layoutTable, type Placement, TILE_DEPTH, TILE_HEIGHT, TILE_WIDTH } from "./layout.ts";
import { poseMatrix } from "./math.ts";

const TOLERANCE = 0.05;
const CAMERA = createCamera(1280, 720);
// ここより左は名札と上家の副露の場所
const MY_HAND_LEFT = 270;

/** 牌を囲む直方体。どの牌もほぼ90度刻みで置かれるので、傾けた自分の手牌以外は実寸に近い */
function bounds({ pose }: Placement) {
  const m = poseMatrix(pose);
  const half = [TILE_WIDTH / 2, TILE_DEPTH / 2, TILE_HEIGHT / 2];
  return [0, 1, 2].map((axis) => {
    const reach = half.reduce((sum, size, i) => sum + Math.abs(m[i * 4 + axis]!) * size, 0);
    return [m[12 + axis]! - reach, m[12 + axis]! + reach] as const;
  });
}

function overlaps(a: Placement, b: Placement) {
  const [boxA, boxB] = [bounds(a), bounds(b)];
  return boxA.every(([low, high], axis) => Math.min(high, boxB[axis]![1]) - Math.max(low, boxB[axis]![0]) > TOLERANCE);
}

describe("layoutTable", () => {
  it.each(Object.entries(DEMO_CASES))("%s: 牌同士が重ならず、卓の縁の内側に収まり、自分の手牌は画面に収まる", (_, { scene }) => {
    const placements = layoutTable(scene);
    const collisions = placements.flatMap((a, i) =>
      placements.slice(i + 1).filter((b) => overlaps(a, b)).map((b) => `${a.key} × ${b.key}`),
    );
    expect(collisions).toEqual([]);
    expect(new Set(placements.map(({ key }) => key)).size).toBe(placements.length);
    for (const placement of placements) {
      if (placement.zone === "hand" && placement.side === "me") {
        const { left, top, width, height } = projectTile(CAMERA, placement.pose);
        expect(left, placement.key).toBeGreaterThan(MY_HAND_LEFT);
        expect(left + width, placement.key).toBeLessThan(CAMERA.width);
        expect(top + height, placement.key).toBeLessThan(CAMERA.height);
        continue;
      }
      const [x, , z] = bounds(placement);
      expect(Math.max(-x![0], x![1], -z![0], z![1]), placement.key).toBeLessThan(11.2);
    }
  });

  it.each([
    ["me", [1, 0], [0, 1]],
    ["left", [0, 1], [-1, 0]],
    ["across", [-1, 0], [0, -1]],
    ["right", [0, -1], [1, 0]],
  ] as const)("%s: 河は本人から見て左から右へ並び、次の段は本人の側に来る", (side, along, outward) => {
    const river = layoutTable(DEMO_CASES.long!.scene).filter((tile) => tile.zone === "river" && tile.side === side);
    const direction = (from: number, to: number) => {
      const [a, b] = [river[from]!.pose.position, river[to]!.pose.position];
      return [Math.round((b[0] - a[0]) / 1.2) + 0, Math.round((b[2] - a[2]) / 1.2) + 0];
    };
    expect(direction(0, 1)).toEqual([...along]);
    expect(direction(0, 6)).toEqual([...outward]);
    // 局所座標の-zが図柄の上辺で、卓の中央を向く
    const m = poseMatrix(river[0]!.pose);
    expect([Math.round(m[8]!) + 0, Math.round(m[10]!) + 0]).toEqual([...outward]);
  });
});

describe("doraIndicators", () => {
  it("めくった順に返す", () => {
    expect(doraIndicators(DEMO_CASES.kans!.scene.wall)).toEqual(["3z", "0m", "7s", "5z", "1m"]);
    expect(doraIndicators(DEMO_CASES.opening!.scene.wall)).toEqual(["4p"]);
  });
});

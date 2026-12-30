import { describe, expect, it } from "vitest";
import { createCamera, createCompactStage, projectTile } from "./camera.ts";
import { DEMO_CASES } from "./demo/scenes.ts";
import { COMPACT_STYLE, doraIndicators, layoutTable, type Placement, TILE_DEPTH, TILE_HEIGHT, TILE_WIDTH } from "./layout.ts";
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

describe("スマホの配置", () => {
  const PHONES = [
    ["iPhone 18", 756, 352, { left: 0, right: 0, top: 0, bottom: 0 }],
    ["iPhone 18 全面", 874, 352, { left: 59, right: 59, top: 0, bottom: 21 }],
    ["ノッチが左だけ", 815, 352, { left: 59, right: 0, top: 0, bottom: 21 }],
    ["Pro Max", 838, 390, { left: 0, right: 0, top: 0, bottom: 0 }],
    ["iPhone 18、対局中", 874, 338, { left: 62, right: 62, top: 0, bottom: 20 }],
    ["iPhone 18、タブが2つ", 874, 292, { left: 62, right: 62, top: 0, bottom: 20 }],
    ["iPhone 18、バーが畳まれた", 874, 402, { left: 62, right: 62, top: 0, bottom: 20 }],
    ["最小", 667, 320, { left: 0, right: 0, top: 0, bottom: 0 }],
  ] as const;

  it.each(Object.entries(DEMO_CASES))("%s: 卓の牌同士が重ならない", (_, { scene }) => {
    const placements = layoutTable(scene, COMPACT_STYLE).filter(({ isFloating }) => !isFloating);
    const collisions = placements.flatMap((a, i) => placements.slice(i + 1).filter((b) => overlaps(a, b)).map((b) => `${a.key} × ${b.key}`));
    expect(collisions).toEqual([]);
  });

  it.each(PHONES)("%s: 手牌は44px以上で、副露とともに安全な範囲に収まり、河は手牌に隠れない", (_, width, height, insets) => {
    const stage = createCompactStage(width, height, insets, 0);
    for (const { scene } of Object.values(DEMO_CASES)) {
      const boxes = layoutTable(scene, stage.style).map((placement) => ({ placement, box: projectTile(placement.isFloating ? stage.hand : stage.table, placement.pose) }));
      const mine = boxes.filter(({ placement }) => placement.isFloating);
      for (const { placement, box } of mine) {
        expect(box.left, placement.key).toBeGreaterThanOrEqual(insets.left);
        expect(box.left + box.width, placement.key).toBeLessThanOrEqual(width - insets.right);
        expect(box.top + box.height, placement.key).toBeLessThanOrEqual(height - insets.bottom);
        if (placement.zone === "hand") expect(box.width, placement.key).toBeGreaterThanOrEqual(44);
      }
      const row = mine.filter(({ placement }) => placement.zone === "hand").at(-1)!.box;
      for (const { placement, box } of mine) {
        if (placement.zone === "meld") expect(box.left, placement.key).toBeGreaterThan(row.left + row.width - 3);
      }
      for (const { placement, box } of boxes) {
        if (placement.zone !== "river") continue;
        expect(box.top, placement.key).toBeGreaterThan(insets.top);
        expect(box.top + box.height, placement.key).toBeLessThanOrEqual(stage.handTop + 1);
      }
    }
  });

  it.each(PHONES)("%s: 解説を開くと、4人の河がすべて窓の左に見え、手牌は動かない", (_, width, height, insets) => {
    const covered = 300;
    const [closed, open] = [createCompactStage(width, height, insets, 0), createCompactStage(width, height, insets, covered)];
    expect(open.hand).toEqual(closed.hand);
    for (const placement of layoutTable(DEMO_CASES.long!.scene, open.style)) {
      if (placement.zone !== "river") continue;
      const { left, width: tileWidth } = projectTile(open.table, placement.pose);
      expect(left, placement.key).toBeGreaterThan(insets.left);
      expect(left + tileWidth, placement.key).toBeLessThan(width - insets.right - covered);
    }
  });
});

describe("doraIndicators", () => {
  it("めくった順に返す", () => {
    expect(doraIndicators(DEMO_CASES.kans!.scene.wall)).toEqual(["3z", "0m", "7s", "5z", "1m"]);
    expect(doraIndicators(DEMO_CASES.opening!.scene.wall)).toEqual(["4p"]);
  });
});

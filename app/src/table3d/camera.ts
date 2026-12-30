import type { ScreenBox } from "../table/types.ts";
import { TILE_DEPTH, TILE_HEIGHT, TILE_WIDTH } from "./layout.ts";
import { add, lookAt, multiply, perspective, type Pose, poseMatrix, transform, type Mat4, type Vec3 } from "./math.ts";

export type Camera = { viewProjection: Mat4; eye: Vec3; width: number; height: number };

const PITCH = (57 * Math.PI) / 180;
const DISTANCE = 38.4;
const TARGET: Vec3 = [0, 0, 0.7];
const HALF_FOV_TAN = Math.tan((14.6 * Math.PI) / 180);

export function createCamera(width: number, height: number): Camera {
  const eye = add(TARGET, [0, Math.sin(PITCH) * DISTANCE, Math.cos(PITCH) * DISTANCE]);
  const aspect = width / height;
  // 16:9より縦長の窓では、左右が切れないよう視野を広げる
  const halfTan = HALF_FOV_TAN * Math.max(1, 16 / 9 / aspect);
  return {
    viewProjection: multiply(perspective(halfTan, aspect, 10, 90), lookAt(eye, TARGET, [0, 1, 0])),
    eye,
    width,
    height,
  };
}

export function project({ viewProjection: m, width, height }: Camera, point: Vec3): { x: number; y: number } {
  const [x, y] = transform(m, point);
  const w = m[3]! * point[0] + m[7]! * point[1] + m[11]! * point[2] + m[15]!;
  return { x: ((x / w) * 0.5 + 0.5) * width, y: (0.5 - (y / w) * 0.5) * height };
}

export function projectTile(camera: Camera, pose: Pose): ScreenBox {
  const model = poseMatrix(pose);
  const points = [-1, 1].flatMap((x) =>
    [-1, 1].flatMap((y) =>
      [-1, 1].map((z) =>
        project(camera, transform(model, [(x * TILE_WIDTH) / 2, (y * TILE_DEPTH) / 2, (z * TILE_HEIGHT) / 2])),
      ),
    ),
  );
  const left = Math.min(...points.map((p) => p.x));
  const top = Math.min(...points.map((p) => p.y));
  return {
    left,
    top,
    width: Math.max(...points.map((p) => p.x)) - left,
    height: Math.max(...points.map((p) => p.y)) - top,
  };
}

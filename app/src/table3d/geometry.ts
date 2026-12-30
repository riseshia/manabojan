import { normalize, type Vec3 } from "./math.ts";

export type Geometry = { positions: number[]; normals: number[]; indices: number[]; half: Vec3 };

const CORNER_SEGMENTS = 4;

export function roundedBox(half: Vec3, radius: number): Geometry {
  const positions: number[] = [];
  const normals: number[] = [];
  const indices: number[] = [];
  // 頂点は角の丸みに集め、平面部は一枚で済ませる
  const stops = (size: number) => {
    const angles = Array.from({ length: CORNER_SEGMENTS + 1 }, (_, i) => Math.tan(((i / CORNER_SEGMENTS) * Math.PI) / 4));
    return [
      ...angles.toReversed().map((slope) => ({ core: radius - size, slope: -slope })),
      ...angles.map((slope) => ({ core: size - radius, slope })),
    ];
  };
  for (let axis = 0; axis < 3; axis++) {
    const u = (axis + 1) % 3;
    const v = (axis + 2) % 3;
    const columns = stops(half[u]!);
    const rows = stops(half[v]!);
    const count = columns.length;
    for (const sign of [-1, 1]) {
      const start = positions.length / 3;
      for (const row of rows) {
        for (const column of columns) {
          const direction: [number, number, number] = [0, 0, 0];
          const core: [number, number, number] = [0, 0, 0];
          direction[axis] = sign;
          direction[u] = column.slope;
          direction[v] = row.slope;
          core[axis] = sign * (half[axis]! - radius);
          core[u] = column.core;
          core[v] = row.core;
          const normal = normalize(direction);
          normals.push(...normal);
          positions.push(...core.map((value, i) => value + normal[i]! * radius));
        }
      }
      for (let j = 0; j < count - 1; j++) {
        for (let i = 0; i < count - 1; i++) {
          const a = start + j * count + i;
          const [b, c, d] = [a + 1, a + count + 1, a + count];
          indices.push(...(sign > 0 ? [a, b, c, a, c, d] : [a, c, b, a, d, c]));
        }
      }
    }
  }
  return { positions, normals, indices, half };
}

export const QUAD: Geometry = {
  positions: [-1, 0, -1, 1, 0, -1, 1, 0, 1, -1, 0, 1],
  normals: [0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0],
  indices: [0, 2, 1, 0, 3, 2],
  half: [1, 0, 1],
};

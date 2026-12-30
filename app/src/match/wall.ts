import type { TileFace } from "@contract";

export function shuffledWall(random: () => number): TileFace[] {
  const wall = Array.from({ length: 136 }, (_, i) => {
    const n = (Math.floor(i / 4) % 9) + 1;
    return (n === 5 && i % 4 === 0 && i < 108 ? 0 : n) + "mpsz"[Math.floor(i / 36)]!;
  });
  for (let i = 135; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [wall[i], wall[j]] = [wall[j]!, wall[i]!];
  }
  return wall;
}

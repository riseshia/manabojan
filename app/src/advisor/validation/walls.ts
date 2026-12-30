import type { TileFace } from "@contract";

export function shuffledWall(random: () => number): TileFace[] {
  const wall = Array.from({ length: 136 }, (_, index): TileFace => {
    const rank = (Math.floor(index / 4) % 9) + 1;
    const isRedFive = rank === 5 && index % 4 === 0 && index < 108;
    return `${isRedFive ? 0 : rank}${"mpsz"[Math.floor(index / 36)]}`;
  });
  for (let i = wall.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [wall[i], wall[j]] = [wall[j]!, wall[i]!];
  }
  return wall;
}

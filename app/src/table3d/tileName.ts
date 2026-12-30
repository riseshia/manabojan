import type { TileFace } from "@contract";

const HONORS = ["東", "南", "西", "北", "白", "發", "中"];
const SUITS: Record<string, string> = { m: "萬", p: "筒", s: "索" };

export function tileName(face: TileFace): string {
  const number = Number(face[0]);
  const suit = SUITS[face[1]!];
  if (!suit) return HONORS[number - 1]!;
  return number === 0 ? `赤5${suit}` : `${number}${suit}`;
}

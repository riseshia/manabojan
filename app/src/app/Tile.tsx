import { tileImageUrl } from "../table3d/tileImages";
const NUMBERS = ["アカウー", "イー", "リャン", "サン", "スー", "ウー", "ロー", "チー", "パー", "キュー"];

export function tileName(face: string) {
  const n = Number(face[0]),
    suit = "mpsz".indexOf(face[1]!);
  if (suit === 3)
    return [
      "東南西北白發中"[n - 1]!,
      ["トン", "ナン", "シャー", "ペー", "ハク", "ハツ", "チュン"][n - 1]!,
    ] as const;
  return [(n ? String(n) : "赤5") + "萬筒索"[suit], NUMBERS[n]! + ["ワン", "ピン", "ソー"][suit]] as const;
}
export function faceOf(kind: number) {
  return String((kind % 9) + 1) + "mpsz"[Math.floor(kind / 9)];
}
export function term(text: string, reading?: string) {
  return reading ? (
    <ruby>
      {text}
      <rt>{reading}</rt>
    </ruby>
  ) : (
    text
  );
}
export function TileFaceImage({ face }: { face: string }) {
  return <i className="ui-tile" role="img" aria-label={tileName(face)[0]} style={{ backgroundImage: `url("${tileImageUrl(face)}")` }} />;
}

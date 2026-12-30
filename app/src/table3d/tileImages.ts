import type { TileFace } from "@contract";

const HONORS = ["Ton", "Nan", "Shaa", "Pei", "Haku", "Hatsu", "Chun"];
const SUITS: Record<string, string> = { m: "Man", p: "Pin", s: "Sou" };

export const ALL_FACES: TileFace[] = [
  ...["m", "p", "s"].flatMap((suit) => Array.from({ length: 10 }, (_, number) => `${number}${suit}`)),
  ...HONORS.map((_, index) => `${index + 1}z`),
];

export function tileImageUrl(face: TileFace): string {
  const number = Number(face[0]);
  const suit = SUITS[face[1]!];
  const name = suit ? (number === 0 ? `${suit}5-Dora` : `${suit}${number}`) : HONORS[number - 1];
  return `${import.meta.env.BASE_URL}tiles/${name}.svg`;
}

function loadImage(url: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error(`牌の画像を読み込めません: ${url}`));
    image.src = url;
  });
}

export const loadTileImages = () => Promise.all(ALL_FACES.map((face) => loadImage(tileImageUrl(face))));

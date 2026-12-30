import type { TileFace } from "@contract";

const HONORS = ["Ton", "Nan", "Shaa", "Pei", "Haku", "Hatsu", "Chun"];
const RETRY_WAITS_MS = [300, 1000, 3000];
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

/** 1枚でも欠けると卓を出せない。通信が途切れただけなら、間をおけば読める */
async function loadWithRetry(url: string): Promise<HTMLImageElement> {
  for (const wait of RETRY_WAITS_MS) {
    const image = await loadImage(url).catch(() => null);
    if (image) return image;
    await new Promise((resolve) => setTimeout(resolve, wait));
  }
  return loadImage(url);
}

const loaded = new Map<string, HTMLImageElement>();

/** 読めた画像は持っておく。やり直すときは欠けた牌だけを読み、描画が失われたあとは通信なしで描き直せる */
export const loadTileImages = () =>
  Promise.all(
    ALL_FACES.map(async (face) => {
      const url = tileImageUrl(face);
      const image = loaded.get(url) ?? (await loadWithRetry(url));
      loaded.set(url, image);
      return image;
    }),
  );

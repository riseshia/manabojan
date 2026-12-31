import type { TileFace, TileKind } from "@contract";
import { faceOf, isHonor } from "../advisor/tiles";
import { resolveJosa } from "../i18n/josa";
import { DEFAULT_LANG, type Lang } from "../i18n/lang";
import { type TermId, glossaryOf } from "./glossary";
import type { Inline, PlainInline, Unit } from "./types";

type Part = Inline | Inline[] | string | number;

/** 文の型。文字はtextになり、はさんだ部品はそのまま入る */
export function line(strings: TemplateStringsArray, ...parts: Part[]): Inline[] {
  return merge(strings.flatMap((text, index) => {
    const part = parts[index];
    const inlines = part === undefined ? []
      : typeof part === "string" || typeof part === "number" ? [{ t: "text", s: String(part) } as const]
      : Array.isArray(part) ? part : [part];
    return [{ t: "text", s: text } as const, ...inlines];
  }));
}

/** 韓国語の文の型。[은]や[을]のような印を、前の語の終声に合う助詞に変える */
export function koLine(strings: TemplateStringsArray, ...parts: Part[]): Inline[] {
  let before = "";
  return line(strings, ...parts).map((inline) => {
    const resolved: Inline = inline.t === "text" ? { t: "text", s: resolveJosa(inline.s, before) } : inline;
    before += rubyOf(resolved, "ko").text;
    return resolved;
  });
}

/** 隣り合うtextを一つにまとめ、空のものを除く */
function merge(inlines: Inline[]): Inline[] {
  const merged: Inline[] = [];
  for (const inline of inlines) {
    const last = merged.at(-1);
    if (inline.t !== "text") merged.push(inline);
    else if (last?.t === "text") merged[merged.length - 1] = { t: "text", s: last.s + inline.s };
    else if (inline.s !== "") merged.push(inline);
  }
  return merged;
}

export const tile = (face: TileFace): PlainInline => ({ t: "tile", face });
export const tiles = (faces: TileFace[]): Inline => ({ t: "tiles", faces });
export const term = (id: TermId, as?: PlainInline): Inline => ({ t: "term", id, ...(as && { as }) });
export const num = (value: number, unit: Unit): Inline => ({ t: "num", value, unit });

export function join(items: Inline[][], separator: string): Inline[] {
  return merge(items.flatMap((item, index) => (index === 0 ? item : [{ t: "text", s: separator } as const, ...item])));
}

type TileNames = { suits: readonly [string, string, string]; honors: readonly string[]; red: string; dot: string; comma: string };
const TILE_NAMES: Record<Lang, TileNames> = {
  ja: { suits: ["萬", "筒", "索"], honors: ["東", "南", "西", "北", "白", "發", "中"], red: "赤", dot: "・", comma: "、" },
  ko: { suits: ["만", "통", "삭"], honors: ["동", "남", "서", "북", "백", "발", "중"], red: "적", dot: "·", comma: ", " },
};
type TileReadings = { ranks: readonly string[]; suits: readonly string[]; honors: readonly string[]; red: string };
/** 韓国語の画面では、日本語の音をハングルで書く。長音は書かない */
const TILE_READINGS: Record<Lang, TileReadings> = {
  ja: {
    ranks: ["イー", "リャン", "サン", "スー", "ウー", "ロー", "チー", "パー", "キュー"],
    suits: ["ワン", "ピン", "ソー"], honors: ["トン", "ナン", "シャー", "ペー", "ハク", "ハツ", "チュン"], red: "アカ",
  },
  ko: {
    ranks: ["이", "량", "산", "스", "우", "로", "치", "파", "큐"],
    suits: ["완", "핀", "소"], honors: ["톤", "난", "샤", "페", "하쿠", "하츠", "춘"], red: "아카",
  },
};
/** 1から9までの数字を麻雀で読む音 */
export const rankReading = (rank: number, lang: Lang): string => TILE_READINGS[lang].ranks[rank - 1]!;

/** 単位は、日本語の表記を名前に使う。画面に出すときに、言語に合う文字に変える */
const UNIT_NAMES: Record<Lang, Record<Unit, string>> = {
  ja: { 枚: "枚", 種: "種", 点: "点", 翻: "翻", 符: "符", 通り: "通り", 巡: "巡", 着: "着" },
  ko: { 枚: "장", 種: "종", 点: "점", 翻: "판", 符: "부", 通り: "가지", 巡: "순", 着: "위" },
};

/** 6・9萬、5・8索。1種類だけなら牌の名前の部品になり、読みが付く */
export function kindList(kinds: readonly TileKind[], lang: Lang = DEFAULT_LANG): Inline[] {
  const { suits, dot, comma } = TILE_NAMES[lang];
  const groups = suits.flatMap((name, suit): Inline[][] => {
    const inSuit = kinds.filter((kind) => Math.floor(kind / 9) === suit);
    if (inSuit.length === 0) return [];
    if (inSuit.length === 1) return [[tile(faceOf(inSuit[0]!))]];
    return [line`${inSuit.map((kind) => (kind % 9) + 1).join(dot)}${name}`];
  });
  return join([...groups, ...kinds.filter(isHonor).map((kind) => [tile(faceOf(kind))])], comma);
}

/** 断片の文字と読み。韓国語は、本文がもう日本語の音なら読みを付けない */
type Ruby = { text: string; reading: string | null };

export function tileText(face: TileFace, lang: Lang = DEFAULT_LANG): Ruby {
  const { suits, honors, red } = TILE_NAMES[lang];
  const suit = "mpsz".indexOf(face[1]!);
  const rank = (Number(face[0]) || 5) - 1;
  const isRed = face[0] === "0";
  const text = suit === 3 ? honors[rank]! : `${isRed ? red : ""}${rank + 1}${suits[suit]}`;
  const readings = TILE_READINGS[lang];
  return { text, reading: suit === 3 ? readings.honors[rank]! : `${isRed ? readings.red : ""}${readings.ranks[rank]}${readings.suits[suit]}` };
}

/** 単位の読み。3翻からは言い方が人によって違うので付けない */
export function numberReading(value: number, unit: Unit): string | null {
  if (unit !== "翻") return null;
  return value === 1 ? "イーハン" : value === 2 ? "リャンハン" : null;
}

/** 韓国語の点数は、四桁から三桁ごとに区切る */
export const withCommas = (value: number) => String(value).replace(/\B(?=(\d{3})+$)/g, ",");

/** 部品一つの表記と読み。画面のrubyとテストで一緒に使う */
export function rubyOf(inline: Inline, lang: Lang = DEFAULT_LANG): Ruby {
  switch (inline.t) {
    case "text":
      return { text: inline.s, reading: null };
    case "tile":
      return tileText(inline.face, lang);
    case "tiles": {
      const suit = TILE_NAMES[lang].suits["mpsz".indexOf(inline.faces[0]![1]!)];
      const text = suit === undefined
        ? inline.faces.map((face) => tileText(face, lang).text).join("")
        : `${inline.faces.map((face) => Number(face[0]) || 5).join("")}${suit}`;
      return { text, reading: null };
    }
    case "term":
      return inline.as ? rubyOf(inline.as, lang) : glossaryOf(lang)[inline.id];
    case "num":
      return {
        text: `${lang === "ko" ? withCommas(inline.value) : inline.value}${UNIT_NAMES[lang][inline.unit]}`,
        reading: lang === "ja" ? numberReading(inline.value, inline.unit) : null,
      };
  }
}

export function plainText(inlines: Inline[], lang: Lang = DEFAULT_LANG): string {
  return inlines.map((inline) => rubyOf(inline, lang).text).join("");
}

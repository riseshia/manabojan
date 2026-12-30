import { useSyncExternalStore } from "react";

/** 指が主な操作の端末。マウスもある触れるノートPCは、主な操作がマウスなので当てはまらない */
const TOUCH_QUERY = "(pointer: coarse)";
// PCの配置は高さ560pxで本文が14pxになる。それより小さいと読めないので、専用の配置にする
const COMPACT_QUERY = "(pointer: coarse) and (max-height: 559px), (pointer: coarse) and (max-width: 559px)";
// Safariの道具バーが出ている間の高さ。解説とボタンを縦に積むと読めないので、横に並べる
const PORTRAIT_QUERY = "(pointer: coarse) and (max-width: 559px) and (orientation: portrait)";
const LOW_QUERY = "(pointer: coarse) and (max-height: 379px) and (min-width: 720px)";
const COMPACT_UNIT = 0.8;

function createMediaHook(query: string) {
  const subscribe = (onChange: () => void) => {
    const media = matchMedia(query);
    media.addEventListener("change", onChange);
    return () => media.removeEventListener("change", onChange);
  };
  return () => useSyncExternalStore(subscribe, () => matchMedia(query).matches);
}

export const useIsTouch = createMediaHook(TOUCH_QUERY);
/** スマホの大きさ */
export const useIsCompact = createMediaHook(COMPACT_QUERY);

/** スマホのうち、高さが足りない画面。CSSの同じ条件と対になる */
export const useIsLow = createMediaHook(LOW_QUERY);

/** 縦に持ったスマホ */
export const useIsPortrait = createMediaHook(PORTRAIT_QUERY);

/** CSSがスマホの大きさを.is-compactで、縦向きを.is-portraitで見分けられるようにする */
export function markCompact() {
  for (const [name, query] of [["is-compact", COMPACT_QUERY], ["is-portrait", PORTRAIT_QUERY]] as const) {
    const media = matchMedia(query);
    const mark = () => document.documentElement.classList.toggle(name, media.matches);
    mark();
    media.addEventListener("change", mark);
  }
}

/** CSSの--uと同じ、画面の単位の長さ（px） */
export const uiUnit = (width: number, height: number) =>
  matchMedia(COMPACT_QUERY).matches ? COMPACT_UNIT : Math.min(width / 1280, height / 720);

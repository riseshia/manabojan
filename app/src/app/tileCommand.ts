import type { TableIntent } from "../table/types";

type TileIntent = Extract<TableIntent, { kind: "click" | "select" | "pick" | "flick" }>;
type State = {
  isPast: boolean;
  isOpen: boolean;
  /** 指が主な操作の端末。解説を開いている間は「切る」ボタンが出るので、二度目のタップでは切らない */
  isTouch: boolean;
  /** 解説に出ている牌 */
  shownKey: string | null;
  /** 矢印キーか指で選んだ牌 */
  pickedKey: string | null;
};

/** 牌への操作で何をするか。マウスは一度で切り、指は選んでから切る。どちらも使える端末があるので、端末ではなく操作で分ける */
export function tileCommand({ kind, key }: TileIntent, { isPast, isOpen, isTouch, shownKey, pickedKey }: State): "discard" | "select" | "show" {
  if (isPast) return "show";
  if (kind === "click") return "discard";
  if (kind === "pick") return isOpen ? "show" : "select";
  if (isOpen && isTouch) return kind === "flick" && shownKey === key ? "discard" : "show";
  if (pickedKey === key) return "discard";
  return isOpen ? "show" : "select";
}

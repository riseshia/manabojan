import { expect, test } from "vitest";
import { tileCommand } from "./tileCommand";

const state = { isPast: false, isOpen: false, isTouch: false, shownKey: null, pickedKey: null };

test("マウスは一度のクリックで切る。解説を開いていても、別の牌を選んでいても同じ", () => {
  for (const isOpen of [false, true]) {
    for (const pickedKey of [null, "a", "b"]) expect(tileCommand({ kind: "click", key: "a" }, { ...state, isOpen, pickedKey })).toBe("discard");
  }
});

test("振り返りでは、どの操作でも牌を見るだけにする", () => {
  for (const kind of ["click", "select", "pick", "flick"] as const) {
    expect(tileCommand({ kind, key: "a" }, { ...state, isPast: true, isOpen: true, shownKey: "a", pickedKey: "a" })).toBe("show");
  }
});

test("指は一度目で選び、同じ牌の二度目で切る。滑らせただけでは切らない", () => {
  const tap = { kind: "select", key: "a" } as const;
  expect(tileCommand(tap, state)).toBe("select");
  expect(tileCommand(tap, { ...state, pickedKey: "b" })).toBe("select");
  expect(tileCommand(tap, { ...state, pickedKey: "a" })).toBe("discard");
  expect(tileCommand({ kind: "pick", key: "a" }, { ...state, pickedKey: "a" })).toBe("select");
  expect(tileCommand({ kind: "pick", key: "a" }, { ...state, isOpen: true, pickedKey: "a" })).toBe("show");
});

test("スマホで解説を開いている間は、タップでは見るだけで、見ている牌を払うと切る", () => {
  const open = { ...state, isOpen: true, isTouch: true, shownKey: "a" };
  expect(tileCommand({ kind: "select", key: "a" }, open)).toBe("show");
  expect(tileCommand({ kind: "flick", key: "a" }, open)).toBe("discard");
  expect(tileCommand({ kind: "flick", key: "b" }, open)).toBe("show");
});

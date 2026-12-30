import { useEffect, useRef, useState, type PointerEvent } from "react";

const HOLD_MS = 400;
/** これより動いたら、押しただけとはみなさない */
const SLOP = 10;
const SWIPE_DISTANCE = 26;
const CLICK_AFTER_TOUCH_MS = 700;
/** 押したボタンが別のボタンに入れ替わると、遅れて来るクリックはそちらに届く。だから全体で一つだけ持つ */
let releasedAt = -Infinity;

/** ブラウザーが指を離したあとに送ってくるクリックか */
export const isClickOfTouch = () => performance.now() - releasedAt < CLICK_AFTER_TOUCH_MS;

export type Press = {
  /** その場で離した、または上へ払った */
  onTap: (at: { x: number; y: number }, pressedAt: number, isSwipe: boolean) => void;
  /** 長く押してから、その場か上で離した。渡さなければ、ゆっくり押しただけとみなす */
  onHold?: (at: { x: number; y: number }) => void;
  /** 横へ滑らせた。そのまま離しても押したことにならない */
  onSlide?: (x: number) => void;
  isSwipeable?: boolean;
};

type Touch = Pick<globalThis.PointerEvent, "pointerId" | "pointerType" | "isPrimary" | "clientX" | "clientY" | "timeStamp">;
type Active = {
  id: number;
  x: number;
  y: number;
  pressedAt: number;
  /** SLOPを超えて動き始めた時刻 */
  movedAt: number | null;
  isSliding: boolean;
};

/** 指の動きを、押す・払う・長押しに分ける。2本指は、離しても押したことにならない */
export function createPressTracker(getPress: () => Press) {
  let active: Active | null = null;

  function cancel() {
    if (!active) return;
    window.removeEventListener("pointerdown", onAnotherFinger, true);
    active = null;
  }
  function onAnotherFinger(event: Event) {
    if ((event as unknown as Touch).pointerId !== active?.id) cancel();
  }

  return {
    down(touch: Touch) {
      cancel();
      if (!touch.isPrimary) return;
      const { pointerId: id, clientX: x, clientY: y } = touch;
      active = { id, x, y, pressedAt: touch.timeStamp, movedAt: null, isSliding: false };
      window.addEventListener("pointerdown", onAnotherFinger, true);
    },
    move(touch: Touch) {
      if (touch.pointerId !== active?.id) return;
      if (active.movedAt === null) {
        const [across, up] = [Math.abs(touch.clientX - active.x), Math.abs(touch.clientY - active.y)];
        if (Math.hypot(across, up) <= SLOP) return;
        active.movedAt = touch.timeStamp;
        active.isSliding = across > up;
      }
      if (active.isSliding) getPress().onSlide?.(touch.clientX);
    },
    up(touch: Touch) {
      if (touch.pointerType !== "mouse") releasedAt = performance.now();
      if (touch.pointerId !== active?.id) return;
      const { x, y, pressedAt, movedAt, isSliding } = active;
      cancel();
      if (isSliding) return;
      const { isSwipeable, onHold, onTap } = getPress();
      const [across, up] = [Math.abs(touch.clientX - x), y - touch.clientY];
      const isSwipe = isSwipeable === true && up >= SWIPE_DISTANCE && up > across * 2;
      if (movedAt !== null && !isSwipe) return;
      // 描画が重いとタイマーは指より先に鳴るので、実際に触れていた時間で見分ける
      if (onHold && (movedAt ?? touch.timeStamp) - pressedAt >= HOLD_MS) onHold({ x, y });
      else onTap({ x, y }, pressedAt, isSwipe);
    },
    cancel,
  };
}

/** 指とペンの操作だけを受け持つ。マウスとキーボードは、これまでどおりonClickなどで受ける */
export function usePress(press: Press) {
  const latest = useRef(press);
  latest.current = press;
  const [tracker] = useState(() => createPressTracker(() => latest.current));
  useEffect(() => tracker.cancel, [tracker]);
  return {
    handlers: {
      onPointerDown: (event: PointerEvent) => {
        if (event.pointerType === "mouse") return;
        // 手牌が並び替わって押した要素が消えても、離したことを受け取る
        event.currentTarget.setPointerCapture(event.pointerId);
        tracker.down(event);
      },
      onPointerMove: (event: PointerEvent) => {
        // 描画が遅いと途中の動きがまとめて届く。横へ滑らせてから上げた指を、まっすぐ払ったと取り違えない
        const steps = event.nativeEvent.getCoalescedEvents?.() ?? [];
        for (const step of steps.length > 0 ? steps : [event]) tracker.move(step);
      },
      onPointerUp: tracker.up,
      onPointerCancel: tracker.cancel,
    },
  };
}

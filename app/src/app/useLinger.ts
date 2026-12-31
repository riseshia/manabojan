import { useEffect, useRef, type PointerEvent } from "react";

/** カーソルが離れてから、見ていた解説をしまうまで */
export const LEAVE_DELAY_MS = 1500;
/** カードへ上がる途中でかすめた牌に、止まったとみなすまで */
export const CROSSING_MS = 250;
const TRAIL_MS = 120;
const MIN_RISE = 3;
/** 横へ動いた量に対して、これより上へ動いていればカードへ向かっている */
const RISE_RATIO = 0.4;

type Trace = Pick<PointerEvent, "clientX" | "clientY" | "timeStamp">;

/** PCのカードは手牌の右上にあるので、動いている向きの先にカードがあるかでも見る。まっすぐ上にあるスマホのカードは、上への動きだけで足りる */
function isHeadingToCard({ clientX, clientY }: Trace, across: number, rise: number) {
  const card = document.querySelector(".card")?.getBoundingClientRect();
  if (!card || across <= 0) return false;
  const heightAt = (x: number) => clientY - ((x - clientX) / across) * rise;
  return heightAt(card.right) < card.bottom && heightAt(Math.max(card.left, clientX)) > card.top;
}

/** カーソルを牌からカードへ運ぶ間、見ていた解説を残す。待っている切り替えは一つだけ持つ */
export function useLinger() {
  const waiting = useRef<{ timer: number; change: () => void; delay: number } | null>(null);
  const trail = useRef<Trace[]>([]);

  function cancel() {
    clearTimeout(waiting.current?.timer);
    waiting.current = null;
  }
  function changeLater(change: () => void, delay: number) {
    cancel();
    const timer = window.setTimeout(() => {
      waiting.current = null;
      change();
    }, delay);
    waiting.current = { timer, change, delay };
  }
  function isRising() {
    const [first, last] = [trail.current[0], trail.current.at(-1)];
    if (!first || !last) return false;
    const rise = first.clientY - last.clientY;
    const across = last.clientX - first.clientX;
    return rise > MIN_RISE && (rise > Math.abs(across) * RISE_RATIO || isHeadingToCard(last, across, rise));
  }
  function track({ clientX, clientY, timeStamp }: Trace) {
    const recent = trail.current.filter((each) => timeStamp - each.timeStamp < TRAIL_MS);
    // 描画が重いと合図の間隔が開くので、直前の一点は古くても残す
    trail.current = [...(recent.length > 0 ? recent : trail.current.slice(-1)), { clientX, clientY, timeStamp }];
    if (waiting.current && isRising()) changeLater(waiting.current.change, waiting.current.delay);
  }
  useEffect(() => cancel, []);

  return { track, isRising, changeLater, cancel, isWaiting: () => waiting.current !== null };
}

import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { createPressTracker, isClickOfTouch } from "./press";

const log: string[] = [];
const press = {
  isSwipeable: true,
  onTap: () => log.push("tap"),
  onHold: (x: number) => log.push(`hold ${x}`),
  onHoldMove: (x: number) => log.push(`move ${x}`),
  onHoldEnd: () => log.push("end"),
};
const finger = (clientX: number, clientY: number, pointerId = 1) => ({ pointerId, pointerType: "touch" as const, isPrimary: pointerId === 1, clientX, clientY, timeStamp: performance.now() });

beforeEach(() => {
  log.length = 0;
  vi.useFakeTimers();
  vi.stubGlobal("window", new EventTarget());
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

it("その場で離すと、一度だけ押したことになる", () => {
  const tracker = createPressTracker(() => press);
  tracker.down(finger(100, 100));
  tracker.move(finger(104, 97));
  tracker.up(finger(104, 97));
  vi.advanceTimersByTime(1000);
  expect(log).toEqual(["tap"]);
});

it("上へ払うと押したことになり、横や下へ滑ったときは何もしない", () => {
  const tracker = createPressTracker(() => press);
  const drag = (x: number, y: number) => {
    tracker.down(finger(100, 100));
    tracker.move(finger(x, y));
    tracker.up(finger(x, y));
    return log.splice(0);
  };
  expect(drag(105, 60)).toEqual(["tap"]);
  expect(drag(150, 95)).toEqual([]);
  expect(drag(150, 60)).toEqual([]);
  // 斜め
  expect(drag(130, 60)).toEqual([]);
  expect(drag(100, 140)).toEqual([]);
  // 払うには短い
  expect(drag(100, 82)).toEqual([]);
});

it("長押しは、動かしても離しても、押したことにならない", () => {
  const tracker = createPressTracker(() => press);
  tracker.down(finger(100, 100));
  vi.advanceTimersByTime(500);
  tracker.move(finger(150, 100));
  tracker.move(finger(150, 20));
  tracker.up(finger(150, 20));
  expect(log).toEqual(["hold 100", "move 150", "move 150", "end"]);
});

it("指の動きが遅れて届いても、短く押したなら長押しにしない", () => {
  const tracker = createPressTracker(() => press);
  const [down, moved, up] = [finger(100, 100), finger(102, 60), finger(102, 60)];
  tracker.down(down);
  vi.advanceTimersByTime(500);
  tracker.up({ ...down, timeStamp: down.timeStamp + 30 });
  expect(log.splice(0)).toEqual(["hold 100", "end", "tap"]);

  tracker.down({ ...down, timeStamp: 1000 });
  vi.advanceTimersByTime(500);
  tracker.move({ ...moved, timeStamp: 1050 });
  // 払ったあと指を止めていても、長押しには戻らない
  vi.advanceTimersByTime(500);
  tracker.up({ ...up, timeStamp: 1600 });
  expect(log).toEqual(["hold 100", "end", "tap"]);
});

it("横へ滑らせると指の下が伝わり、離しても、そこから払っても、押したことにならない", () => {
  const tracker = createPressTracker(() => ({ ...press, onSlide: (x) => log.push(`slide ${x}`) }));
  tracker.down(finger(100, 100));
  tracker.move(finger(130, 102));
  vi.advanceTimersByTime(1000);
  tracker.move(finger(160, 40));
  tracker.up(finger(160, 40));
  expect(log).toEqual(["slide 130", "slide 160"]);
});

it("2本目の指が触れると、どちらを離しても押したことにならない", () => {
  const tracker = createPressTracker(() => press);
  const touchAnother = () => window.dispatchEvent(Object.assign(new Event("pointerdown"), { pointerId: 2 }));
  tracker.down(finger(100, 100));
  touchAnother();
  tracker.up(finger(100, 100));
  expect(log).toEqual([]);

  tracker.down(finger(100, 100));
  vi.advanceTimersByTime(500);
  touchAnother();
  tracker.up(finger(100, 100));
  expect(log).toEqual(["hold 100", "end"]);

  tracker.down(finger(300, 100, 2));
  tracker.up(finger(300, 100, 2));
  expect(log).toHaveLength(2);
});

it("システムに操作を取られたら、なかったことにする", () => {
  const tracker = createPressTracker(() => press);
  tracker.down(finger(100, 100));
  tracker.cancel();
  tracker.up(finger(100, 100));
  vi.advanceTimersByTime(1000);
  expect(log).toEqual([]);
});

it("指を離した直後のクリックは、入れ替わったボタンに届いても指のものと分かる", () => {
  const tracker = createPressTracker(() => press);
  tracker.down(finger(100, 100));
  tracker.up(finger(100, 100));
  expect(isClickOfTouch()).toBe(true);
  vi.advanceTimersByTime(1000);
  expect(isClickOfTouch()).toBe(false);
});

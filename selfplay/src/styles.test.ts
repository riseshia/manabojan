import assert from "node:assert/strict";
import { test } from "node:test";
import { core } from "../../bakeoff/claude/index.ts";
import { createRandom, shuffle } from "../../bakeoff/claude/testing/random.ts";
import { FULL_SET, countKinds } from "../../bakeoff/claude/tiles.ts";
import type { Meld, PlayerView } from "../../bakeoff/contract/types.ts";
import { core as fastCore } from "./styles/fastCore.ts";
import type { Forecast, Option } from "./styles/engine.ts";
import { type Leaning, lean, styleOf } from "./styles/styles.ts";

test("빠른 샹텐과 유효패는 코어와 같다", () => {
  const random = createRandom(9);
  const open = (tile: string): Meld => ({ type: "pon", tiles: [tile, tile, tile], calledTile: tile, from: 0, seq: 0 });
  for (let i = 0; i < 600; i++) {
    // 한두 색으로 몰린 손과 운 손도 나오게 한다.
    const wall = shuffle(random, FULL_SET.filter((tile) => i % 3 === 0 || (i % 3 === 1 ? "mz" : "s").includes(tile[1]!)));
    const meldCount = i % 4 === 3 ? 1 + (i % 3) : 0;
    const melds = ["9p", "8p", "7p"].slice(0, meldCount).map(open);
    const concealed = wall.slice(0, 13 - meldCount * 3);
    const visible = countKinds(wall.slice(20, 40)).map((count, kind) => Math.min(count, 4 - countKinds([...concealed, ...melds.flatMap(({ tiles }) => tiles)])[kind]!));
    const hand = { concealed, melds };
    assert.deepEqual(fastCore.shanten(hand), core.shanten(hand));
    assert.deepEqual(fastCore.shanten({ ...hand, concealed: [...concealed, wall[14]!] }), core.shanten({ ...hand, concealed: [...concealed, wall[14]!] }));
    assert.deepEqual(fastCore.ukeire(hand, visible), core.ukeire(hand, visible));
  }
});

function option(name: string, gap: number, win: number, plan = "build"): Option {
  const forecast: Forecast = { win, dealIn: 0, dealInNow: 0, points: 1000, han: 1, top: 0 };
  return { steps: [{ type: "discard", tile: name, tsumogiri: false, riichi: false }], shanten: 1, plan, gap, forecast: () => forecast };
}
const style = { width: 0.5, prefer: ({ forecast }: Option) => forecast().win };
const view = {} as PlayerView;

test("성향은 폭 안의 후보에서만 고르고, 같으면 엔진의 1위를 따른다", () => {
  const top = option("1m", 0, 0.2);
  const near = option("2m", 0.4, 0.3);
  const far = option("3m", 0.6, 0.9);
  assert.equal(lean([top, near, far], style, view), near);
  assert.equal(lean([top, far], style, view), top);
  assert.equal(lean([top, option("4m", 0.1, 0.2)], style, view), top);
});

test("후로 성향은 화료하기 어려운 손에서 울지 않는다", () => {
  const call = (win: number): Option => ({ ...option("1m", 0.2, win), steps: [{ type: "pon", use: ["5z", "5z"] }] });
  const pass: Option = { ...option("1m", 0, 0.12), steps: [{ type: "pass" }] };
  const [hopeless, hopeful] = [call(0.05), call(0.11)];
  assert.equal(lean([pass, hopeless], styleOf("call") as Leaning, view), pass);
  assert.equal(lean([pass, hopeful], styleOf("call") as Leaning, view), hopeful);
});

test("이름 뒤에 폭을 적으면 폭만 바뀐다", () => {
  const { width, prefer } = styleOf("dama@0.3") as Leaning;
  assert.equal(width, 0.3);
  assert.equal(prefer, (styleOf("dama") as Leaning).prefer);
  assert.throws(() => styleOf("noRiver@1"));
});

test("화료할 수 있으면 성향과 상관없이 엔진을 따른다", () => {
  const win = option("1m", 0, 0.1, "win");
  assert.equal(lean([win, option("2m", 0.1, 0.9)], style, view), win);
});

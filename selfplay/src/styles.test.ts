import assert from "node:assert/strict";
import { test } from "node:test";
import { core } from "../../core/index.ts";
import { createRandom, shuffle } from "../../core/testing/random.ts";
import { FULL_SET, countKinds } from "../../core/tiles.ts";
import type { Meld, PlayerView } from "../../core/contract.ts";
import { core as fastCore } from "./styles/fastCore.ts";
import type { Forecast, Option } from "./styles/engine.ts";
import { type Leaning, lean, styleOf } from "./styles/styles.ts";

test("高速版のシャンテンと有効牌はコアと一致する", () => {
  const random = createRandom(9);
  const open = (tile: string): Meld => ({ type: "pon", tiles: [tile, tile, tile], calledTile: tile, from: 0, seq: 0 });
  for (let i = 0; i < 600; i++) {
    // 一、二色に寄った手と鳴いた手も出るようにする。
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
  return { steps: [{ type: "discard", tile: name, tsumogiri: false, riichi: false }], shanten: 1, ukeire: 10, dealInNow: 0, plan, gap, forecast: () => forecast };
}
const style = { width: 0.5, prefer: ({ forecast }: Option) => forecast().win };
const view = {} as PlayerView;

test("スタイルは幅内の候補からのみ選び、同じならエンジンの1位に従う", () => {
  const top = option("1m", 0, 0.2);
  const near = option("2m", 0.4, 0.3);
  const far = option("3m", 0.6, 0.9);
  assert.equal(lean([top, near, far], style, view), near);
  assert.equal(lean([top, far], style, view), top);
  assert.equal(lean([top, option("4m", 0.1, 0.2)], style, view), top);
});

test("副露スタイルは和了しにくい手では鳴かない", () => {
  const call = (win: number): Option => ({ ...option("1m", 0.2, win), steps: [{ type: "pon", use: ["5z", "5z"] }] });
  const pass: Option = { ...option("1m", 0, 0.12), steps: [{ type: "pass" }] };
  const [hopeless, hopeful] = [call(0.05), call(0.11)];
  assert.equal(lean([pass, hopeless], styleOf("call") as Leaning, view), pass);
  assert.equal(lean([pass, hopeful], styleOf("call") as Leaning, view), hopeful);
});

test("名前の後に幅を書くと幅だけ変わる", () => {
  const { width, prefer } = styleOf("dama@0.3") as Leaning;
  assert.equal(width, 0.3);
  assert.equal(prefer, (styleOf("dama") as Leaning).prefer);
  assert.throws(() => styleOf("noRiver@1"));
});

test("和了できればスタイルに関係なくエンジンに従う", () => {
  const win = option("1m", 0, 0.1, "win");
  assert.equal(lean([win, option("2m", 0.1, 0.9)], style, view), win);
});

test("ゲームの相手は、癖と強さの名前で座らせる", () => {
  assert.equal(styleOf("manyCalls~regular").kind, "opponent");
  assert.throws(() => styleOf("manyCalls~nothing"));
  assert.throws(() => styleOf("manyCalls@1"));
});

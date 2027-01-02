import { expect, test } from "vitest";
import type { Meld, PlayerIndex, PlayerView } from "@contract";
import { createDrafts } from "./candidates";
import { exposureTo } from "./dealIn";
import { BASE_WOBBLE, RIICHI_EXTRA_HAN } from "./constants";
import { createEvaluator } from "./evaluate";
import { createHandGraph } from "./handGraph";
import { advise } from "./index";
import { sightOf } from "./sight";
import { positionView } from "./testing/position";
import { type Candidate, NORMAL_STYLE } from "./types";

const RIVERS: [string, string, string, string] = ["9m1p2z4z8s3m", "1z9s2m8p6m4s", "1p3z9m7z2s5p", "4z1s9p2z8m3p"];

function changeMe(view: PlayerView, change: Partial<PlayerView["players"][number]>): PlayerView {
  const players = view.players.map((each, index) => (index === view.me ? { ...each, ...change } : each)) as PlayerView["players"];
  return { ...view, players };
}

/** リーチのほかに役がない5筒待ちで、7索をツモ切るだけの番 */
function afterRiichi(change: Partial<PlayerView>, double = false): PlayerView {
  const view = positionView({ rivers: RIVERS, me: "東", dora: "1s", hand: "123m789m46p99p345s7s", drawn: "7s" });
  const locked = changeMe(view, { riichi: { status: "accepted", double, ippatsu: false } });
  return { ...locked, ...change, legalActions: [{ type: "discard", tile: "7s", tsumogiri: true, riichi: false }] };
}
const only = (view: PlayerView): Candidate => advise(view)!.candidates[0]!;

test("リーチした手は、残り4枚未満でも1000点未満でも、リーチの1翻で和了できる", () => {
  const normal = only(afterRiichi({}));
  const poor = only(afterRiichi({ scores: [500, 33500, 33000, 33000] }));
  expect(poor.forecast.han).toBeCloseTo(normal.forecast.han!, 5);
  expect(poor.forecast.win).toBeCloseTo(normal.forecast.win, 5);
  const late = only(afterRiichi({ wallCount: 5 }));
  const last = only(afterRiichi({ wallCount: 3 }));
  expect(last.forecast.yaku.find(({ id }) => id === "riichi")?.chance ?? (last.forecast.win === 0 ? 1 : 0)).toBeCloseTo(1, 5);
  expect(late.forecast.yaku.find(({ id }) => id === "riichi")?.chance).toBeCloseTo(1, 5);
});

test("ダブルリーチは2翻と数える", () => {
  const single = only(afterRiichi({}));
  const double = only(afterRiichi({}, true));
  expect(double.forecast.han! - single.forecast.han!).toBeCloseTo(1, 5);
  expect(double.forecast.yaku.map(({ id }) => id)).toContain("doubleRiichi");
});

test("最初の番の宣言は、ダブルリーチの2翻で比べる", () => {
  const at = (rivers: [string, string, string, string]) =>
    advise(positionView({ rivers, me: "東", dora: "1s", hand: "123m789m46p99p345s7z", drawn: "7z" }))!
      .candidates.find(({ id }) => id === "discard:7z:tsumogiri:riichi")!;
  const first = at(["", "", "", ""]);
  expect(first.forecast.yaku.map(({ id }) => id)).toContain("doubleRiichi");
  expect(first.forecast.han! - at(["2z", "3z", "4z", "2z"]).forecast.han!).toBeGreaterThan(0.95);
});

test("見えているドラは、枚数ではなく翻数で数える", () => {
  const view = positionView({ rivers: RIVERS, me: "東", dora: "4m", hand: "123m4567p5678s67z5m" });
  const chi = (tiles: Meld["tiles"]): Meld => ({ type: "chi", tiles, calledTile: tiles[0]!, from: 0, seq: null });
  const lossWith = (tiles: Meld["tiles"], doraIndicators: PlayerView["doraIndicators"]) => {
    const players = view.players.map((each, index) => (index === 1 ? { ...each, melds: [chi(tiles)] } : each)) as PlayerView["players"];
    return exposureTo(sightOf({ ...view, players, doraIndicators }), 1, 10)(13).loss;
  };
  expect(lossWith(["5m", "6m", "7m"], ["4m"])).toBe("open");
  expect(lossWith(["0m", "6m", "7m"], ["4m"])).toBe("openDora");
  expect(lossWith(["5m", "6m", "7m"], ["4m", "4m"])).toBe("openDora");
});

test("同巡フリテンの間は、次のツモまでロンできない分だけ和了率が下がる", () => {
  const base = positionView({ rivers: RIVERS, me: "東", dora: "1s", hand: "234m678m56p88p345s", respondTo: "北" });
  const answering: PlayerView = {
    ...base, respondingTo: { from: 3, tile: "8p", kind: "discard", seq: 23 }, legalActions: [{ type: "pass" }],
  };
  const passed = (temporary: boolean) =>
    only({ ...answering, furiten: { ...base.furiten, temporary } }).forecast.win;
  expect(passed(true)).toBeLessThan(passed(false));
  expect(passed(true)).toBeGreaterThan(passed(false) * 0.6);
});

test("二人に同時に放銃する分は、相手ごとに失点を足す", () => {
  const view = positionView({ rivers: RIVERS, me: "東", dora: "1s", hand: "123m4567p5678s67z5m" });
  const sight = sightOf(view);
  const evaluator = createEvaluator(sight);
  const { input } = createDrafts(sight, createHandGraph(sight, true)).find(({ input: { id } }) => id === "discard:5m:tsumogiri")!;
  const riskTo = (players: PlayerIndex[]) => evaluator.evaluate(
    { ...input, exposures: players.map((player) => ({ player, rate: 0.1, loss: "riichi", cause: null })) },
    { style: NORMAL_STYLE, standing: view, wobble: BASE_WOBBLE, extraWaits: 0 },
  ).risk;
  expect(riskTo([1, 2])).toBeCloseTo(riskTo([1]) + riskTo([2]), 8);
});

test("速さも打点も同じなら安全なほうを1位にし、差が小さいことも伝える", () => {
  const rivers: typeof RIVERS = ["6z4z3s4s2s1s", "6z7z4z3z2z4z", "7z4z8s4s6s2p", "6z3z2m6p3s"];
  const advice = advise(positionView({ rivers, me: "北", dora: "3m", hand: "666899m67p567s55z8s", drawn: "8s" }))!;
  const [first, second] = advice.ranking;
  const forecastOf = (id: string) => advice.candidates.find((each) => each.id === id)!.forecast;
  const [top, rival] = [forecastOf(first!.candidateId), forecastOf(second!.candidateId)];
  expect([first!.rank, second!.rank]).toEqual([1, 2]);
  // 先は引く山を決めて読むので、同じ打点の手でもわずかに揺れる
  expect(Math.abs(top.points! / rival.points! - 1)).toBeLessThan(0.02);
  expect(top.dealInNow).toBeLessThan(rival.dealInNow);
  expect(rival.dealInNow - top.dealInNow).toBeLessThan(0.001);
  expect(advice.discardConfidence).toBe("close");
  expect(advice.lead).toEqual({ rivalId: second!.candidateId, size: "slight", onlySafety: true });
});

test("リーチに付く一発と裏ドラは、平均ではなく翻数ごとの割合で打点に入る", () => {
  expect(RIICHI_EXTRA_HAN.reduce<number>((sum, share) => sum + share, 0)).toBeCloseTo(1, 8);
  // 平均0.55翻を足すと満貫が一度も出ないか、いつも出るかになる。割合で分ければその間になる。
  const { forecast } = advise(positionView({ rivers: RIVERS, me: "東", dora: "5p", hand: "234m678m55p345s67p1z", drawn: "1z" }))!
    .candidates.find(({ id }) => id === "discard:1z:tsumogiri:riichi")!;
  expect(forecast.mangan).toBeGreaterThan(forecast.haneman);
  expect(forecast.haneman).toBeGreaterThan(0);
  expect(forecast.haneman).toBeLessThan(0.7);
});

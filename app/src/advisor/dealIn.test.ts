import { expect, test } from "vitest";
import type { Meld, PlayerIndex, PlayerView } from "@contract";
import { advise } from "./index";
import { exposureTo } from "./dealIn";
import { sightOf } from "./sight";
import { positionView } from "./testing/position";
import { kindOf } from "./tiles";

const RIVERS: [string, string, string, string] = ["9m1p2z4z8s3m", "1z9s2m8p6m4s", "1p3z9m7z2s5p", "4z1s9p2z8m3p"];
const SOUTH = 1;
const base = (rivers = RIVERS) => positionView({ rivers, me: "東", dora: "1s", hand: "123m4567p5678s67z5m" });
const pon = (tile: string): Meld => ({ type: "pon", tiles: [tile, tile, tile], calledTile: tile, from: 0, seq: null });

function withPlayer(view: PlayerView, player: PlayerIndex, change: Partial<PlayerView["players"][number]>): PlayerView {
  const players = view.players.map((each, index) => (index === player ? { ...each, ...change } : each)) as PlayerView["players"];
  return { ...view, players };
}
const rateIn = (view: PlayerView, tile: string, turn = 10) => exposureTo(sightOf(view), SOUTH, turn)(kindOf(tile)).rate;

test("リーチ者には現物、スジ、無スジの順に危なくなり、巡目が進むほど上がる", () => {
  const view = base([RIVERS[0], "1z9s2m8p6m4s*", RIVERS[2], RIVERS[3]]);
  const [genbutsu, suji, musuji] = ["4s", "7s", "5m"].map((tile) => rateIn(view, tile));
  expect(genbutsu).toBe(0);
  expect(suji).toBeGreaterThan(0.01);
  expect(musuji).toBeGreaterThan(suji! * 2);
  expect(rateIn(view, "5m", 15)).toBeGreaterThan(rateIn(view, "5m", 6));
});

test("リーチしていない人は鳴くほど危なく、一度も鳴いていなければほとんど危なくない", () => {
  const view = base();
  const rates = [[], ["7m"], ["7m", "6p"], ["7m", "6p", "3s"]].map((melds) => rateIn(withPlayer(view, SOUTH, { melds: melds.map(pon) }), "5m"));
  expect(rates[0]).toBeLessThan(0.01);
  expect(rates).toEqual([...rates].sort((a, b) => a - b));
  expect(rates[3]).toBeGreaterThan(rates[1]! * 2);
});

test("手が変わっていないあいだに通った牌では放銃しない", () => {
  const opened = withPlayer(base(), SOUTH, { melds: ["7m", "9p"].map(pon) });
  expect(rateIn(opened, "5p")).toBe(0); // 南家が最後に手出ししたあとで、西家が捨てた
  expect(rateIn(opened, "6p")).toBeGreaterThan(0);
  const river = opened.players[2].river.map((tile) => ({ ...tile, seq: tile.seq - 4 }));
  expect(rateIn(withPlayer(opened, 2, { river }), "5p")).toBeGreaterThan(0);
});

test("危険が小さければ理由に出さず、高いときだけ鳴いた人を挙げる", () => {
  const codes = (view: PlayerView) =>
    advise(view)!.candidates.flatMap(({ reasons }) => reasons.filter(({ code }) => code === "OPEN_HAND_DANGER"));
  expect(codes(base())).toEqual([]);
  const late = base([`${RIVERS[0]}2s3s4z9p2p1p8m`, RIVERS[1], RIVERS[2], RIVERS[3]]);
  const opened = withPlayer(late, SOUTH, { melds: [pon("5z"), pon("7m"), pon("9m")] });
  const reasons = codes(opened);
  expect(reasons.length).toBeGreaterThan(0);
  expect(reasons).toContainEqual(expect.objectContaining({ player: SOUTH, melds: 3, side: "con", basis: "estimated", cause: "suit" }));
});

const TWO_RIICHI: [string, string, string, string] = [RIVERS[0], "1z9s2m8p6m4s*", "1p3z9m7z2s5p*", RIVERS[3]];

test("リーチ者が2人でも推奨を出し、誰に安全かが分かれれば伝える", () => {
  const advice = advise(base(TWO_RIICHI))!;
  expect(["clear", "close", "split"]).toContain(advice.discardConfidence);
  expect(advice.limits.map(({ code }) => code)).not.toContain("MULTIPLE_RIICHI");
  const chun = advice.candidates.find(({ id }) => id.startsWith("discard:7z"))!;
  const split = chun.reasons.find(({ code }) => code === "SAFETY_BY_PLAYER");
  expect(split).toMatchObject({ labels: [{ player: 1, label: "honor", melds: 0 }, { player: 2, label: "genbutsu", melds: 0 }] });
  // 1人の現物だという事実だけを取り出して、安全に見せない。
  expect(chun.reasons.map(({ code }) => code)).not.toContain("GENBUTSU");
});

test("複数の人がリーチしたら、1枚の牌で誰かに放銃する確率を数える", () => {
  const nowIn = (rivers: typeof TWO_RIICHI) => advise(base(rivers))!.candidates.find(({ id }) => id.startsWith("discard:5m"))!.forecast.dealInNow;
  const [south, west] = [nowIn([TWO_RIICHI[0], TWO_RIICHI[1], RIVERS[2], RIVERS[3]]), nowIn([TWO_RIICHI[0], RIVERS[1], TWO_RIICHI[2], RIVERS[3]])];
  const both = nowIn(TWO_RIICHI);
  expect(both).toBeGreaterThan(Math.max(south, west));
  expect(both).toBeLessThan(south + west);
});

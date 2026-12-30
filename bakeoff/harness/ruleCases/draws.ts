import { expectEqual, Scene } from "../scene.ts";
import type { WallPlan } from "../tiles.ts";
import { parseTiles } from "../tiles.ts";
import type { RuleCase } from "./ruleCase.ts";
import { CHANTA_14S, TANPIN_36P } from "./ruleCase.ts";

const JUNK_A = "369m39p258s11667z";
const JUNK_B = "147m258p147s1234z";
const JUNK_C = "258m147p147s2345z";
const FIRST_DRAWS = "9m9p9s9m";

/** P1のツモがすべて么九牌の牌山 */
function nagashiPlan(p2: string, positions: readonly number[]): WallPlan {
  const terminals = parseTiles("1111m9999m1111p9999p11s");
  return {
    hands: ["2468m2468p2468s5z", "2468m2468p2468s5z", p2, "357m357p357s2346z"],
    drawsAt: Object.fromEntries(positions.map((position, index) => [position, terminals[index]!])),
    dora: "7z",
  };
}
const P1_TURNS = Array.from({ length: 18 }, (_, turn) => turn * 4 + 1);

export const DRAW_CASES: RuleCase[] = [
  {
    title: "荒牌流局: テンパイ人数による精算",
    unverifiedRule: "ノーテン罰符の合計",
    run(core) {
      const two = new Scene(core, { hands: [JUNK_A, TANPIN_36P, CHANTA_14S, JUNK_B], draws: FIRST_DRAWS, dora: "6z" }, { honba: 1 }).idleToEnd().result();
      expectEqual(two, {
        outcome: { type: "exhaustive", tenpai: [false, true, true, false], nagashi: [] }, deltas: [-1500, 1500, 1500, -1500],
        scores: [23500, 26500, 26500, 23500], deposits: 0, dealerContinues: false, nextHonba: 2,
      }, "二人");
      const one = new Scene(core, { hands: [TANPIN_36P, JUNK_A, JUNK_B, JUNK_C], draws: FIRST_DRAWS, dora: "6z" }).idleToEnd().result();
      expectEqual({ deltas: one.deltas, dealerContinues: one.dealerContinues, nextHonba: one.nextHonba }, {
        deltas: [3000, -1000, -1000, -1000], dealerContinues: true, nextHonba: 1,
      }, "親一人");
    },
  },
  {
    title: "形式テンパイ: 待ち牌を4枚とも手に持っていればノーテン",
    unverifiedRule: "待ち牌を全部持つテンパイ",
    run(core) {
      const scene = new Scene(core, { hands: [JUNK_B, "234567m789p7777z", TANPIN_36P, "369m39p258s11666z"], draws: FIRST_DRAWS, dora: "6z" });
      const { outcome, deltas } = scene.idleToEnd().result();
      expectEqual({ outcome, deltas }, {
        outcome: { type: "exhaustive", tenpai: [false, false, true, false], nagashi: [] }, deltas: [-1000, -1000, 3000, -1000],
      }, "結果");
    },
  },
  {
    title: "流し満貫: ノーテン精算に代わり本場は付かない",
    unverifiedRule: "流し満貫の精算",
    run(core) {
      const scene = new Scene(core, nagashiPlan("357m357p357s2346z", P1_TURNS), { honba: 2, deposits: 1, scores: [24000, 25000, 25000, 25000] });
      const { outcome, deltas, deposits, dealerContinues, nextHonba } = scene.idleToEnd().result();
      expectEqual({ outcome, deltas, deposits, dealerContinues, nextHonba }, {
        outcome: { type: "exhaustive", tenpai: [false, false, false, false], nagashi: [1] },
        deltas: [-4000, 8000, -2000, -2000], deposits: 1, dealerContinues: false, nextHonba: 3,
      }, "結果");
    },
  },
  {
    title: "流し満貫: 捨て牌が一枚でも鳴かれると不成立",
    run(core) {
      // 17打目の9索をP2がポンすると、P1の次のツモは68番に繰り上がる。
      const plan = nagashiPlan("357m357p357s2z99s4z", [...P1_TURNS.slice(0, 16), 68]);
      const scene = new Scene(core, { ...plan, drawsAt: { ...plan.drawsAt, 65: "9s" } }).idle(66);
      scene.act(2, { type: "pon", use: ["9s", "9s"] }).discard(2, "2z").idleToEnd();
      const { outcome } = scene.result();
      const isTerminalRiver = scene.view(0).players[1].river.every(({ tile }) => /^[19]/.test(tile) || tile.endsWith("z"));
      expectEqual({ outcome, isTerminalRiver }, {
        outcome: { type: "exhaustive", tenpai: [false, false, false, false], nagashi: [] }, isTerminalRiver: true,
      }, "結果");
    },
  },
  {
    title: "九種九牌: 第一ツモで9種以上、それまでに鳴きがないとき",
    run(core) {
      const nine = "2345m19m19p19s123z";
      const scene = new Scene(core, { hands: [nine, JUNK_A, "147m258p147s2345z", JUNK_C.replace("5z", "6z")], draws: "6m" }, { honba: 1 });
      const { outcome, deltas, dealerContinues, nextHonba } = scene.act(0, { type: "kyuushu" }).result();
      expectEqual({ outcome, deltas, dealerContinues, nextHonba }, {
        outcome: { type: "abort", reason: "kyuushu" }, deltas: [0, 0, 0, 0], dealerContinues: true, nextHonba: 2,
      }, "結果");
      const eight = new Scene(core, { hands: ["23456m19m19p19s12z", JUNK_A, "147m258p147s2345z", JUNK_C], draws: "6m" });
      expectEqual(eight.can(0, "kyuushu"), false, "8種");
      const called = new Scene(core, { hands: ["369m39p258s15667z", nine, JUNK_C, "147m258p147s1124z"], draws: "9m6m9s6m" });
      called.discard(0, "1z").act(3, { type: "pon", use: ["1z", "1z"] }).discard(3, "2z").idle().passAll();
      expectEqual({ player: called.deciders(), kyuushu: called.can(1, "kyuushu") }, { player: [1], kyuushu: false }, "鳴いた後");
    },
  },
  {
    title: "四風連打: 第一巡に四人が同じ風牌",
    run(core) {
      const scene = new Scene(core, { hands: ["369m39p258s12667z", JUNK_B, "258m147p147s1345z", "147m369p369s1345z"], draws: FIRST_DRAWS });
      for (const player of [0, 1, 2, 3] as const) scene.discard(player, "1z");
      const { outcome, dealerContinues, nextHonba } = scene.passAll().result();
      expectEqual({ outcome, dealerContinues, nextHonba }, { outcome: { type: "abort", reason: "suufonrenda" }, dealerContinues: true, nextHonba: 1 }, "結果");
    },
  },
  {
    title: "四家立直: 四人目の宣言牌が通れば流局",
    unverifiedRule: "四家立直の時点",
    run(core) {
      const scene = new Scene(core, {
        hands: ["123456789m1122z", "123456789p3344z", "123456789s5566z", "234678m234p55p77z"], draws: "8s8m8p9s",
      });
      for (const [player, tile] of [[0, "8s"], [1, "8m"], [2, "8p"], [3, "9s"]] as const) scene.discard(player, tile, { riichi: true, tsumogiri: true });
      expectEqual(scene.passAll().result(), {
        outcome: { type: "abort", reason: "suuchaRiichi" }, deltas: [-1000, -1000, -1000, -1000], scores: [24000, 24000, 24000, 24000],
        deposits: 4, dealerContinues: true, nextHonba: 1,
      }, "結果");
    },
  },
];

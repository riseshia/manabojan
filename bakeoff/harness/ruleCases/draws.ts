import { expectEqual, Scene } from "../scene.ts";
import type { WallPlan } from "../tiles.ts";
import { parseTiles } from "../tiles.ts";
import type { RuleCase } from "./ruleCase.ts";
import { CHANTA_14S, TANPIN_36P } from "./ruleCase.ts";

const JUNK_A = "369m39p258s11667z";
const JUNK_B = "147m258p147s1234z";
const JUNK_C = "258m147p147s2345z";
const FIRST_DRAWS = "9m9p9s9m";

/** P1의 쯔모가 모두 요구패인 패산 */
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
    title: "황패유국: 텐파이한 사람 수에 따른 정산",
    unverifiedRule: "노텐 벌점 합계",
    run(core) {
      const two = new Scene(core, { hands: [JUNK_A, TANPIN_36P, CHANTA_14S, JUNK_B], draws: FIRST_DRAWS, dora: "6z" }, { honba: 1 }).idleToEnd().result();
      expectEqual(two, {
        outcome: { type: "exhaustive", tenpai: [false, true, true, false], nagashi: [] }, deltas: [-1500, 1500, 1500, -1500],
        scores: [23500, 26500, 26500, 23500], deposits: 0, dealerContinues: false, nextHonba: 2,
      }, "두 명");
      const one = new Scene(core, { hands: [TANPIN_36P, JUNK_A, JUNK_B, JUNK_C], draws: FIRST_DRAWS, dora: "6z" }).idleToEnd().result();
      expectEqual({ deltas: one.deltas, dealerContinues: one.dealerContinues, nextHonba: one.nextHonba }, {
        deltas: [3000, -1000, -1000, -1000], dealerContinues: true, nextHonba: 1,
      }, "친 혼자");
    },
  },
  {
    title: "형식텐파이: 대기패 네 장을 모두 손에 들고 있으면 노텐",
    unverifiedRule: "대기패를 다 가진 텐파이",
    run(core) {
      const scene = new Scene(core, { hands: [JUNK_B, "234567m789p7777z", TANPIN_36P, "369m39p258s11666z"], draws: FIRST_DRAWS, dora: "6z" });
      const { outcome, deltas } = scene.idleToEnd().result();
      expectEqual({ outcome, deltas }, {
        outcome: { type: "exhaustive", tenpai: [false, false, true, false], nagashi: [] }, deltas: [-1000, -1000, 3000, -1000],
      }, "결과");
    },
  },
  {
    title: "유국만관: 노텐 정산을 대신하고 본장은 붙지 않음",
    unverifiedRule: "유국만관의 정산",
    run(core) {
      const scene = new Scene(core, nagashiPlan("357m357p357s2346z", P1_TURNS), { honba: 2, deposits: 1, scores: [24000, 25000, 25000, 25000] });
      const { outcome, deltas, deposits, dealerContinues, nextHonba } = scene.idleToEnd().result();
      expectEqual({ outcome, deltas, deposits, dealerContinues, nextHonba }, {
        outcome: { type: "exhaustive", tenpai: [false, false, false, false], nagashi: [1] },
        deltas: [-4000, 8000, -2000, -2000], deposits: 1, dealerContinues: false, nextHonba: 3,
      }, "결과");
    },
  },
  {
    title: "유국만관: 버림패가 하나라도 울려 가면 성립하지 않음",
    run(core) {
      // 17번째 버림인 9삭을 P2가 퐁하면 P1의 다음 쯔모는 68번으로 당겨진다.
      const plan = nagashiPlan("357m357p357s2z99s4z", [...P1_TURNS.slice(0, 16), 68]);
      const scene = new Scene(core, { ...plan, drawsAt: { ...plan.drawsAt, 65: "9s" } }).idle(66);
      scene.act(2, { type: "pon", use: ["9s", "9s"] }).discard(2, "2z").idleToEnd();
      const { outcome } = scene.result();
      const isTerminalRiver = scene.view(0).players[1].river.every(({ tile }) => /^[19]/.test(tile) || tile.endsWith("z"));
      expectEqual({ outcome, isTerminalRiver }, {
        outcome: { type: "exhaustive", tenpai: [false, false, false, false], nagashi: [] }, isTerminalRiver: true,
      }, "결과");
    },
  },
  {
    title: "구종구패: 첫 쯔모에 9종 이상, 그 전에 울기가 없을 때",
    run(core) {
      const nine = "2345m19m19p19s123z";
      const scene = new Scene(core, { hands: [nine, JUNK_A, "147m258p147s2345z", JUNK_C.replace("5z", "6z")], draws: "6m" }, { honba: 1 });
      const { outcome, deltas, dealerContinues, nextHonba } = scene.act(0, { type: "kyuushu" }).result();
      expectEqual({ outcome, deltas, dealerContinues, nextHonba }, {
        outcome: { type: "abort", reason: "kyuushu" }, deltas: [0, 0, 0, 0], dealerContinues: true, nextHonba: 2,
      }, "결과");
      const eight = new Scene(core, { hands: ["23456m19m19p19s12z", JUNK_A, "147m258p147s2345z", JUNK_C], draws: "6m" });
      expectEqual(eight.can(0, "kyuushu"), false, "8종");
      const called = new Scene(core, { hands: ["369m39p258s15667z", nine, JUNK_C, "147m258p147s1124z"], draws: "9m6m9s6m" });
      called.discard(0, "1z").act(3, { type: "pon", use: ["1z", "1z"] }).discard(3, "2z").idle().passAll();
      expectEqual({ player: called.deciders(), kyuushu: called.can(1, "kyuushu") }, { player: [1], kyuushu: false }, "울기 뒤");
    },
  },
  {
    title: "사풍연타: 첫 순에 네 명이 같은 풍패",
    run(core) {
      const scene = new Scene(core, { hands: ["369m39p258s12667z", JUNK_B, "258m147p147s1345z", "147m369p369s1345z"], draws: FIRST_DRAWS });
      for (const player of [0, 1, 2, 3] as const) scene.discard(player, "1z");
      const { outcome, dealerContinues, nextHonba } = scene.passAll().result();
      expectEqual({ outcome, dealerContinues, nextHonba }, { outcome: { type: "abort", reason: "suufonrenda" }, dealerContinues: true, nextHonba: 1 }, "결과");
    },
  },
  {
    title: "사가리치: 네 번째 선언패가 통과하면 유국",
    unverifiedRule: "사가리치 시점",
    run(core) {
      const scene = new Scene(core, {
        hands: ["123456789m1122z", "123456789p3344z", "123456789s5566z", "234678m234p55p77z"], draws: "8s8m8p9s",
      });
      for (const [player, tile] of [[0, "8s"], [1, "8m"], [2, "8p"], [3, "9s"]] as const) scene.discard(player, tile, { riichi: true, tsumogiri: true });
      expectEqual(scene.passAll().result(), {
        outcome: { type: "abort", reason: "suuchaRiichi" }, deltas: [-1000, -1000, -1000, -1000], scores: [24000, 24000, 24000, 24000],
        deposits: 4, dealerContinues: true, nextHonba: 1,
      }, "결과");
    },
  },
];

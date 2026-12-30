import { expectEqual, Scene } from "../scene.ts";
import type { RuleCase } from "./ruleCase.ts";
import { TANPIN_36P, TANPIN_36P_OTHER } from "./ruleCase.ts";

const threeWay = {
  hands: ["369m39p258s11667z", "147m45p369s12345z", "258m33p147s12345z", TANPIN_36P],
  draws: "9m", dora: "9p", ura: "9p",
} satisfies ConstructorParameters<typeof Scene>[1];

const twoRons = {
  hands: ["369m39p258s11667z", TANPIN_36P_OTHER, "147m258p147s1234z", TANPIN_36P],
  draws: "9m", dora: "9p",
} satisfies ConstructorParameters<typeof Scene>[1];

export const RESPONSE_CASES: RuleCase[] = [
  {
    title: "응답: 론이 퐁과 치보다 먼저",
    run(core) {
      const scene = new Scene(core, threeWay).discard(0, "3p");
      expectEqual(scene.deciders(), [1, 2, 3], "응답하는 사람");
      scene.act(1, { type: "chi", use: ["4p", "5p"] }).act(2, { type: "pon", use: ["3p", "3p"] }).act(3, { type: "ron" });
      expectEqual(scene.result().deltas, [-2000, 0, 0, 2000], "점수 변동");
    },
  },
  {
    title: "응답: 퐁이 치보다 먼저",
    unverifiedRule: "치보다 퐁 우선",
    run(core) {
      const scene = new Scene(core, threeWay).discard(0, "3p");
      scene.act(1, { type: "chi", use: ["4p", "5p"] }).act(2, { type: "pon", use: ["3p", "3p"] }).act(3, { type: "pass" });
      expectEqual(scene.deciders(), [2], "차례");
      expectEqual(scene.view(2).hand.melds, [{ type: "pon", tiles: ["3p", "3p", "3p"], calledTile: "3p", from: 0, seq: null }], "후로");
      expectEqual(scene.legal(2).every((action) => action.type === "discard" && !action.tsumogiri && !action.riichi), true, "운 뒤에는 손에서 버리기만");
      expectEqual(scene.view(0).players[0].river.map(({ calledBy }) => calledBy), [2], "불려 간 버림패");
    },
  },
  {
    title: "응답: 모두 넘기면 치가 성립",
    run(core) {
      const scene = new Scene(core, threeWay).discard(0, "3p");
      scene.act(3, { type: "pass" }).act(1, { type: "chi", use: ["4p", "5p"] }).act(2, { type: "pass" });
      expectEqual(scene.deciders(), [1], "차례");
      expectEqual(scene.view(1).hand.melds, [{ type: "chi", tiles: ["3p", "4p", "5p"], calledTile: "3p", from: 0, seq: null }], "후로");
    },
  },
  {
    title: "더블론: 본장과 공탁은 버린 사람의 다음 차례에 가까운 사람",
    run(core) {
      const scene = new Scene(core, twoRons, { honba: 2, deposits: 1, scores: [24000, 25000, 25000, 25000] }).discard(0, "3p");
      scene.act(3, { type: "ron" }).act(1, { type: "ron" });
      const { outcome, deltas, deposits, dealerContinues, nextHonba } = scene.result();
      if (outcome.type !== "win") throw new Error("화료가 아님");
      expectEqual(outcome.wins.map(({ winner, payments }) => ({ winner, payments })), [
        { winner: 1, payments: [-2600, 3600, 0, 0] },
        { winner: 3, payments: [-2000, 0, 0, 2000] },
      ], "화료별 지불");
      expectEqual({ deltas, deposits, dealerContinues, nextHonba }, { deltas: [-4600, 3600, 0, 2000], deposits: 0, dealerContinues: false, nextHonba: 0 }, "결과");
    },
  },
  {
    title: "더블론: 친이 끼면 연장",
    run(core) {
      const scene = new Scene(core, {
        hands: [TANPIN_36P, "369m39p258s11667z", TANPIN_36P_OTHER, "147m258p147s1234z"], draws: "9m9m", dora: "9p",
      }, { honba: 2 }).idle().discard(1, "3p");
      scene.act(0, { type: "ron" }).act(2, { type: "ron" });
      const { deltas, dealerContinues, nextHonba } = scene.result();
      expectEqual({ deltas, dealerContinues, nextHonba }, { deltas: [2900, -5500, 2600, 0], dealerContinues: true, nextHonba: 3 }, "결과");
    },
  },
  {
    title: "산차화: 유국이고 선언한 리치봉은 내지 않음",
    unverifiedRule: "산차화 때 리치봉",
    run(core) {
      const scene = new Scene(core, {
        hands: ["111999m789p112z3p", TANPIN_36P_OTHER, "222678p77s456s45p", TANPIN_36P], draws: "1z", dora: "3z",
      }).discard(0, "3p", { riichi: true });
      for (const player of [2, 1, 3] as const) scene.act(player, { type: "ron" });
      expectEqual(scene.result(), {
        outcome: { type: "abort", reason: "sanchahou" }, deltas: [0, 0, 0, 0], scores: [25000, 25000, 25000, 25000],
        deposits: 0, dealerContinues: true, nextHonba: 1,
      }, "결과");
    },
  },
  {
    title: "창깡: 일발과 겹침",
    run(core) {
      const scene = new Scene(core, {
        hands: ["369m33p258s11667z", "147m369p147s1234z", "147m258p147s1234z", "234567m234s88s4p9p"],
        draws: "9s9s9m9m5p3p", dora: "9p", ura: "9p",
      }).idle().discard(1, "3p");
      scene.act(0, { type: "pon", use: ["3p", "3p"] }).discard(0, "6z").idle(2).discard(3, "9p", { riichi: true }).passAll();
      scene.act(0, { type: "kakan", tile: "3p" });
      expectEqual(scene.legal(3).map(({ type }) => type).sort(), ["pass", "ron"], "가깡 응답");
      // 앞선 버림이 0~4번(3통, 6자, 9만 둘, 선언패 9통)과 첫 9삭이라 가깡은 6번
      const kakan = { type: "kakan", tiles: ["3p", "3p", "3p", "3p"], calledTile: "3p", from: 1, seq: 6 };
      expectEqual(scene.view(3).respondingTo, { from: 0, tile: "3p", kind: "kakan", seq: 6 }, "응답 대상");
      expectEqual(scene.view(1).respondingTo, null, "응답할 것이 없는 사람의 응답 대상");
      expectEqual(scene.view(1).players[0].melds, [kakan], "창깡을 기다리는 후로");
      const { wallCount, players } = scene.view(1);
      expectEqual({ wallCount, ippatsu: players[3].riichi.ippatsu }, { wallCount: 64, ippatsu: true }, "깡이 성립하기 전");
      scene.act(3, { type: "ron" });
      const { outcome, deltas } = scene.result();
      if (outcome.type !== "win") throw new Error("화료가 아님");
      expectEqual(outcome.wins[0]!.value.yaku.map(({ id }) => id).sort(), ["chankan", "ippatsu", "pinfu", "riichi", "tanyao"], "역");
      expectEqual(deltas, [-8000, 0, 0, 8000], "점수 변동");
    },
  },
  {
    title: "안깡에는 국사무쌍도 론할 수 없음",
    run(core) {
      const scene = new Scene(core, {
        hands: ["2358m258p258s111z", "19m19p19s2345677z", "369m147p369s2345z", "147m369p147s2345z"], draws: "1z", rinshan: "9m",
      }).act(0, { type: "ankan", kind: 27 });
      expectEqual(scene.deciders(), [0], "안깡 뒤의 결정");
      expectEqual(scene.view(0).drawn, { tile: "9m", from: "rinshan" }, "영상패");
    },
  },
];

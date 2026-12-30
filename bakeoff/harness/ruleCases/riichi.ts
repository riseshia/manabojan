import { expectEqual, Scene } from "../scene.ts";
import type { WallPlan } from "../tiles.ts";
import type { RuleCase } from "./ruleCase.ts";
import { TANPIN_36P, TANPIN_36P_OTHER } from "./ruleCase.ts";

const JUNK_A = "369m39p258s11667z";
const JUNK_B = "147m258p147s1234z";
const JUNK_C = "258m147p147s2345z";

const lateRiichi: WallPlan = { hands: [JUNK_A, TANPIN_36P, TANPIN_36P_OTHER, JUNK_B], draws: "9m9p9s9m", dora: "6z" };
export const RIICHI_CASES: RuleCase[] = [
  {
    title: "리치: 선언패에 론이면 리치봉을 내지 않음",
    run(core) {
      const scene = new Scene(core, {
        hands: ["111999m789p112z3p", "147m369p147s1234z", "258m147p258s2345z", TANPIN_36P], draws: "1z", dora: "6z",
      }).discard(0, "3p", { riichi: true }).act(3, { type: "ron" });
      const { deltas, deposits } = scene.result();
      expectEqual({ deltas, deposits }, { deltas: [-2000, 0, 0, 2000], deposits: 0 }, "결과");
    },
  },
  {
    title: "리치: 1000점 미만이면 선언할 수 없음",
    run(core) {
      const plan: WallPlan = { hands: [TANPIN_36P, JUNK_A, JUNK_B, JUNK_C], draws: "9p", dora: "6z" };
      expectEqual(new Scene(core, plan, { scores: [900, 25000, 25000, 49100] }).canRiichi(0), false, "900점");
      const scene = new Scene(core, plan, { scores: [1000, 25000, 25000, 49000] });
      scene.discard(0, "9p", { riichi: true, tsumogiri: true }).passAll();
      const { scores, deposits } = scene.view(0);
      expectEqual({ scores, deposits }, { scores: [0, 25000, 25000, 49000], deposits: 1 }, "리치 뒤");
    },
  },
  {
    title: "리치: 남은 쯔모가 4장이면 되고 3장이면 안 됨",
    unverifiedRule: "리치에 필요한 남은 쯔모 수",
    run(core) {
      const scene = new Scene(core, lateRiichi).idle(65).passAll();
      expectEqual({ player: scene.deciders(), wallCount: scene.view(1).wallCount, riichi: scene.canRiichi(1) }, { player: [1], wallCount: 4, riichi: true }, "4장");
      scene.idle().passAll();
      expectEqual({ player: scene.deciders(), wallCount: scene.view(2).wallCount, riichi: scene.canRiichi(2) }, { player: [2], wallCount: 3, riichi: false }, "3장");
    },
  },
  {
    title: "더블리치: 첫 버림이고 그 전에 울기가 없을 때만",
    run(core) {
      const first = new Scene(core, lateRiichi).idle().discard(1, "9p", { riichi: true, tsumogiri: true }).passAll();
      expectEqual(first.view(0).players[1].riichi, { status: "accepted", double: true, ippatsu: true }, "첫 순");
      const called = new Scene(core, {
        hands: ["369m39p258s15667z", TANPIN_36P, "147m258p147s2345z", "258m147p147s1123z"], draws: "9m9p9s9m", dora: "6z",
      }).discard(0, "1z").act(3, { type: "pon", use: ["1z", "1z"] }).discard(3, "2z").idle();
      called.discard(1, "9s", { riichi: true, tsumogiri: true }).passAll();
      expectEqual(called.view(0).players[1].riichi, { status: "accepted", double: false, ippatsu: true }, "울기 뒤");
    },
  },
  {
    title: "일발: 누가 울거나 자기 다음 버림을 하면 사라짐",
    run(core) {
      const plan: WallPlan = {
        hands: [JUNK_A, TANPIN_36P, "147m258p147s3456z", "258m147p147s4455z"], draws: "9m9p9s9m9p9m", dora: "6z",
      };
      const called = new Scene(core, plan).idle().discard(1, "9p", { riichi: true, tsumogiri: true }).discard(2, "4z");
      expectEqual(called.view(0).players[1].riichi.ippatsu, true, "울기 전");
      called.act(3, { type: "pon", use: ["4z", "4z"] });
      expectEqual(called.view(0).players[1].riichi.ippatsu, false, "울기 뒤");
      const quiet = new Scene(core, plan).idle().discard(1, "9p", { riichi: true, tsumogiri: true }).idle(3).passAll();
      expectEqual(quiet.view(0).players[1].riichi.ippatsu, true, "다음 쯔모 때");
      expectEqual(quiet.idle().view(0).players[1].riichi.ippatsu, false, "다음 버림 뒤");
    },
  },
  {
    title: "리치 뒤 안깡: 대기가 같으면 면자 구성이 바뀌어도 됨",
    run(core) {
      const scene = new Scene(core, {
        hands: ["47m258p369s12344z", "111222333m45p88s", "47m147p258s12345z", "4m258p147s123566z"], draws: "9m9p9m9m7z1m", dora: "6z",
      }).idle().discard(1, "9p", { riichi: true, tsumogiri: true }).idle(3).passAll();
      expectEqual(scene.legal(1).filter(({ type }) => type !== "discard"), [{ type: "ankan", kind: 0 }], "안깡");
      expectEqual(scene.legal(1).filter(({ type }) => type === "discard"), [{ type: "discard", tile: "1m", tsumogiri: true, riichi: false }], "버림은 쯔모기리만");
    },
  },
  {
    title: "리치 뒤 안깡: 대기가 바뀌면 안 됨",
    run(core) {
      const scene = new Scene(core, {
        hands: ["47m258p369s12344z", "3334m567p567s234s", "17m147p258s12345z", "18m258p147s12566z"], draws: "9m9p9m9m7z3m", dora: "6z",
      }).idle().discard(1, "9p", { riichi: true, tsumogiri: true }).idle(3).passAll();
      expectEqual(scene.view(1).drawn?.tile, "3m", "쯔모");
      expectEqual(scene.can(1, "ankan"), false, "안깡");
    },
  },
  {
    title: "리치 뒤 안깡: 방금 뽑지 않은 패로는 안 됨",
    run(core) {
      const plan: WallPlan = {
        hands: ["47m258p369s12344z", "111123m45p567s88s", "47m147p258s12345z", "48m258p147s12566z"], draws: "9m9p9m9m7z4m", dora: "6z",
      };
      // 4만을 뽑아 1만을 깡하면 234만이 되어 3-6통 대기는 그대로다. 막는 이유는 뽑은 패가 아니라는 것뿐이다.
      expectEqual(new Scene(core, plan).idle().passAll().can(1, "ankan"), true, "리치 전");
      const scene = new Scene(core, plan).idle().discard(1, "9p", { riichi: true, tsumogiri: true }).idle(3).passAll();
      expectEqual(scene.can(1, "ankan"), false, "리치 뒤");
    },
  },
];

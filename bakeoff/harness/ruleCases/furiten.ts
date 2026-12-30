import { expectEqual, Scene } from "../scene.ts";
import type { RuleCase } from "./ruleCase.ts";
import { CHANTA_14S, TANPIN_36P } from "./ruleCase.ts";

const passing = {
  hands: ["369m39p258s11667z", TANPIN_36P, "258m36p147s12345z", "147m69p258s12345z"],
  draws: "9m9p9s9s7z9p9s", dora: "6z",
} satisfies ConstructorParameters<typeof Scene>[1];

export const FURITEN_CASES: RuleCase[] = [
  {
    title: "후리텐: 울려 간 버림패도 포함하고, 쯔모는 할 수 있음",
    run(core) {
      const scene = new Scene(core, {
        hands: ["369m39p258s11667z", "234567m234s88s46p", "147m66p147s12345z", "258m147p369s2345z"],
        draws: "1z5p9m9m3p", dora: "6z",
      }, { honba: 1 }).idle().discard(1, "6p");
      scene.act(2, { type: "pon", use: ["6p", "6p"] }).discard(2, "1m").idle().discard(0, "3p");
      expectEqual(scene.can(1, "ron"), false, "후리텐 론");
      expectEqual(scene.view(1).furiten.discard, true, "후리텐 표시");
      scene.passAll().act(1, { type: "tsumo" });
      // 핑후·탕야오·멘젠쯔모 3판 20부 = 700/1300, 본장 100씩
      expectEqual(scene.result().deltas, [-1400, 3000, -800, -800], "점수 변동");
    },
  },
  {
    title: "동순 후리텐: 다음 자기 쯔모 뒤 버릴 때 풀림",
    run(core) {
      const scene = new Scene(core, passing).idle(2).discard(2, "3p");
      expectEqual(scene.can(1, "ron"), true, "첫 론 기회");
      scene.passAll();
      expectEqual(scene.view(1).furiten.temporary, true, "넘긴 뒤");
      scene.discard(3, "6p");
      expectEqual(scene.can(1, "ron"), false, "같은 순의 론");
      scene.idle().passAll();
      expectEqual(scene.view(1).furiten.temporary, true, "쯔모한 직후");
      scene.idle();
      expectEqual(scene.view(1).furiten.temporary, false, "버린 뒤");
      scene.discard(2, "6p");
      expectEqual(scene.can(1, "ron"), true, "풀린 뒤의 론");
    },
  },
  {
    title: "동순 후리텐: 울고 버리는 것으로는 풀리지 않음",
    unverifiedRule: "동순 후리텐이 풀리는 시점",
    run(core) {
      const scene = new Scene(core, { ...passing, draws: "9m9p9s9s5p" }).idle(2).discard(2, "3p").discard(3, "8s");
      scene.act(1, { type: "pon", use: ["8s", "8s"] }).discard(1, "4p").passAll();
      expectEqual(scene.view(1).furiten.temporary, true, "울고 버린 뒤");
      scene.discard(2, "5p", { tsumogiri: true });
      expectEqual(scene.can(1, "ron"), false, "5통 단기 론");
    },
  },
  {
    title: "리치 후리텐: 놓친 뒤 국이 끝날 때까지",
    run(core) {
      const scene = new Scene(core, passing).idle().discard(1, "9p", { riichi: true, tsumogiri: true }).discard(2, "3p").passAll();
      expectEqual(scene.view(1).furiten, { discard: false, temporary: true, riichi: true }, "넘긴 뒤");
      scene.idle(3).passAll();
      expectEqual(scene.view(1).furiten, { discard: false, temporary: false, riichi: true }, "다음 버림 뒤");
      scene.discard(2, "6p");
      expectEqual(scene.can(1, "ron"), false, "다음 순의 론");
    },
  },
  {
    title: "버림패 후리텐: 울고 버리기 전 14장에는 꺼져 있음",
    run(core) {
      // 6통을 버려 3-6통 후리텐인 채로 8삭을 퐁한다.
      const scene = new Scene(core, {
        hands: ["369m39p258s11667z", "234567m234s88s46p", "147m258p147s2345z", "147m69p258s12345z"], draws: "9m5p9s9s", dora: "6z",
      }).idle().discard(1, "6p").passAll();
      expectEqual(scene.view(1).furiten.discard, true, "울기 전");
      scene.idle().discard(3, "8s").act(1, { type: "pon", use: ["8s", "8s"] });
      expectEqual(scene.view(1).furiten.discard, false, "울고 버리기 전");
    },
  },
  {
    title: "동순 후리텐: 역이 없어 론할 수 없던 패도 포함",
    run(core) {
      const scene = new Scene(core, {
        hands: ["369m39p258s11667z", CHANTA_14S, "258m36p147s12345z", "147m69p148s12345z"], draws: "9m9p9s9s", dora: "6z",
      }).idle(2).discard(2, "4s");
      expectEqual(scene.can(1, "ron"), false, "역 없는 4삭");
      scene.passAll();
      expectEqual(scene.view(1).furiten.temporary, true, "4삭이 지나간 뒤");
      scene.discard(3, "1s");
      expectEqual(scene.can(1, "ron"), false, "역이 있는 1삭");
    },
  },
];

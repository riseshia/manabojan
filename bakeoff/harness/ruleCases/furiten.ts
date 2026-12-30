import { expectEqual, Scene } from "../scene.ts";
import type { RuleCase } from "./ruleCase.ts";
import { CHANTA_14S, TANPIN_36P } from "./ruleCase.ts";

const passing = {
  hands: ["369m39p258s11667z", TANPIN_36P, "258m36p147s12345z", "147m69p258s12345z"],
  draws: "9m9p9s9s7z9p9s", dora: "6z",
} satisfies ConstructorParameters<typeof Scene>[1];

export const FURITEN_CASES: RuleCase[] = [
  {
    title: "フリテン: 鳴かれた捨て牌も含み、ツモは可能",
    run(core) {
      const scene = new Scene(core, {
        hands: ["369m39p258s11667z", "234567m234s88s46p", "147m66p147s12345z", "258m147p369s2345z"],
        draws: "1z5p9m9m3p", dora: "6z",
      }, { honba: 1 }).idle().discard(1, "6p");
      scene.act(2, { type: "pon", use: ["6p", "6p"] }).discard(2, "1m").idle().discard(0, "3p");
      expectEqual(scene.can(1, "ron"), false, "フリテンのロン");
      expectEqual(scene.view(1).furiten.discard, true, "フリテン表示");
      scene.passAll().act(1, { type: "tsumo" });
      // ピンフ・タンヤオ・門前ツモ3翻20符 = 700/1300、本場100ずつ
      expectEqual(scene.result().deltas, [-1400, 3000, -800, -800], "点数変動");
    },
  },
  {
    title: "同巡フリテン: 次の自分のツモ後の打牌で解ける",
    run(core) {
      const scene = new Scene(core, passing).idle(2).discard(2, "3p");
      expectEqual(scene.can(1, "ron"), true, "最初のロン機会");
      scene.passAll();
      expectEqual(scene.view(1).furiten.temporary, true, "見逃した後");
      scene.discard(3, "6p");
      expectEqual(scene.can(1, "ron"), false, "同巡のロン");
      scene.idle().passAll();
      expectEqual(scene.view(1).furiten.temporary, true, "ツモした直後");
      scene.idle();
      expectEqual(scene.view(1).furiten.temporary, false, "打牌後");
      scene.discard(2, "6p");
      expectEqual(scene.can(1, "ron"), true, "解けた後のロン");
    },
  },
  {
    title: "同巡フリテン: 鳴いて打牌しても解けない",
    unverifiedRule: "同巡フリテンが解ける時点",
    run(core) {
      const scene = new Scene(core, { ...passing, draws: "9m9p9s9s5p" }).idle(2).discard(2, "3p").discard(3, "8s");
      scene.act(1, { type: "pon", use: ["8s", "8s"] }).discard(1, "4p").passAll();
      expectEqual(scene.view(1).furiten.temporary, true, "鳴いて打牌した後");
      scene.discard(2, "5p", { tsumogiri: true });
      expectEqual(scene.can(1, "ron"), false, "5筒単騎のロン");
    },
  },
  {
    title: "リーチ後フリテン: 見逃した後は局の終わりまで",
    run(core) {
      const scene = new Scene(core, passing).idle().discard(1, "9p", { riichi: true, tsumogiri: true }).discard(2, "3p").passAll();
      expectEqual(scene.view(1).furiten, { discard: false, temporary: true, riichi: true }, "見逃した後");
      scene.idle(3).passAll();
      expectEqual(scene.view(1).furiten, { discard: false, temporary: false, riichi: true }, "次の打牌後");
      scene.discard(2, "6p");
      expectEqual(scene.can(1, "ron"), false, "次巡のロン");
    },
  },
  {
    title: "捨て牌フリテン: 鳴いて打牌する前の14枚ではオフ",
    run(core) {
      // 6筒を切って3-6筒フリテンのまま8索をポンする。
      const scene = new Scene(core, {
        hands: ["369m39p258s11667z", "234567m234s88s46p", "147m258p147s2345z", "147m69p258s12345z"], draws: "9m5p9s9s", dora: "6z",
      }).idle().discard(1, "6p").passAll();
      expectEqual(scene.view(1).furiten.discard, true, "鳴く前");
      scene.idle().discard(3, "8s").act(1, { type: "pon", use: ["8s", "8s"] });
      expectEqual(scene.view(1).furiten.discard, false, "鳴いて打牌する前");
    },
  },
  {
    title: "同巡フリテン: 役がなくロンできなかった牌も含む",
    run(core) {
      const scene = new Scene(core, {
        hands: ["369m39p258s11667z", CHANTA_14S, "258m36p147s12345z", "147m69p148s12345z"], draws: "9m9p9s9s", dora: "6z",
      }).idle(2).discard(2, "4s");
      expectEqual(scene.can(1, "ron"), false, "役のない4索");
      scene.passAll();
      expectEqual(scene.view(1).furiten.temporary, true, "4索が通った後");
      scene.discard(3, "1s");
      expectEqual(scene.can(1, "ron"), false, "役のある1索");
    },
  },
];

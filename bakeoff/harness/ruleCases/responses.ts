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
    title: "応答: ロンはポンとチーより先",
    run(core) {
      const scene = new Scene(core, threeWay).discard(0, "3p");
      expectEqual(scene.deciders(), [1, 2, 3], "応答する人");
      scene.act(1, { type: "chi", use: ["4p", "5p"] }).act(2, { type: "pon", use: ["3p", "3p"] }).act(3, { type: "ron" });
      expectEqual(scene.result().deltas, [-2000, 0, 0, 2000], "点数変動");
    },
  },
  {
    title: "応答: ポンはチーより先",
    unverifiedRule: "チーよりポン優先",
    run(core) {
      const scene = new Scene(core, threeWay).discard(0, "3p");
      scene.act(1, { type: "chi", use: ["4p", "5p"] }).act(2, { type: "pon", use: ["3p", "3p"] }).act(3, { type: "pass" });
      expectEqual(scene.deciders(), [2], "手番");
      expectEqual(scene.view(2).hand.melds, [{ type: "pon", tiles: ["3p", "3p", "3p"], calledTile: "3p", from: 0, seq: null }], "副露");
      expectEqual(scene.legal(2).every((action) => action.type === "discard" && !action.tsumogiri && !action.riichi), true, "鳴いた後は手出しのみ");
      expectEqual(scene.view(0).players[0].river.map(({ calledBy }) => calledBy), [2], "鳴かれた捨て牌");
    },
  },
  {
    title: "応答: 全員見送ればチー成立",
    run(core) {
      const scene = new Scene(core, threeWay).discard(0, "3p");
      scene.act(3, { type: "pass" }).act(1, { type: "chi", use: ["4p", "5p"] }).act(2, { type: "pass" });
      expectEqual(scene.deciders(), [1], "手番");
      expectEqual(scene.view(1).hand.melds, [{ type: "chi", tiles: ["3p", "4p", "5p"], calledTile: "3p", from: 0, seq: null }], "副露");
    },
  },
  {
    title: "ダブロン: 本場と供託は打牌者の次の番に近い人",
    run(core) {
      const scene = new Scene(core, twoRons, { honba: 2, deposits: 1, scores: [24000, 25000, 25000, 25000] }).discard(0, "3p");
      scene.act(3, { type: "ron" }).act(1, { type: "ron" });
      const { outcome, deltas, deposits, dealerContinues, nextHonba } = scene.result();
      if (outcome.type !== "win") throw new Error("和了ではない");
      expectEqual(outcome.wins.map(({ winner, payments }) => ({ winner, payments })), [
        { winner: 1, payments: [-2600, 3600, 0, 0] },
        { winner: 3, payments: [-2000, 0, 0, 2000] },
      ], "和了ごとの支払い");
      expectEqual({ deltas, deposits, dealerContinues, nextHonba }, { deltas: [-4600, 3600, 0, 2000], deposits: 0, dealerContinues: false, nextHonba: 0 }, "結果");
    },
  },
  {
    title: "ダブロン: 親が含まれれば連荘",
    run(core) {
      const scene = new Scene(core, {
        hands: [TANPIN_36P, "369m39p258s11667z", TANPIN_36P_OTHER, "147m258p147s1234z"], draws: "9m9m", dora: "9p",
      }, { honba: 2 }).idle().discard(1, "3p");
      scene.act(0, { type: "ron" }).act(2, { type: "ron" });
      const { deltas, dealerContinues, nextHonba } = scene.result();
      expectEqual({ deltas, dealerContinues, nextHonba }, { deltas: [2900, -5500, 2600, 0], dealerContinues: true, nextHonba: 3 }, "結果");
    },
  },
  {
    title: "三家和: 流局し、宣言したリーチ棒は出さない",
    unverifiedRule: "三家和時のリーチ棒",
    run(core) {
      const scene = new Scene(core, {
        hands: ["111999m789p112z3p", TANPIN_36P_OTHER, "222678p77s456s45p", TANPIN_36P], draws: "1z", dora: "3z",
      }).discard(0, "3p", { riichi: true });
      for (const player of [2, 1, 3] as const) scene.act(player, { type: "ron" });
      expectEqual(scene.result(), {
        outcome: { type: "abort", reason: "sanchahou" }, deltas: [0, 0, 0, 0], scores: [25000, 25000, 25000, 25000],
        deposits: 0, dealerContinues: true, nextHonba: 1,
      }, "結果");
    },
  },
  {
    title: "槍槓: 一発と重なる",
    run(core) {
      const scene = new Scene(core, {
        hands: ["369m33p258s11667z", "147m369p147s1234z", "147m258p147s1234z", "234567m234s88s4p9p"],
        draws: "9s9s9m9m5p3p", dora: "9p", ura: "9p",
      }).idle().discard(1, "3p");
      scene.act(0, { type: "pon", use: ["3p", "3p"] }).discard(0, "6z").idle(2).discard(3, "9p", { riichi: true }).passAll();
      scene.act(0, { type: "kakan", tile: "3p" });
      expectEqual(scene.legal(3).map(({ type }) => type).sort(), ["pass", "ron"], "加槓への応答");
      // 先の打牌が0〜4番(3筒、6字、9萬二つ、宣言牌9筒)と最初の9索なので、加槓は6番
      const kakan = { type: "kakan", tiles: ["3p", "3p", "3p", "3p"], calledTile: "3p", from: 1, seq: 6 };
      expectEqual(scene.view(3).respondingTo, { from: 0, tile: "3p", kind: "kakan", seq: 6 }, "応答対象");
      expectEqual(scene.view(1).respondingTo, null, "応答するものがない人の応答対象");
      expectEqual(scene.view(1).players[0].melds, [kakan], "槍槓待ちの副露");
      const { wallCount, players } = scene.view(1);
      expectEqual({ wallCount, ippatsu: players[3].riichi.ippatsu }, { wallCount: 64, ippatsu: true }, "カン成立前");
      scene.act(3, { type: "ron" });
      const { outcome, deltas } = scene.result();
      if (outcome.type !== "win") throw new Error("和了ではない");
      expectEqual(outcome.wins[0]!.value.yaku.map(({ id }) => id).sort(), ["chankan", "ippatsu", "pinfu", "riichi", "tanyao"], "役");
      expectEqual(deltas, [-8000, 0, 0, 8000], "点数変動");
    },
  },
  {
    title: "暗槓には国士無双でもロンできない",
    run(core) {
      const scene = new Scene(core, {
        hands: ["2358m258p258s111z", "19m19p19s2345677z", "369m147p369s2345z", "147m369p147s2345z"], draws: "1z", rinshan: "9m",
      }).act(0, { type: "ankan", kind: 27 });
      expectEqual(scene.deciders(), [0], "暗槓後の決定");
      expectEqual(scene.view(0).drawn, { tile: "9m", from: "rinshan" }, "嶺上牌");
    },
  },
];

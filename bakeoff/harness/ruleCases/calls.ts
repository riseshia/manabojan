import type { Action } from "../../contract/types.ts";
import { expectEqual, Scene } from "../scene.ts";
import type { WallPlan } from "../tiles.ts";
import type { RuleCase } from "./ruleCase.ts";
import { CHANTA_14S, TANPIN_36P } from "./ruleCase.ts";

const discardable = (legal: readonly Action[]) => [...new Set(legal.flatMap((action) => (action.type === "discard" ? [action.tile] : [])))];
const useOf = (legal: readonly Action[], type: "chi" | "pon") => legal.flatMap((action) => (action.type === type ? [action.use.join("")] : [])).sort();

const kanPlan: WallPlan = {
  hands: ["258m25p25s111222z", "147m147p147s3456z", "258m369p258s3456z", "147m369p369s1567z"],
  draws: "9m9s9s9p", rinshan: "2z9m", dora: "7z",
};

export const CALL_CASES: RuleCase[] = [
  {
    title: "カンドラ: 暗槓はすぐ、大明槓は打牌直前",
    unverifiedRule: "大明槓・加槓のカンドラの時点",
    run(core) {
      const scene = new Scene(core, kanPlan).idle(3).discard(3, "1z").act(0, { type: "minkan" });
      expectEqual(scene.view(0).doraIndicators.length, 1, "大明槓の嶺上牌を引いた直後");
      scene.discard(0, "2m");
      expectEqual(scene.view(1).doraIndicators.length, 2, "打牌直後");
      const ankan = new Scene(core, { ...kanPlan, draws: "2z", rinshan: "9m" }).act(0, { type: "ankan", kind: 28 });
      expectEqual(ankan.view(0).doraIndicators.length, 2, "暗槓の嶺上牌を引いた直後");
    },
  },
  {
    title: "カンドラ: 大明槓後の打牌へのロンには新ドラを含む",
    unverifiedRule: "大明槓・加槓のカンドラの時点",
    run(core) {
      const scene = new Scene(core, {
        hands: ["258m23p25s111222z", TANPIN_36P, "258m369p258s3456z", "147m369p369s1567z"], draws: "9m9s9s9p", rinshan: "9m", dora: "7z2p",
      }).idle(3).discard(3, "1z").act(0, { type: "minkan" }).discard(0, "3p").act(1, { type: "ron" });
      // ピンフ・タンヤオに新ドラの3筒が1枚: 30符3翻3900点
      expectEqual(scene.result().deltas, [-3900, 3900, 0, 0], "点数変動");
    },
  },
  {
    title: "カンドラ: 大明槓に続けて暗槓すると両方公開",
    unverifiedRule: "連続カンのカンドラの時点",
    run(core) {
      const scene = new Scene(core, kanPlan).idle(3).discard(3, "1z").act(0, { type: "minkan" }).act(0, { type: "ankan", kind: 28 });
      expectEqual(scene.view(0).doraIndicators.length, 3, "二枚目の嶺上牌を引いた直後");
      expectEqual(scene.discard(0, "2m").view(1).doraIndicators.length, 3, "打牌後");
    },
  },
  {
    title: "カンドラ: 加槓は打牌直前、副露には元のポンの情報が残る",
    unverifiedRule: "大明槓・加槓のカンドラの時点",
    run(core) {
      const scene = new Scene(core, {
        hands: ["258m25p258s11222z", "147m147p147s3456z", "258m369p258s3456z", "147m369p369s1567z"],
        draws: "9m9s9s9p9m9s9p1z", rinshan: "9m", dora: "7z",
      }).idle(3).discard(3, "1z").act(0, { type: "pon", use: ["1z", "1z"] }).discard(0, "2m").idle(3).passAll();
      scene.act(0, { type: "kakan", tile: "1z" });
      // 先の打牌が9回(0〜8)なので加槓した牌の順番は8
      expectEqual(scene.view(0).hand.melds, [{ type: "kakan", tiles: ["1z", "1z", "1z", "1z"], calledTile: "1z", from: 3, seq: 8 }], "副露");
      expectEqual(scene.view(0).doraIndicators.length, 1, "嶺上牌を引いた直後");
      expectEqual(scene.discard(0, "5m").view(1).doraIndicators.length, 2, "打牌直後");
    },
  },
  {
    title: "カン: 最後のツモではできない",
    unverifiedRule: "最後のツモのカン",
    run(core) {
      const hands: WallPlan["hands"] = ["258m258p258s2345z", "147m147p147s1112z", "258m369p258s3456z", "369m369p369s4567z"];
      const wallPlan = (index: number): WallPlan => ({ hands, draws: "9m9p9s9m", drawsAt: { [index]: "1z" }, dora: "7z" });
      const early = new Scene(core, wallPlan(65)).idle(65).passAll();
      expectEqual({ wallCount: early.view(1).wallCount, ankan: early.can(1, "ankan") }, { wallCount: 4, ankan: true }, "残り4枚");
      const last = new Scene(core, wallPlan(69)).idle(69).passAll();
      expectEqual({ wallCount: last.view(1).wallCount, ankan: last.can(1, "ankan") }, { wallCount: 0, ankan: false }, "最後のツモ");
    },
  },
  {
    title: "四槓散了: 二人以上で四回カンし次の打牌が通る",
    unverifiedRule: "四槓散了の時点",
    run(core) {
      const scene = new Scene(core, {
        hands: ["258m2p111222333z", "147m147p147s4445z", "258m36p258s55667z", "147m99p369s5677z3p"],
        draws: "1z4z", rinshan: "2z3z9m9p", dora: "7z",
      });
      scene.act(0, { type: "ankan", kind: 27 }).act(0, { type: "ankan", kind: 28 }).act(0, { type: "ankan", kind: 29 });
      scene.discard(0, "9m", { tsumogiri: true }).passAll().act(1, { type: "ankan", kind: 30 });
      expectEqual(scene.isFinished(), false, "四回目のカン直後");
      scene.discard(1, "9p", { tsumogiri: true });
      expectEqual(scene.can(3, "pon"), false, "流局がかかった捨て牌のポン");
      scene.passAll();
      const { outcome, dealerContinues, nextHonba, deltas } = scene.result();
      expectEqual({ outcome, dealerContinues, nextHonba, deltas }, {
        outcome: { type: "abort", reason: "suukansanra" }, dealerContinues: true, nextHonba: 1, deltas: [0, 0, 0, 0],
      }, "結果");
    },
  },
  {
    title: "四槓: 一人で四回なら続行し、五回目のカンはない",
    unverifiedRule: "カンの総数制限",
    run(core) {
      const scene = new Scene(core, {
        hands: ["2m111222333444z", "147m147p147s5556z", "258m369p258s6667z", "147m369p36999s77z"],
        draws: "1z5z", rinshan: "2z3z4z9p", dora: "9m",
      });
      for (const kind of [27, 28, 29, 30]) scene.act(0, { type: "ankan", kind });
      scene.discard(0, "9p", { tsumogiri: true }).passAll();
      expectEqual(scene.deciders(), [1], "局が続く");
      expectEqual(scene.can(1, "ankan"), false, "五回目のカン");
    },
  },
  {
    title: "喰い替え: 鳴いた牌と同じ牌",
    run(core) {
      const chi = new Scene(core, {
        hands: ["369m39p258s11667z", "35m4m6m147p147s234z", "258m258p258s2345z", "147m369p369s2345z"],
        draws: "9m", dora: "6z",
      }).discard(0, "3m").act(1, { type: "chi", use: ["4m", "5m"] }).passAll();
      expectEqual(discardable(chi.legal(1)).includes("3m"), false, "チーした3萬");
      const pon = new Scene(core, {
        hands: ["369m59p258s11667z", "05p5p147m14p14s234z", "258m147p258s2345z", "147m369p369s2345z"],
        draws: "9m", dora: "6z",
      }).discard(0, "5p").act(1, { type: "pon", use: ["5p", "5p"] });
      expectEqual(discardable(pon.legal(1)).includes("0p"), false, "ポンして残った赤5筒");
    },
  },
  {
    title: "喰い替え: スジの打ち替え",
    unverifiedRule: "スジ喰い替え",
    run(core) {
      const plan = (hand: string): WallPlan => ({
        hands: ["369m39p258s11667z", hand, "258m258p258s2345z", "147m369p369s2345z"], draws: "9m", dora: "6z",
      });
      const twoSided = new Scene(core, plan("456m147p1477s234z")).discard(0, "3m").act(1, { type: "chi", use: ["4m", "5m"] });
      expectEqual(discardable(twoSided.legal(1)), ["1p", "4p", "7p", "1s", "4s", "7s", "2z", "3z", "4z"], "45萬で3萬をチーすると6萬は切れない");
      const closed = new Scene(core, plan("2456m147p147s234z")).discard(0, "3m").act(1, { type: "chi", use: ["2m", "4m"] });
      expectEqual(discardable(closed.legal(1)).includes("5m"), true, "24萬で3萬をチーすると5萬は切れる");
    },
  },
  {
    title: "最後の打牌にはロンのみ",
    run(core) {
      const base = "258m258p258s2345z";
      const pon = new Scene(core, {
        hands: [base, "147m147p147s2567z", "258m369p258s3456z", "369m369p369s1147z"],
        draws: "9m9p9s9m", drawsAt: { 69: "1z" }, dora: "7z",
      }).idle(70);
      expectEqual(pon.isFinished(), true, "ポンできる牌でも流局");
      const ron = new Scene(core, {
        hands: [base, "147m1479p47s2356z", "258m369p258s3466z", CHANTA_14S],
        draws: "9m9p9s9m", drawsAt: { 69: "4s" }, rinshan: "1s1s1s1s", dora: "4s7z", ura: "7z",
      }).idle(70);
      expectEqual(ron.legal(3).map(({ type }) => type).sort(), ["pass", "ron"], "役が河底だけのロン");
      // 河底1翻、20 + 門前ロン10 + 白の雀頭2 = 32 → 40符
      expectEqual(ron.act(3, { type: "ron" }).result().deltas, [0, -1300, 0, 1300], "点数変動");
    },
  },
  {
    title: "鳴くとき赤5を使うか選ぶ",
    run(core) {
      const rest: [string, string] = ["258m147p258s2345z", "147m369p369s2345z"];
      const pon = new Scene(core, { hands: ["369m59p258s11667z", "055p147m14p14s234z", rest[0], rest[1]], draws: "9m", dora: "6z" }).discard(0, "5p");
      expectEqual(useOf(pon.legal(1), "pon"), ["0p5p", "5p5p"], "ポン");
      expectEqual(pon.can(1, "minkan"), true, "大明槓");
      const chi = new Scene(core, { hands: ["369m49p258s11667z", "056p147m19p14s234z", rest[0], rest[1]], draws: "9m", dora: "6z" });
      chi.discard(0, "4p");
      expectEqual(useOf(chi.legal(1), "chi"), ["0p6p", "5p6p"], "チー");
    },
  },
];

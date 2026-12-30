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
    title: "깡도라: 안깡은 바로, 대명깡은 버리기 직전",
    unverifiedRule: "대명깡·가깡의 깡도라 시점",
    run(core) {
      const scene = new Scene(core, kanPlan).idle(3).discard(3, "1z").act(0, { type: "minkan" });
      expectEqual(scene.view(0).doraIndicators.length, 1, "대명깡의 영상패를 뽑은 직후");
      scene.discard(0, "2m");
      expectEqual(scene.view(1).doraIndicators.length, 2, "버린 직후");
      const ankan = new Scene(core, { ...kanPlan, draws: "2z", rinshan: "9m" }).act(0, { type: "ankan", kind: 28 });
      expectEqual(ankan.view(0).doraIndicators.length, 2, "안깡의 영상패를 뽑은 직후");
    },
  },
  {
    title: "깡도라: 대명깡 뒤 버린 패의 론에는 새 도라가 포함",
    unverifiedRule: "대명깡·가깡의 깡도라 시점",
    run(core) {
      const scene = new Scene(core, {
        hands: ["258m23p25s111222z", TANPIN_36P, "258m369p258s3456z", "147m369p369s1567z"], draws: "9m9s9s9p", rinshan: "9m", dora: "7z2p",
      }).idle(3).discard(3, "1z").act(0, { type: "minkan" }).discard(0, "3p").act(1, { type: "ron" });
      // 핑후·탕야오에 새 도라 3통이 1장: 30부 3판 3900점
      expectEqual(scene.result().deltas, [-3900, 3900, 0, 0], "점수 변동");
    },
  },
  {
    title: "깡도라: 대명깡 뒤 이어서 안깡하면 둘 다 공개",
    unverifiedRule: "연속 깡의 깡도라 시점",
    run(core) {
      const scene = new Scene(core, kanPlan).idle(3).discard(3, "1z").act(0, { type: "minkan" }).act(0, { type: "ankan", kind: 28 });
      expectEqual(scene.view(0).doraIndicators.length, 3, "두 번째 영상패를 뽑은 직후");
      expectEqual(scene.discard(0, "2m").view(1).doraIndicators.length, 3, "버린 뒤");
    },
  },
  {
    title: "깡도라: 가깡은 버리기 직전, 후로에는 원래 퐁의 정보가 남음",
    unverifiedRule: "대명깡·가깡의 깡도라 시점",
    run(core) {
      const scene = new Scene(core, {
        hands: ["258m25p258s11222z", "147m147p147s3456z", "258m369p258s3456z", "147m369p369s1567z"],
        draws: "9m9s9s9p9m9s9p1z", rinshan: "9m", dora: "7z",
      }).idle(3).discard(3, "1z").act(0, { type: "pon", use: ["1z", "1z"] }).discard(0, "2m").idle(3).passAll();
      scene.act(0, { type: "kakan", tile: "1z" });
      // 앞선 버림이 9번(0~8)이라 가깡한 패의 순번은 8
      expectEqual(scene.view(0).hand.melds, [{ type: "kakan", tiles: ["1z", "1z", "1z", "1z"], calledTile: "1z", from: 3, seq: 8 }], "후로");
      expectEqual(scene.view(0).doraIndicators.length, 1, "영상패를 뽑은 직후");
      expectEqual(scene.discard(0, "5m").view(1).doraIndicators.length, 2, "버린 직후");
    },
  },
  {
    title: "깡: 마지막 쯔모로는 할 수 없음",
    unverifiedRule: "마지막 쯔모의 깡",
    run(core) {
      const hands: WallPlan["hands"] = ["258m258p258s2345z", "147m147p147s1112z", "258m369p258s3456z", "369m369p369s4567z"];
      const wallPlan = (index: number): WallPlan => ({ hands, draws: "9m9p9s9m", drawsAt: { [index]: "1z" }, dora: "7z" });
      const early = new Scene(core, wallPlan(65)).idle(65).passAll();
      expectEqual({ wallCount: early.view(1).wallCount, ankan: early.can(1, "ankan") }, { wallCount: 4, ankan: true }, "4장 남음");
      const last = new Scene(core, wallPlan(69)).idle(69).passAll();
      expectEqual({ wallCount: last.view(1).wallCount, ankan: last.can(1, "ankan") }, { wallCount: 0, ankan: false }, "마지막 쯔모");
    },
  },
  {
    title: "사깡산료: 두 명 이상이 네 번 깡하고 다음 버림이 통과",
    unverifiedRule: "사깡산료 시점",
    run(core) {
      const scene = new Scene(core, {
        hands: ["258m2p111222333z", "147m147p147s4445z", "258m36p258s55667z", "147m99p369s5677z3p"],
        draws: "1z4z", rinshan: "2z3z9m9p", dora: "7z",
      });
      scene.act(0, { type: "ankan", kind: 27 }).act(0, { type: "ankan", kind: 28 }).act(0, { type: "ankan", kind: 29 });
      scene.discard(0, "9m", { tsumogiri: true }).passAll().act(1, { type: "ankan", kind: 30 });
      expectEqual(scene.isFinished(), false, "네 번째 깡 직후");
      scene.discard(1, "9p", { tsumogiri: true });
      expectEqual(scene.can(3, "pon"), false, "유국이 걸린 버림패의 퐁");
      scene.passAll();
      const { outcome, dealerContinues, nextHonba, deltas } = scene.result();
      expectEqual({ outcome, dealerContinues, nextHonba, deltas }, {
        outcome: { type: "abort", reason: "suukansanra" }, dealerContinues: true, nextHonba: 1, deltas: [0, 0, 0, 0],
      }, "결과");
    },
  },
  {
    title: "사깡: 한 명이 네 번이면 계속하고, 다섯 번째 깡은 없음",
    unverifiedRule: "깡의 총수 제한",
    run(core) {
      const scene = new Scene(core, {
        hands: ["2m111222333444z", "147m147p147s5556z", "258m369p258s6667z", "147m369p36999s77z"],
        draws: "1z5z", rinshan: "2z3z4z9p", dora: "9m",
      });
      for (const kind of [27, 28, 29, 30]) scene.act(0, { type: "ankan", kind });
      scene.discard(0, "9p", { tsumogiri: true }).passAll();
      expectEqual(scene.deciders(), [1], "국이 이어짐");
      expectEqual(scene.can(1, "ankan"), false, "다섯 번째 깡");
    },
  },
  {
    title: "쿠이카에: 울어 온 것과 같은 패",
    run(core) {
      const chi = new Scene(core, {
        hands: ["369m39p258s11667z", "35m4m6m147p147s234z", "258m258p258s2345z", "147m369p369s2345z"],
        draws: "9m", dora: "6z",
      }).discard(0, "3m").act(1, { type: "chi", use: ["4m", "5m"] }).passAll();
      expectEqual(discardable(chi.legal(1)).includes("3m"), false, "치한 3만");
      const pon = new Scene(core, {
        hands: ["369m59p258s11667z", "05p5p147m14p14s234z", "258m147p258s2345z", "147m369p369s2345z"],
        draws: "9m", dora: "6z",
      }).discard(0, "5p").act(1, { type: "pon", use: ["5p", "5p"] });
      expectEqual(discardable(pon.legal(1)).includes("0p"), false, "퐁하고 남은 빨간 5통");
    },
  },
  {
    title: "쿠이카에: 스지 바꿔 버리기",
    unverifiedRule: "스지 쿠이카에",
    run(core) {
      const plan = (hand: string): WallPlan => ({
        hands: ["369m39p258s11667z", hand, "258m258p258s2345z", "147m369p369s2345z"], draws: "9m", dora: "6z",
      });
      const twoSided = new Scene(core, plan("456m147p1477s234z")).discard(0, "3m").act(1, { type: "chi", use: ["4m", "5m"] });
      expectEqual(discardable(twoSided.legal(1)), ["1p", "4p", "7p", "1s", "4s", "7s", "2z", "3z", "4z"], "45만으로 3만을 치하면 6만은 못 버림");
      const closed = new Scene(core, plan("2456m147p147s234z")).discard(0, "3m").act(1, { type: "chi", use: ["2m", "4m"] });
      expectEqual(discardable(closed.legal(1)).includes("5m"), true, "24만으로 3만을 치하면 5만은 버릴 수 있음");
    },
  },
  {
    title: "마지막 버림에는 론만",
    run(core) {
      const base = "258m258p258s2345z";
      const pon = new Scene(core, {
        hands: [base, "147m147p147s2567z", "258m369p258s3456z", "369m369p369s1147z"],
        draws: "9m9p9s9m", drawsAt: { 69: "1z" }, dora: "7z",
      }).idle(70);
      expectEqual(pon.isFinished(), true, "퐁할 수 있는 패여도 유국");
      const ron = new Scene(core, {
        hands: [base, "147m1479p47s2356z", "258m369p258s3466z", CHANTA_14S],
        draws: "9m9p9s9m", drawsAt: { 69: "4s" }, rinshan: "1s1s1s1s", dora: "4s7z", ura: "7z",
      }).idle(70);
      expectEqual(ron.legal(3).map(({ type }) => type).sort(), ["pass", "ron"], "역이 하저뿐인 론");
      // 하저 1판, 20 + 멘젠론 10 + 백 머리 2 = 32 → 40부
      expectEqual(ron.act(3, { type: "ron" }).result().deltas, [0, -1300, 0, 1300], "점수 변동");
    },
  },
  {
    title: "울 때 빨간 5를 쓸지 고름",
    run(core) {
      const rest: [string, string] = ["258m147p258s2345z", "147m369p369s2345z"];
      const pon = new Scene(core, { hands: ["369m59p258s11667z", "055p147m14p14s234z", rest[0], rest[1]], draws: "9m", dora: "6z" }).discard(0, "5p");
      expectEqual(useOf(pon.legal(1), "pon"), ["0p5p", "5p5p"], "퐁");
      expectEqual(pon.can(1, "minkan"), true, "대명깡");
      const chi = new Scene(core, { hands: ["369m49p258s11667z", "056p147m19p14s234z", rest[0], rest[1]], draws: "9m", dora: "6z" });
      chi.discard(0, "4p");
      expectEqual(useOf(chi.legal(1), "chi"), ["0p6p", "5p6p"], "치");
    },
  },
];

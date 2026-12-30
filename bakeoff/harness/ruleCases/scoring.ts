import type { Hand, TileFace, WinContext, WinValue } from "../../contract/types.ts";
import type { AnyCore } from "../round.ts";
import { ExpectationError, expectEqual, Scene } from "../scene.ts";
import type { WallPlan } from "../tiles.ts";
import { meldOf, parseTiles, sortFaces } from "../tiles.ts";
import type { RuleCase } from "./ruleCase.ts";
import { CHANTA_14S, NEUTRAL_CONTEXT, TANPIN_36P } from "./ruleCase.ts";

const closed = (notation: string): Hand => ({ concealed: sortFaces(parseTiles(notation)), melds: [] });

function win(core: AnyCore, hand: Hand, tile: TileFace, context: Partial<WinContext> = {}): WinValue {
  const value = core.evaluateWin(hand, tile, { ...NEUTRAL_CONTEXT, ...context });
  if (!value.ok) throw new ExpectationError(`화료가 아님: ${value.reason}`);
  return value;
}
const summary = ({ yaku, han, yakuman, fu, limit, points }: WinValue) => ({ yaku: yaku.map(({ id }) => id).sort(), han, yakuman, fu, limit, points });
const fuItems = (value: WinValue) => value.fuItems.map(({ id, fu, kind }) => `${id}:${fu}:${kind}`).sort();

const daisangenPlan: WallPlan = {
  hands: ["369m28p258s12347z", "148m45p99s556677z", "258m39p147s12356z", "369m147p258s1234z"],
  draws: "9m9p1s1s8p9p9m9p7p7s3p", dora: "3z",
};
const compositePaoPlan: WallPlan = {
  hands: ["369m28p258s33447z", "148m1122556677z", "258m1369p147s256z", "369m147p258s3344z"],
  draws: "9m9p1s1s8p9p9m9p7p7s1z", dora: "8s",
};
function daisangenTenpai(core: AnyCore): Scene {
  const scene = new Scene(core, daisangenPlan, { honba: 1 }).idle(2).discard(2, "5z");
  scene.act(1, { type: "pon", use: ["5z", "5z"] }).discard(1, "1m").discard(2, "6z");
  scene.act(1, { type: "pon", use: ["6z", "6z"] }).discard(1, "4m").idle(2).discard(0, "7z");
  return scene.act(1, { type: "pon", use: ["7z", "7z"] }).discard(1, "8m");
}
const paoOf = (scene: Scene) => {
  const { outcome } = scene.result();
  return outcome.type === "win" ? outcome.wins.map(({ pao }) => pao) : null;
};

export const SCORING_CASES: RuleCase[] = [
  {
    title: "핑후 쯔모는 20부",
    run(core) {
      const value = win(core, closed(TANPIN_36P), "3p", { method: "tsumo" });
      expectEqual(summary(value), { yaku: ["menzenTsumo", "pinfu", "tanyao"], han: 3, yakuman: 0, fu: 20, limit: null, points: { fromDealer: 1300, fromNonDealer: 700 } }, "내역");
      expectEqual(fuItems(value), ["base:20:null"], "부 항목");
    },
  },
  {
    title: "치또이쯔는 25부",
    run(core) {
      const value = win(core, closed("1133m5577p2299s4z"), "4z");
      expectEqual(summary(value), { yaku: ["chiitoitsu"], han: 2, yakuman: 0, fu: 25, limit: null, points: { ron: 1600 } }, "내역");
      expectEqual(fuItems(value), ["chiitoi:25:null"], "부 항목");
    },
  },
  {
    title: "부가 없는 울기 론은 30부",
    run(core) {
      const value = win(core, { concealed: parseTiles("567m45p234s88s"), melds: [meldOf("chi", "234m")] }, "3p");
      expectEqual(summary(value), { yaku: ["tanyao"], han: 1, yakuman: 0, fu: 30, limit: null, points: { ron: 1000 } }, "내역");
      expectEqual(fuItems(value), ["base:20:null", "openPinfuRon:10:null"], "부 항목");
    },
  },
  {
    title: "연풍패 머리는 4부",
    run(core) {
      const value = win(core, closed("234567m234s11z45p"), "3p", { seatWind: 0, riichi: "riichi" });
      expectEqual(summary(value), { yaku: ["riichi"], han: 1, yakuman: 0, fu: 40, limit: null, points: { ron: 2000 } }, "내역");
      expectEqual(fuItems(value), ["base:20:null", "menzenRon:10:null", "pair:4:27"], "부 항목");
    },
  },
  {
    title: "론으로 완성한 각자는 명각, 쯔모면 암각",
    run(core) {
      const hand = closed("234567m234s88s33p");
      const ron = win(core, hand, "3p");
      expectEqual({ fu: ron.fu, points: ron.points, items: fuItems(ron) }, { fu: 40, points: { ron: 1300 }, items: ["base:20:null", "menzenRon:10:null", "minko:2:11"] }, "론");
      const tsumo = win(core, hand, "3p", { method: "tsumo" });
      expectEqual({ fu: tsumo.fu, points: tsumo.points, items: fuItems(tsumo) }, {
        fu: 30, points: { fromDealer: 1000, fromNonDealer: 500 }, items: ["anko:4:11", "base:20:null", "tsumo:2:null"],
      }, "쯔모");
    },
  },
  {
    title: "30부 4판은 7700점",
    run(core) {
      const value = win(core, closed(TANPIN_36P), "3p", { riichi: "riichi", doraIndicators: ["2p"] });
      expectEqual({ ...summary(value), dora: value.dora }, {
        yaku: ["pinfu", "riichi", "tanyao"], han: 4, yakuman: 0, fu: 30, limit: null, points: { ron: 7700 }, dora: { dora: 1, red: 0, ura: 0 },
      }, "내역");
    },
  },
  {
    title: "13판은 헤아림 역만",
    run(core) {
      const value = win(core, closed("2233445566778m"), "8m", { method: "tsumo", riichi: "riichi" });
      expectEqual(summary(value), {
        yaku: ["chinitsu", "menzenTsumo", "pinfu", "riichi", "ryanpeikou", "tanyao"], han: 13, yakuman: 0, fu: 20, limit: "yakuman",
        points: { fromDealer: 16000, fromNonDealer: 8000 },
      }, "내역");
    },
  },
  {
    title: "역만은 겹치고, 단기 사암각과 13면 국사는 한 배",
    run(core) {
      const stacked = win(core, closed("555666777z1122z"), "1z");
      expectEqual(summary(stacked), { yaku: ["daisangen", "tsuuiisou"], han: 0, yakuman: 2, fu: 0, limit: "yakuman", points: { ron: 64000 } }, "대삼원·자일색");
      const singleWait = win(core, closed("222m444p666s888s3m"), "3m");
      expectEqual(summary(singleWait), { yaku: ["suuankouTanki"], han: 0, yakuman: 1, fu: 0, limit: "yakuman", points: { ron: 32000 } }, "사암각 단기");
      const thirteen = win(core, closed("19m19p19s1234567z"), "1m", { seatWind: 0 });
      expectEqual(summary(thirteen), { yaku: ["kokushi13"], han: 0, yakuman: 1, fu: 0, limit: "yakuman", points: { ron: 48000 } }, "국사 13면");
    },
  },
  {
    title: "역만과 헤아림 역만이 같은 점수면 역만, 이때 도라는 0",
    run(core) {
      // 사암각 단기 = 32000. 청일색 6 + 삼암각 2 + 탕야오 1 + 리치 1 + 도라 6만 4장 = 14판도 32000
      const hand: Hand = { concealed: parseTiles("2233344055m"), melds: [meldOf("ankan", "6666m")] };
      const value = win(core, hand, "4m", { method: "tsumo", riichi: "riichi", doraIndicators: ["5m"] });
      expectEqual({ yakuman: value.yakuman, han: value.han, dora: value.dora, points: value.points }, {
        yakuman: 1, han: 0, dora: { dora: 0, red: 0, ura: 0 }, points: { fromDealer: 16000, fromNonDealer: 8000 },
      }, "내역");
    },
  },
  {
    title: "책임지불: 다른 역만과 겹치면 대삼원 1배분만, 본장은 모두 책임자",
    unverifiedRule: "복합 역만의 책임지불",
    run(core) {
      const play = () => {
        const scene = new Scene(core, compositePaoPlan, { honba: 1 }).idle(2).discard(2, "5z");
        scene.act(1, { type: "pon", use: ["5z", "5z"] }).discard(1, "1m").discard(2, "6z");
        scene.act(1, { type: "pon", use: ["6z", "6z"] }).discard(1, "4m").idle(2).discard(0, "7z");
        return scene.act(1, { type: "pon", use: ["7z", "7z"] }).discard(1, "8m");
      };
      // 대삼원 32000은 책임자 전액, 자일색은 친 16000과 자 8000씩, 본장 300은 책임자
      const tsumo = play().idle(3).passAll().act(1, { type: "tsumo" });
      expectEqual({ deltas: tsumo.result().deltas, pao: paoOf(tsumo) }, { deltas: [-48300, 64300, -8000, -8000], pao: [0] }, "쯔모");
      // 방총자는 자일색 32000 + 대삼원 절반 16000
      const ron = play().discard(2, "2z").act(1, { type: "ron" });
      expectEqual({ deltas: ron.result().deltas, pao: paoOf(ron) }, { deltas: [-16300, 64300, -48000, 0], pao: [0] }, "론");
    },
  },
  {
    title: "대삼원 책임지불: 쯔모면 혼자 냄",
    run(core) {
      const scene = daisangenTenpai(core).idle(3).passAll().act(1, { type: "tsumo" });
      expectEqual({ deltas: scene.result().deltas, pao: paoOf(scene) }, { deltas: [-32300, 32300, 0, 0], pao: [0] }, "결과");
    },
  },
  {
    title: "대삼원 책임지불: 론이면 절반씩, 본장은 책임자",
    run(core) {
      const scene = daisangenTenpai(core).discard(2, "3p").act(1, { type: "ron" });
      expectEqual({ deltas: scene.result().deltas, pao: paoOf(scene) }, { deltas: [-16300, 32300, -16000, 0], pao: [0] }, "결과");
    },
  },
  {
    title: "대사희 책임지불: 쯔모면 혼자 냄",
    run(core) {
      const scene = new Scene(core, {
        hands: ["369m28p258s45677z", "148m5p1s11223344z", "258m369p147s1236z", "369m147p258s5667z"],
        draws: "9m9p9s9s9s9p1p1p7p7s7s5p", dora: "8s",
      }).idle(2);
      for (const [tile, junk] of [["1z", "1m"], ["2z", "4m"], ["3z", "8m"]] as const) {
        scene.discard(2, tile).act(1, { type: "pon", use: [tile, tile] }).discard(1, junk);
      }
      scene.idle(2).discard(0, "4z").act(1, { type: "pon", use: ["4z", "4z"] }).discard(1, "1s").idle(3).passAll().act(1, { type: "tsumo" });
      expectEqual({ deltas: scene.result().deltas, pao: paoOf(scene) }, { deltas: [-32000, 32000, 0, 0], pao: [0] }, "결과");
    },
  },
  {
    title: "천화는 울기 없는 친의 첫 쯔모",
    run(core) {
      const scene = new Scene(core, { hands: [TANPIN_36P, "369m39p258s11667z", "147m258p147s1234z", "258m147p147s2345z"], draws: "3p" }).act(0, { type: "tsumo" });
      expectEqual(scene.result().deltas, [48000, -16000, -16000, -16000], "점수 변동");
    },
  },
  {
    title: "대기별 점수: 1삭은 리치·다마 모두 8000점, 4삭은 다마에서 역 없음",
    run(core) {
      const values = (riichi: WinContext["riichi"]) =>
        core.waitValues(closed(CHANTA_14S), [], { ...NEUTRAL_CONTEXT, riichi })
          .map(({ tile, count, ron }) => ({ tile, count, ron: ron.ok ? ron.points : ron.reason }));
      expectEqual(values("riichi"), [{ tile: "1s", count: 4, ron: { ron: 8000 } }, { tile: "4s", count: 4, ron: { ron: 1300 } }], "리치");
      expectEqual(values("none"), [{ tile: "1s", count: 4, ron: { ron: 8000 } }, { tile: "4s", count: 4, ron: "noYaku" }], "다마");
    },
  },
];

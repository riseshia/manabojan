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
  if (!value.ok) throw new ExpectationError(`和了ではない: ${value.reason}`);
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
    title: "ピンフツモは20符",
    run(core) {
      const value = win(core, closed(TANPIN_36P), "3p", { method: "tsumo" });
      expectEqual(summary(value), { yaku: ["menzenTsumo", "pinfu", "tanyao"], han: 3, yakuman: 0, fu: 20, limit: null, points: { fromDealer: 1300, fromNonDealer: 700 } }, "内訳");
      expectEqual(fuItems(value), ["base:20:null"], "符項目");
    },
  },
  {
    title: "七対子は25符",
    run(core) {
      const value = win(core, closed("1133m5577p2299s4z"), "4z");
      expectEqual(summary(value), { yaku: ["chiitoitsu"], han: 2, yakuman: 0, fu: 25, limit: null, points: { ron: 1600 } }, "内訳");
      expectEqual(fuItems(value), ["chiitoi:25:null"], "符項目");
    },
  },
  {
    title: "符のない鳴きロンは30符",
    run(core) {
      const value = win(core, { concealed: parseTiles("567m45p234s88s"), melds: [meldOf("chi", "234m")] }, "3p");
      expectEqual(summary(value), { yaku: ["tanyao"], han: 1, yakuman: 0, fu: 30, limit: null, points: { ron: 1000 } }, "内訳");
      expectEqual(fuItems(value), ["base:20:null", "openPinfuRon:10:null"], "符項目");
    },
  },
  {
    title: "連風牌の雀頭は4符",
    run(core) {
      const value = win(core, closed("234567m234s11z45p"), "3p", { seatWind: 0, riichi: "riichi" });
      expectEqual(summary(value), { yaku: ["riichi"], han: 1, yakuman: 0, fu: 40, limit: null, points: { ron: 2000 } }, "内訳");
      expectEqual(fuItems(value), ["base:20:null", "menzenRon:10:null", "pair:4:27"], "符項目");
    },
  },
  {
    title: "ロンで完成した刻子は明刻、ツモなら暗刻",
    run(core) {
      const hand = closed("234567m234s88s33p");
      const ron = win(core, hand, "3p");
      expectEqual({ fu: ron.fu, points: ron.points, items: fuItems(ron) }, { fu: 40, points: { ron: 1300 }, items: ["base:20:null", "menzenRon:10:null", "minko:2:11"] }, "ロン");
      const tsumo = win(core, hand, "3p", { method: "tsumo" });
      expectEqual({ fu: tsumo.fu, points: tsumo.points, items: fuItems(tsumo) }, {
        fu: 30, points: { fromDealer: 1000, fromNonDealer: 500 }, items: ["anko:4:11", "base:20:null", "tsumo:2:null"],
      }, "ツモ");
    },
  },
  {
    title: "30符4翻は7700点",
    run(core) {
      const value = win(core, closed(TANPIN_36P), "3p", { riichi: "riichi", doraIndicators: ["2p"] });
      expectEqual({ ...summary(value), dora: value.dora }, {
        yaku: ["pinfu", "riichi", "tanyao"], han: 4, yakuman: 0, fu: 30, limit: null, points: { ron: 7700 }, dora: { dora: 1, red: 0, ura: 0 },
      }, "内訳");
    },
  },
  {
    title: "13翻は数え役満",
    run(core) {
      const value = win(core, closed("2233445566778m"), "8m", { method: "tsumo", riichi: "riichi" });
      expectEqual(summary(value), {
        yaku: ["chinitsu", "menzenTsumo", "pinfu", "riichi", "ryanpeikou", "tanyao"], han: 13, yakuman: 0, fu: 20, limit: "yakuman",
        points: { fromDealer: 16000, fromNonDealer: 8000 },
      }, "内訳");
    },
  },
  {
    title: "役満は重なり、単騎四暗刻と13面国士は一倍",
    run(core) {
      const stacked = win(core, closed("555666777z1122z"), "1z");
      expectEqual(summary(stacked), { yaku: ["daisangen", "tsuuiisou"], han: 0, yakuman: 2, fu: 0, limit: "yakuman", points: { ron: 64000 } }, "大三元・字一色");
      const singleWait = win(core, closed("222m444p666s888s3m"), "3m");
      expectEqual(summary(singleWait), { yaku: ["suuankouTanki"], han: 0, yakuman: 1, fu: 0, limit: "yakuman", points: { ron: 32000 } }, "四暗刻単騎");
      const thirteen = win(core, closed("19m19p19s1234567z"), "1m", { seatWind: 0 });
      expectEqual(summary(thirteen), { yaku: ["kokushi13"], han: 0, yakuman: 1, fu: 0, limit: "yakuman", points: { ron: 48000 } }, "国士13面");
    },
  },
  {
    title: "役満と数え役満が同点なら役満、このときドラは0",
    run(core) {
      // 四暗刻単騎 = 32000。清一色6 + 三暗刻2 + タンヤオ1 + リーチ1 + ドラ6萬4枚 = 14翻も32000
      const hand: Hand = { concealed: parseTiles("2233344055m"), melds: [meldOf("ankan", "6666m")] };
      const value = win(core, hand, "4m", { method: "tsumo", riichi: "riichi", doraIndicators: ["5m"] });
      expectEqual({ yakuman: value.yakuman, han: value.han, dora: value.dora, points: value.points }, {
        yakuman: 1, han: 0, dora: { dora: 0, red: 0, ura: 0 }, points: { fromDealer: 16000, fromNonDealer: 8000 },
      }, "内訳");
    },
  },
  {
    title: "包: 他の役満と重なると大三元の1倍分のみ、本場は全額包",
    unverifiedRule: "複合役満の包",
    run(core) {
      const play = () => {
        const scene = new Scene(core, compositePaoPlan, { honba: 1 }).idle(2).discard(2, "5z");
        scene.act(1, { type: "pon", use: ["5z", "5z"] }).discard(1, "1m").discard(2, "6z");
        scene.act(1, { type: "pon", use: ["6z", "6z"] }).discard(1, "4m").idle(2).discard(0, "7z");
        return scene.act(1, { type: "pon", use: ["7z", "7z"] }).discard(1, "8m");
      };
      // 大三元32000は包の全額、字一色は親16000と子8000ずつ、本場300は包
      const tsumo = play().idle(3).passAll().act(1, { type: "tsumo" });
      expectEqual({ deltas: tsumo.result().deltas, pao: paoOf(tsumo) }, { deltas: [-48300, 64300, -8000, -8000], pao: [0] }, "ツモ");
      // 放銃者は字一色32000 + 大三元の半分16000
      const ron = play().discard(2, "2z").act(1, { type: "ron" });
      expectEqual({ deltas: ron.result().deltas, pao: paoOf(ron) }, { deltas: [-16300, 64300, -48000, 0], pao: [0] }, "ロン");
    },
  },
  {
    title: "大三元の包: ツモなら一人で払う",
    run(core) {
      const scene = daisangenTenpai(core).idle(3).passAll().act(1, { type: "tsumo" });
      expectEqual({ deltas: scene.result().deltas, pao: paoOf(scene) }, { deltas: [-32300, 32300, 0, 0], pao: [0] }, "結果");
    },
  },
  {
    title: "大三元の包: ロンなら折半、本場は包",
    run(core) {
      const scene = daisangenTenpai(core).discard(2, "3p").act(1, { type: "ron" });
      expectEqual({ deltas: scene.result().deltas, pao: paoOf(scene) }, { deltas: [-16300, 32300, -16000, 0], pao: [0] }, "結果");
    },
  },
  {
    title: "大四喜の包: ツモなら一人で払う",
    run(core) {
      const scene = new Scene(core, {
        hands: ["369m28p258s45677z", "148m5p1s11223344z", "258m369p147s1236z", "369m147p258s5667z"],
        draws: "9m9p9s9s9s9p1p1p7p7s7s5p", dora: "8s",
      }).idle(2);
      for (const [tile, junk] of [["1z", "1m"], ["2z", "4m"], ["3z", "8m"]] as const) {
        scene.discard(2, tile).act(1, { type: "pon", use: [tile, tile] }).discard(1, junk);
      }
      scene.idle(2).discard(0, "4z").act(1, { type: "pon", use: ["4z", "4z"] }).discard(1, "1s").idle(3).passAll().act(1, { type: "tsumo" });
      expectEqual({ deltas: scene.result().deltas, pao: paoOf(scene) }, { deltas: [-32000, 32000, 0, 0], pao: [0] }, "結果");
    },
  },
  {
    title: "天和は鳴きのない親の第一ツモ",
    run(core) {
      const scene = new Scene(core, { hands: [TANPIN_36P, "369m39p258s11667z", "147m258p147s1234z", "258m147p147s2345z"], draws: "3p" }).act(0, { type: "tsumo" });
      expectEqual(scene.result().deltas, [48000, -16000, -16000, -16000], "点数変動");
    },
  },
  {
    title: "待ちごとの点数: 1索はリーチ・ダマとも8000点、4索はダマで役なし",
    run(core) {
      const values = (riichi: WinContext["riichi"]) =>
        core.waitValues(closed(CHANTA_14S), [], { ...NEUTRAL_CONTEXT, riichi })
          .map(({ tile, count, ron }) => ({ tile, count, ron: ron.ok ? ron.points : ron.reason }));
      expectEqual(values("riichi"), [{ tile: "1s", count: 4, ron: { ron: 8000 } }, { tile: "4s", count: 4, ron: { ron: 1300 } }], "リーチ");
      expectEqual(values("none"), [{ tile: "1s", count: 4, ron: { ron: 8000 } }, { tile: "4s", count: 4, ron: "noYaku" }], "ダマ");
    },
  },
];

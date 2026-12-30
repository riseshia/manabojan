import { describe, expect, it } from "vitest";
import type { Hand, WinContext, WinValue } from "../contract/types.ts";
import { core } from "./index.ts";
import { context, hand, meld } from "./testing/tiles.ts";

function win(target: Hand, tile: string, ctx: Partial<WinContext> = {}): WinValue {
  const value = core.evaluateWin(target, tile, context(ctx));
  if (!value.ok) throw new Error(value.reason);
  return value;
}

const yakuIds = (value: WinValue) => value.yaku.map(({ id }) => id);
const fuOf = (value: WinValue) => value.fuItems.map(({ id, fu }) => `${id}${fu}`);

describe("シャンテンと有効牌", () => {
  it("和了形は-1、テンパイは0", () => {
    expect(core.shanten(hand("123m456p789s11222z")).min).toBe(-1);
    expect(core.shanten(hand("123m456p789s1122z")).min).toBe(0);
  });

  it("副露があると七対子と国士はnull", () => {
    expect(core.shanten(hand("456p789s1122z", meld("chi", "123m")))).toEqual({
      min: 0, standard: 0, chiitoi: null, kokushi: null,
    });
  });

  it("七対子は同じ牌4枚を対子一つとしてのみ数える", () => {
    expect(core.shanten(hand("1111m22p33s44z556z")).chiitoi).toBe(2);
  });

  it("待ち牌を手で使い切ると形はテンパイだが待ちはない", () => {
    const target = hand("234567p789s1111z");
    expect(core.shanten(target).min).toBe(0);
    expect(core.waits(target)).toEqual([]);
  });

  it("副露に4枚使った牌は待ちに残る", () => {
    expect(core.waits(hand("23m456p789s55z", meld("ankan", "1111m")))).toEqual([0, 3]);
  });

  it("有効牌から自分の手と見えている牌を引く", () => {
    const visible = new Array<number>(34).fill(0);
    visible[0] = 4;
    visible[3] = 1;
    expect(core.ukeire(hand("23m444p456p78955s"), visible)).toEqual({
      shanten: 0, tiles: [{ kind: 3, count: 3 }], total: 3,
    });
  });
});

describe("役と点数", () => {
  it("契約の例: ロンで三色とチャンタが付く5翻", () => {
    expect(win(hand("123m789m123p55z23s"), "1s", { riichi: "riichi" })).toEqual({
      ok: true,
      yaku: [{ id: "riichi", han: 1 }, { id: "chanta", han: 2 }, { id: "sanshokuDoujun", han: 2 }],
      dora: { dora: 0, red: 0, ura: 0 },
      han: 5,
      yakuman: 0,
      fu: 40,
      fuItems: [
        { id: "base", fu: 20, kind: null }, { id: "menzenRon", fu: 10, kind: null }, { id: "pair", fu: 2, kind: 31 },
      ],
      limit: "mangan",
      points: { ron: 8000 },
    });
  });

  it("待ちごとに値が違い、ダマでは安目に役がない", () => {
    const target = hand("123m789m123p55z23s");
    const riichi = core.waitValues(target, [], context({ riichi: "riichi" }));
    expect(riichi.map(({ tile, count, ron }) => [tile, count, ron.ok && ron.points])).toEqual([
      ["1s", 4, { ron: 8000 }], ["4s", 4, { ron: 1300 }],
    ]);
    const dama = core.waitValues(target, ["4s"], context());
    expect(dama[0]!.ron).toMatchObject({ points: { ron: 8000 } });
    expect(dama[1]).toMatchObject({ count: 3, ron: { ok: false, reason: "noYaku" } });
  });

  it("赤5と通常の5を別に出し、残っていない方は除く", () => {
    const target = hand("46m234p234s567s88s");
    expect(core.waitValues(target, [], context()).map(({ tile, count }) => [tile, count])).toEqual([
      ["0m", 1], ["5m", 3],
    ]);
    expect(core.waitValues(target, ["0m"], context()).map(({ tile }) => tile)).toEqual(["5m"]);
  });

  it("ピンフツモは20符", () => {
    const value = win(hand("23m456p678s23488s"), "4m", { method: "tsumo" });
    expect(yakuIds(value)).toEqual(["menzenTsumo", "pinfu", "tanyao"]);
    expect(fuOf(value)).toEqual(["base20"]);
    expect(value.points).toEqual({ fromDealer: 1300, fromNonDealer: 700 });
  });

  it("七対子は25符", () => {
    const value = win(hand("1133m5577p2299s1z"), "1z");
    expect([value.han, value.fu, value.points]).toEqual([2, 25, { ron: 1600 }]);
  });

  it("鳴いて符のないロンは30符", () => {
    const value = win(hand("23m456p678s88s", meld("chi", "234s")), "4m");
    expect(fuOf(value)).toEqual(["base20", "openPinfuRon10"]);
    expect(value.points).toEqual({ ron: 1000 });
  });

  it("連風牌の雀頭は4符", () => {
    const target = hand("23m456p678s234s11z");
    const pairFu = (seatWind: 0 | 1, roundWind: 0 | 1) =>
      win(target, "4m", { riichi: "riichi", seatWind, roundWind }).fuItems.find(({ id }) => id === "pair")?.fu;
    expect([pairFu(0, 0), pairFu(1, 0), pairFu(0, 1), pairFu(1, 1)]).toEqual([4, 2, 2, undefined]);
  });

  it("ロンで完成した刻子は明刻、ツモなら暗刻", () => {
    const target = hand("22m88s234p345p567s");
    expect(fuOf(win(target, "2m"))).toEqual(["base20", "menzenRon10", "minko2"]);
    expect(fuOf(win(target, "2m", { method: "tsumo" }))).toEqual(["base20", "tsumo2", "anko4"]);
  });

  it("槓子の符は明槓と暗槓、中張牌と么九牌で異なる", () => {
    const target = hand("23m55p", meld("minkan", "2222s"), meld("ankan", "9999s"), meld("pon", "555z"));
    expect(fuOf(win(target, "4m"))).toEqual(["base20", "minko4", "minkan8", "ankan32"]);
  });

  it("30符4翻は切り上げない", () => {
    const value = win(hand("23m456p678s23488s"), "4m", { riichi: "riichi", doraIndicators: ["5p"] });
    expect([value.han, value.fu, value.limit, value.points]).toEqual([4, 30, null, { ron: 7700 }]);
  });

  it("ドラで13翻を超えると数え役満で倍数は0", () => {
    const value = win(hand("22233344m55m678m"), "4m", { riichi: "riichi", doraIndicators: ["1m", "2m"] });
    expect(value.han).toBeGreaterThanOrEqual(13);
    expect([value.yakuman, value.limit, value.points]).toEqual([0, "yakuman", { ron: 32000 }]);
  });

  it("役満は複合し、単騎四暗刻も1倍", () => {
    const value = win(hand("111222333z555z6z"), "6z", { seatWind: 0 });
    expect(yakuIds(value)).toEqual(["suuankouTanki", "tsuuiisou"]);
    expect([value.han, value.fu, value.fuItems, value.points]).toEqual([0, 0, [], { ron: 96000 }]);
  });

  it("国士13面と純正九蓮も1倍", () => {
    expect(win(hand("19m19p19s1234567z"), "1z")).toMatchObject({ yaku: [{ id: "kokushi13", han: 0 }], yakuman: 1 });
    expect(win(hand("1112345678999m"), "5m")).toMatchObject({ yaku: [{ id: "chuuren9", han: 0 }], yakuman: 1 });
    expect(win(hand("1112234567899m"), "9m")).toMatchObject({ yaku: [{ id: "chuuren", han: 0 }], yakuman: 1 });
  });

  it("喰いタンあり、門前でなければピンフと一盃口はない", () => {
    expect(yakuIds(win(hand("23m456p678s88s", meld("chi", "234m")), "4m"))).toEqual(["tanyao"]);
  });

  it("嶺上開花は一発、海底と複合しない", () => {
    const target = hand("23m456p678s55z", meld("ankan", "1111z"));
    const value = win(target, "4m", { method: "tsumo", riichi: "riichi", ippatsu: true, rinshan: true, lastTile: true });
    expect(yakuIds(value)).toEqual(["riichi", "menzenTsumo", "yakuhaiRound", "rinshan"]);
  });

  it("リーチでなければ裏ドラを無視し、赤5はドラと重ねて数える", () => {
    const target = hand("23m406p678s23488s");
    const ctx = { doraIndicators: ["4p"], uraIndicators: ["7s"] };
    expect(win(target, "4m", ctx).dora).toEqual({ dora: 1, red: 1, ura: 0 });
    expect(win(target, "4m", { ...ctx, riichi: "riichi" }).dora).toEqual({ dora: 1, red: 1, ura: 3 });
  });

  it("同じ形から最も高い解釈を選ぶ", () => {
    expect(yakuIds(win(hand("112233m778899p5s"), "5s"))).toEqual(["ryanpeikou"]);
    expect(yakuIds(win(hand("11122233m44p678s"), "3m", { method: "tsumo" }))).toContain("sanankou");
  });

  it("点数が同じなら数え役満より役満を選ぶ", () => {
    const value = win(hand("2233344555m", meld("ankan", "6666m")), "4m", {
      method: "tsumo", riichi: "riichi", rinshan: true, doraIndicators: ["1m", "2m"],
    });
    expect([value.yakuman, yakuIds(value)]).toEqual([1, ["suuankou"]]);
  });

  it("和了形でなければnotComplete、役がなければnoYaku", () => {
    const target = hand("23m456p678s99s", meld("chi", "234s"));
    expect(core.evaluateWin(target, "9m", context())).toEqual({ ok: false, reason: "notComplete" });
    expect(core.evaluateWin(target, "4m", context())).toEqual({ ok: false, reason: "noYaku" });
  });
});

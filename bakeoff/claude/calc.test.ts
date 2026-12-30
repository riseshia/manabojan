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

describe("샹텐과 유효패", () => {
  it("화료형은 -1, 텐파이는 0이다", () => {
    expect(core.shanten(hand("123m456p789s11222z")).min).toBe(-1);
    expect(core.shanten(hand("123m456p789s1122z")).min).toBe(0);
  });

  it("후로가 있으면 치또이와 국사는 null이다", () => {
    expect(core.shanten(hand("456p789s1122z", meld("chi", "123m")))).toEqual({
      min: 0, standard: 0, chiitoi: null, kokushi: null,
    });
  });

  it("치또이는 같은 패 4장을 또이쯔 하나로만 센다", () => {
    expect(core.shanten(hand("1111m22p33s44z556z")).chiitoi).toBe(2);
  });

  it("기다리는 패를 손에 다 쓰면 모양은 텐파이지만 대기는 없다", () => {
    const target = hand("234567p789s1111z");
    expect(core.shanten(target).min).toBe(0);
    expect(core.waits(target)).toEqual([]);
  });

  it("후로에 4장을 쓴 패는 대기에 남는다", () => {
    expect(core.waits(hand("23m456p789s55z", meld("ankan", "1111m")))).toEqual([0, 3]);
  });

  it("유효패에서 내 손과 보이는 패를 뺀다", () => {
    const visible = new Array<number>(34).fill(0);
    visible[0] = 4;
    visible[3] = 1;
    expect(core.ukeire(hand("23m444p456p78955s"), visible)).toEqual({
      shanten: 0, tiles: [{ kind: 3, count: 3 }], total: 3,
    });
  });
});

describe("역과 점수", () => {
  it("계약의 예: 론으로 삼색과 찬타가 붙는 5판", () => {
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

  it("대기마다 값이 다르고, 다마에서는 싼 쪽에 역이 없다", () => {
    const target = hand("123m789m123p55z23s");
    const riichi = core.waitValues(target, [], context({ riichi: "riichi" }));
    expect(riichi.map(({ tile, count, ron }) => [tile, count, ron.ok && ron.points])).toEqual([
      ["1s", 4, { ron: 8000 }], ["4s", 4, { ron: 1300 }],
    ]);
    const dama = core.waitValues(target, ["4s"], context());
    expect(dama[0]!.ron).toMatchObject({ points: { ron: 8000 } });
    expect(dama[1]).toMatchObject({ count: 3, ron: { ok: false, reason: "noYaku" } });
  });

  it("적5와 보통 5를 따로 내고, 남지 않은 쪽은 뺀다", () => {
    const target = hand("46m234p234s567s88s");
    expect(core.waitValues(target, [], context()).map(({ tile, count }) => [tile, count])).toEqual([
      ["0m", 1], ["5m", 3],
    ]);
    expect(core.waitValues(target, ["0m"], context()).map(({ tile }) => tile)).toEqual(["5m"]);
  });

  it("핑후 쯔모는 20부다", () => {
    const value = win(hand("23m456p678s23488s"), "4m", { method: "tsumo" });
    expect(yakuIds(value)).toEqual(["menzenTsumo", "pinfu", "tanyao"]);
    expect(fuOf(value)).toEqual(["base20"]);
    expect(value.points).toEqual({ fromDealer: 1300, fromNonDealer: 700 });
  });

  it("치또이는 25부다", () => {
    const value = win(hand("1133m5577p2299s1z"), "1z");
    expect([value.han, value.fu, value.points]).toEqual([2, 25, { ron: 1600 }]);
  });

  it("울어서 부가 없는 론은 30부다", () => {
    const value = win(hand("23m456p678s88s", meld("chi", "234s")), "4m");
    expect(fuOf(value)).toEqual(["base20", "openPinfuRon10"]);
    expect(value.points).toEqual({ ron: 1000 });
  });

  it("연풍패 머리는 4부다", () => {
    const target = hand("23m456p678s234s11z");
    const pairFu = (seatWind: 0 | 1, roundWind: 0 | 1) =>
      win(target, "4m", { riichi: "riichi", seatWind, roundWind }).fuItems.find(({ id }) => id === "pair")?.fu;
    expect([pairFu(0, 0), pairFu(1, 0), pairFu(0, 1), pairFu(1, 1)]).toEqual([4, 2, 2, undefined]);
  });

  it("론으로 완성한 커쯔는 명커, 쯔모면 안커다", () => {
    const target = hand("22m88s234p345p567s");
    expect(fuOf(win(target, "2m"))).toEqual(["base20", "menzenRon10", "minko2"]);
    expect(fuOf(win(target, "2m", { method: "tsumo" }))).toEqual(["base20", "tsumo2", "anko4"]);
  });

  it("깡쯔의 부는 명깡과 안깡, 중장패와 요구패가 다르다", () => {
    const target = hand("23m55p", meld("minkan", "2222s"), meld("ankan", "9999s"), meld("pon", "555z"));
    expect(fuOf(win(target, "4m"))).toEqual(["base20", "minko4", "minkan8", "ankan32"]);
  });

  it("30부 4판은 절상하지 않는다", () => {
    const value = win(hand("23m456p678s23488s"), "4m", { riichi: "riichi", doraIndicators: ["5p"] });
    expect([value.han, value.fu, value.limit, value.points]).toEqual([4, 30, null, { ron: 7700 }]);
  });

  it("도라로 13판을 넘으면 카조에 역만이고 배수는 0이다", () => {
    const value = win(hand("22233344m55m678m"), "4m", { riichi: "riichi", doraIndicators: ["1m", "2m"] });
    expect(value.han).toBeGreaterThanOrEqual(13);
    expect([value.yakuman, value.limit, value.points]).toEqual([0, "yakuman", { ron: 32000 }]);
  });

  it("역만은 복합하고 단기 사암커도 1배다", () => {
    const value = win(hand("111222333z555z6z"), "6z", { seatWind: 0 });
    expect(yakuIds(value)).toEqual(["suuankouTanki", "tsuuiisou"]);
    expect([value.han, value.fu, value.fuItems, value.points]).toEqual([0, 0, [], { ron: 96000 }]);
  });

  it("국사 13면과 순정구련도 1배다", () => {
    expect(win(hand("19m19p19s1234567z"), "1z")).toMatchObject({ yaku: [{ id: "kokushi13", han: 0 }], yakuman: 1 });
    expect(win(hand("1112345678999m"), "5m")).toMatchObject({ yaku: [{ id: "chuuren9", han: 0 }], yakuman: 1 });
    expect(win(hand("1112234567899m"), "9m")).toMatchObject({ yaku: [{ id: "chuuren", han: 0 }], yakuman: 1 });
  });

  it("쿠이탕이 있고, 멘젠이 아니면 핑후와 이페코가 없다", () => {
    expect(yakuIds(win(hand("23m456p678s88s", meld("chi", "234m")), "4m"))).toEqual(["tanyao"]);
  });

  it("영상개화는 일발, 해저와 복합하지 않는다", () => {
    const target = hand("23m456p678s55z", meld("ankan", "1111z"));
    const value = win(target, "4m", { method: "tsumo", riichi: "riichi", ippatsu: true, rinshan: true, lastTile: true });
    expect(yakuIds(value)).toEqual(["riichi", "menzenTsumo", "yakuhaiRound", "rinshan"]);
  });

  it("리치가 아니면 뒷도라를 무시하고, 적5는 도라와 겹쳐 센다", () => {
    const target = hand("23m406p678s23488s");
    const ctx = { doraIndicators: ["4p"], uraIndicators: ["7s"] };
    expect(win(target, "4m", ctx).dora).toEqual({ dora: 1, red: 1, ura: 0 });
    expect(win(target, "4m", { ...ctx, riichi: "riichi" }).dora).toEqual({ dora: 1, red: 1, ura: 3 });
  });

  it("같은 모양에서 가장 비싼 해석을 고른다", () => {
    expect(yakuIds(win(hand("112233m778899p5s"), "5s"))).toEqual(["ryanpeikou"]);
    expect(yakuIds(win(hand("11122233m44p678s"), "3m", { method: "tsumo" }))).toContain("sanankou");
  });

  it("점수가 같으면 카조에 역만보다 역만을 고른다", () => {
    const value = win(hand("2233344555m", meld("ankan", "6666m")), "4m", {
      method: "tsumo", riichi: "riichi", rinshan: true, doraIndicators: ["1m", "2m"],
    });
    expect([value.yakuman, yakuIds(value)]).toEqual([1, ["suuankou"]]);
  });

  it("화료 모양이 아니면 notComplete, 역이 없으면 noYaku다", () => {
    const target = hand("23m456p678s99s", meld("chi", "234s"));
    expect(core.evaluateWin(target, "9m", context())).toEqual({ ok: false, reason: "notComplete" });
    expect(core.evaluateWin(target, "4m", context())).toEqual({ ok: false, reason: "noYaku" });
  });
});

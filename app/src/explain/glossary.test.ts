import { core } from "@core";
import type { Meld, WinContext, YakuId } from "@contract";
import { expect, test } from "vitest";
import { parse } from "../advisor/testing/position";
import { GLOSSARY, TERM_FACTS, type TermId, glossaryOf } from "./glossary";
import { koLine, line, plainText, rubyOf, term, tile } from "./inline";
import { shantenName, yakuName } from "./names";
import { factsOf } from "./testing/checks";
import { YAKU_RUBIES } from "./yaku";

type Win = { concealed: string; melds?: Meld[]; tile: string; ctx?: Partial<WinContext> };

function meld(text: string, isConcealed = false): Meld {
  const tiles = parse(text);
  if (isConcealed) return { type: "ankan", tiles, calledTile: null, from: null, seq: null };
  return { type: tiles.length === 4 ? "minkan" : tiles[0] === tiles[1] ? "pon" : "chi", tiles, calledTile: tiles[0]!, from: 0, seq: null };
}

/** アガれない手なら空 */
function yakuOf({ concealed, melds = [], tile, ctx }: Win) {
  const value = core.evaluateWin({ concealed: parse(concealed), melds }, tile, {
    method: "ron", seatWind: 1, roundWind: 0, riichi: "none", ippatsu: false, rinshan: false, chankan: false,
    lastTile: false, firstTurn: false, doraIndicators: [], uraIndicators: [], ...ctx,
  });
  return value.ok ? value.yaku : [];
}
const pair = (closed: string, called: string, melds: Meld[], tile: string, ctx?: Partial<WinContext>): [Win, Win] =>
  [{ concealed: closed, tile, ctx }, { concealed: called, melds, tile, ctx }];
const plain = (ctx?: Partial<WinContext>) => pair("123m456p789234s1z", "456p789234s1z", [meld("123m")], "1z", ctx);
const plainCalled = plain()[1];
const honorTriplet = (honor: number) => pair(`123m456p78s99p${`${honor}`.repeat(3)}z`, "123m456p78s99p", [meld(`${`${honor}`.repeat(3)}z`)], "9s");

/** 門前の手と、鳴いた手 */
const WINS: Partial<Record<YakuId, [closed: Win, called: Win]>> = {
  // 鳴いた手ではリーチできないので、鳴いた側はリーチしていない手を置く
  riichi: [plain({ riichi: "riichi" })[0], plainCalled],
  doubleRiichi: [plain({ riichi: "double" })[0], plainCalled],
  ippatsu: [plain({ riichi: "riichi", ippatsu: true })[0], plainCalled],
  menzenTsumo: plain({ method: "tsumo" }),
  pinfu: pair("12399m456p78234s", "99m456p78234s", [meld("123m")], "9s"),
  tanyao: pair("2345m456p678345s", "5m456p678345s", [meld("234m")], "5m"),
  iipeikou: pair("456m112233p789s1z", "112233p789s1z", [meld("456m")], "1z"),
  ryanpeikou: pair("112233p445566s1z", "123p445566s1z", [meld("123p")], "1z"),
  yakuhaiHaku: honorTriplet(5),
  yakuhaiHatsu: honorTriplet(6),
  yakuhaiChun: honorTriplet(7),
  yakuhaiSeat: honorTriplet(2),
  yakuhaiRound: honorTriplet(1),
  sanshokuDoujun: pair("234m234p234789s1z", "234p234789s1z", [meld("234m")], "1z"),
  sanshokuDoukou: pair("555m555p555789s1z", "555p555789s1z", [meld("555m")], "1z"),
  ittsuu: pair("456p123456789s1z", "456p456789s1z", [meld("123s")], "1z"),
  toitoi: pair("22299m555p888s44z", "99m555p888s44z", [meld("222m")], "4z"),
  chiitoitsu: pair("1133m5577p2299s1z", "1133m5577p11z", [meld("222s")], "1z"),
  sanankou: pair("222m555p123888s4z", "222m555p888s4z", [meld("123s")], "4z"),
  sankantsu: [
    { concealed: "123s4z", melds: [meld("2222m", true), meld("5555p", true), meld("8888s", true)], tile: "4z" },
    { concealed: "123s4z", melds: [meld("2222m"), meld("5555p"), meld("8888s")], tile: "4z" },
  ],
  shousangen: pair("123m45p55566677z", "123m45p66677z", [meld("555z")], "6p"),
  chanta: pair("123m789p1239s444z", "789p1239s444z", [meld("123m")], "9s"),
  junchan: pair("1123m789p123789s", "1123m123789s", [meld("789p")], "1m"),
  honroutou: pair("111m999p11199s44z", "999p11199s44z", [meld("111m")], "4z"),
  honitsu: pair("1234567899s444z", "4567899s444z", [meld("123s")], "9s"),
  chinitsu: pair("1223344567899s", "2344567899s", [meld("123s")], "9s"),
  rinshan: [
    { concealed: "456p789234s1z", melds: [meld("1111m", true)], tile: "1z", ctx: { method: "tsumo", rinshan: true } },
    { concealed: "456p789234s1z", melds: [meld("1111m")], tile: "1z", ctx: { method: "tsumo", rinshan: true } },
  ],
  chankan: plain({ chankan: true }),
  haitei: plain({ method: "tsumo", lastTile: true }),
  houtei: plain({ lastTile: true }),
};
const wins = Object.entries(WINS) as [YakuId, [Win, Win]][];
const termOf = (id: YakuId) => (yakuName(id, 1, 0)[0] as { id: TermId }).id;

test.each(wins)("%s: 窓に出す翻数が、実際の計算と同じ", (id, [closed, called]) => {
  const hanIn = (win: Win) => yakuOf(win).find((each) => each.id === id)?.han ?? null;
  expect({ closed: hanIn(closed), called: hanIn(called) }).toEqual(TERM_FACTS[termOf(id)]!.han);
});

test("役満のほかのすべての役に、翻数と意味がある", () => {
  const named = (Object.keys(YAKU_RUBIES.ja) as YakuId[]).filter((id) => termOf(id) !== "yakuman");
  expect(named.sort()).toEqual(wins.map(([id]) => id).sort());
  const withHan = Object.entries(TERM_FACTS).filter(([, { han }]) => han).map(([id]) => id);
  expect(withHan.sort()).toEqual([...new Set(named.map(termOf))].sort());
});

test("韓国語の役の名前と読みは、精算と同じ", () => {
  for (const [id] of wins) {
    if (termOf(id) !== "yakuhai") expect(glossaryOf("ko")[termOf(id)]).toMatchObject(YAKU_RUBIES.ko[id]);
  }
});

test("韓国語の意味は해요体の文で、使わないと決めた밀다と、区切りのない四桁の点数がない", () => {
  for (const { meaning } of Object.values(glossaryOf("ko"))) {
    for (const sentence of meaning.split(/(?<=\.) /)) expect(sentence).toMatch(/요\.$/);
    expect(meaning).not.toMatch(/밀지|밀어|밀기|\d{4}/);
  }
});

test("日本語の意味は体言止めか常体で、最後に句点を付けず、点数を区切らない", () => {
  for (const { meaning } of Object.values(GLOSSARY)) expect(meaning).not.toMatch(/。$|です|ます|\d,\d/);
});

test("画面に出す形を差し替えた用語は、見た目と読みと助詞が差し替えた形に合う", () => {
  const chun = term("yakuhai", tile("7z"));
  expect([rubyOf(chun), rubyOf(chun, "ko")]).toEqual([{ text: "中", reading: "チュン" }, { text: "중", reading: "춘" }]);
  expect(factsOf([chun])).toEqual(["7z"]);
  expect(plainText(koLine`${term("yakuhai", tile("6z"))}[을] 노려요.`, "ko")).toBe("발을 노려요.");
  expect(plainText(koLine`${shantenName(4, "ko")}[이에요].`, "ko")).toBe("스샹텐이에요.");
  expect(plainText(line`${shantenName(4)}です。`)).toBe("4シャンテンです。");
  expect(shantenName(4)[0]).toMatchObject({ t: "term", id: "shanten" });
});

test("日本語では「期待点数」と書き、「期待点」で止めない", () => {
  for (const { text, meaning } of Object.values(GLOSSARY)) expect(text + meaning).not.toMatch(/期待点(?!数)|期待点数数/);
});

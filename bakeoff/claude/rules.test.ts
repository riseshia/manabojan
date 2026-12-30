import { describe, expect, it } from "vitest";
import type { Action, PlayerIndex } from "../contract/types.ts";
import { core } from "./index.ts";
import { Table } from "./testing/table.ts";
import { planWall, setup } from "./testing/tiles.ts";

const RON: Action = { type: "ron" };
// 么九牌13種が一枚ずつある手
const YAOCHU = "19m19p19s1234567z";
// 3萬嵌張待ち、タンヤオのみなのでダマのロンは40符1翻1300点
const WAIT_3M_A = "24m345p678p567s22s";
const WAIT_3M_B = "24m456p345s678m55m";
const WAIT_3M_C = "24m234p567p345s88s";

const kinds = (actions: Action[]) => actions.map(({ type }) => type).sort();
const discardable = (table: Table, player: PlayerIndex) =>
  table.legal(player, "discard").map((action) => (action.type === "discard" ? action.tile : ""));

describe("応答", () => {
  const discard3m = (responses: Partial<Record<PlayerIndex, Action>>) =>
    new Table({ hands: ["3m19p19s1234567z1p", "12m999m147p147s55z", "33m1258p258s3456z", WAIT_3M_C], draws: { 1: "9p" } })
      .discard(0, "3m", responses);
  const chi: Action = { type: "chi", use: ["1m", "2m"] };
  const pon: Action = { type: "pon", use: ["3m", "3m"] };

  it("ロンはポンとチーより優先", () => {
    const { result } = discard3m({ 1: chi, 2: pon, 3: RON });
    expect(result?.outcome).toMatchObject({ type: "win", wins: [{ winner: 3, from: 0, tile: "3m" }] });
    expect(result?.deltas).toEqual([-1300, 0, 0, 1300]);
    expect([result?.dealerContinues, result?.nextHonba]).toEqual([false, 0]);
  });

  it("ポンはチーより優先し、全員パスでチーが成立", () => {
    expect(discard3m({ 1: chi, 2: pon }).turn()).toBe(2);
    expect(discard3m({ 1: chi }).view(1).players[1].melds).toEqual([
      { type: "chi", tiles: ["1m", "2m", "3m"], calledTile: "3m", from: 0, seq: null },
    ]);
  });

  it("ダブロンの本場と供託は放銃者の次の番に近い人が受け取る", () => {
    const table = new Table(
      { hands: ["3m19p19s1234567z1p", WAIT_3M_A, undefined, WAIT_3M_C], draws: { 1: "9p" } },
      { honba: 2, deposits: 1, scores: [24000, 25000, 25000, 25000] },
    ).discard(0, "3m", { 1: RON, 3: RON });
    expect(table.result).toMatchObject({
      outcome: {
        wins: [
          { winner: 1, payments: [-1900, 2900, 0, 0] },
          { winner: 3, payments: [-1300, 0, 0, 1300] },
        ],
      },
      deltas: [-3200, 2900, 0, 1300],
      deposits: 0,
    });
  });

  it("宣言牌で三家和なら流局でリーチ棒は出さない", () => {
    const table = new Table(
      { hands: ["3m123789p111789s", WAIT_3M_A, WAIT_3M_B, WAIT_3M_C], draws: { 1: "1z" }, dora: "9m", ura: "9m" },
    ).riichi(0, "3m", { 1: RON, 2: RON, 3: RON });
    expect(table.result).toEqual({
      outcome: { type: "abort", reason: "sanchahou" },
      deltas: [0, 0, 0, 0], scores: [25000, 25000, 25000, 25000], deposits: 0, dealerContinues: true, nextHonba: 1,
    });
  });

  it("宣言牌で放銃すると供託はない", () => {
    const table = new Table({ hands: ["3m123789p111789s", WAIT_3M_A], draws: { 1: "1z" } }).riichi(0, "3m", { 1: RON });
    expect(table.result).toMatchObject({ deltas: [-1300, 1300, 0, 0], deposits: 0 });
  });

  it("槍槓は一発と複合し、応答はロンとパスのみ", () => {
    const table = new Table({
      hands: ["33m19p19s1234567z", WAIT_3M_A],
      draws: { 1: "9p", 2: "9m", 3: "9m", 4: "3m", 5: "9m", 6: "8m", 7: "8m", 8: "3m" },
    })
      .tsumogiri(3)
      .discard(3, "3m", { 0: { type: "pon", use: ["3m", "3m"] } })
      .discard(0, "1p")
      .riichi(1, "9m")
      .tsumogiri(2)
      .act(0, { type: "kakan", tile: "3m" });
    expect(kinds(table.legal(1))).toEqual(["pass", "ron"]);
    expect(table.view(1).respondingTo).toEqual({ from: 0, tile: "3m", kind: "kakan", seq: 8 });
    table.respond({ 1: RON });
    expect(table.result?.outcome).toMatchObject({
      wins: [{ value: { yaku: [{ id: "riichi" }, { id: "ippatsu" }, { id: "tanyao" }, { id: "chankan" }] } }],
    });
    expect(table.result?.deltas).toEqual([-8000, 8000, 0, 0]);
  });

  it("暗槓には国士無双でもロンできない", () => {
    const table = new Table({ hands: ["111m258p369s1123z", "9m19p19s12345677z"], draws: { 1: "1m" } })
      .act(0, { type: "ankan", kind: 0 });
    expect(table.turn()).toBe(0);
    expect(table.view(1).furiten.temporary).toBe(false);
  });
});

describe("フリテン", () => {
  // 3萬-6萬待ち、タンヤオ
  const RYANMEN = "45m345p678p567s22s";

  it("待ちの一つを捨てていれば、鳴かれていても他の待ちもロンできない", () => {
    const table = new Table({
      hands: [undefined, RYANMEN, undefined, "66m19p19s1234567z"],
      draws: { 1: "9m", 2: "6m", 3: "3m" },
    })
      .tsumogiri()
      .discard(1, "6m", { 3: { type: "pon", use: ["6m", "6m"] } });
    expect(table.view(1).players[1].river[0]).toMatchObject({ tile: "6m", calledBy: 3 });
    expect(table.view(1).furiten).toEqual({ discard: true, temporary: false, riichi: false });
    table.discard(3, "1p").act(0, { type: "discard", tile: "3m", tsumogiri: true, riichi: false });
    expect(table.legal(1, "ron")).toEqual([]);
  });

  it("同巡フリテンは次の自分のツモ後の打牌で解ける", () => {
    const table = new Table({
      hands: [YAOCHU, WAIT_3M_A],
      draws: { 1: "9m", 2: "9m", 3: "9p", 4: "3m", 5: "3m", 6: "9p", 7: "3m" },
    }).tsumogiri(3).discard(3, "3m");
    expect(table.view(1).furiten.temporary).toBe(true);
    table.act(0, { type: "discard", tile: "3m", tsumogiri: true, riichi: false });
    expect(table.legal(1, "ron")).toEqual([]);
    table.respond();
    expect(table.view(1).furiten.temporary).toBe(true);
    table.tsumogiri();
    expect(table.view(1).furiten.temporary).toBe(false);
    table.act(2, { type: "discard", tile: "3m", tsumogiri: true, riichi: false });
    expect(table.legal(1, "ron")).toEqual([RON]);
  });

  it("役がなく和了れない牌が通っても同巡フリテン", () => {
    const table = new Table({ hands: ["3m19p19s1234567z1p", "24m123p678p567s22s"], draws: { 1: "9p" } })
      .act(0, { type: "discard", tile: "3m", tsumogiri: false, riichi: false });
    expect(table.legal(1, "ron")).toEqual([]);
    expect(table.respond().view(1).furiten).toEqual({ discard: false, temporary: true, riichi: false });
  });

  it("鳴いた後の打牌では解けない", () => {
    const table = new Table({
      hands: [YAOCHU, "24m345678p22277s"],
      draws: { 1: "9m", 2: "9m", 3: "9p", 4: "3m", 5: "7s", 6: "3m" },
    })
      .tsumogiri(3)
      .discard(3, "3m")
      .discard(0, "7s", { 1: { type: "pon", use: ["7s", "7s"] } })
      .discard(1, "2s");
    expect(table.view(1).furiten.temporary).toBe(true);
    table.act(2, { type: "discard", tile: "3m", tsumogiri: true, riichi: false });
    expect(table.legal(1, "ron")).toEqual([]);
  });

  it("リーチ後に見逃すと最後までロンできないがツモは可能", () => {
    const table = new Table({
      hands: [YAOCHU, WAIT_3M_A],
      draws: { 1: "9m", 2: "9m", 3: "3m", 4: "9p", 5: "9p", 6: "1s", 7: "3m", 8: "1s", 9: "9m", 10: "3m" },
    })
      .tsumogiri()
      .riichi(1, "9m")
      .discard(2, "3m")
      .tsumogiri(3);
    expect(table.view(1).furiten).toEqual({ discard: false, temporary: false, riichi: true });
    table.act(2, { type: "discard", tile: "3m", tsumogiri: true, riichi: false });
    expect(table.legal(1, "ron")).toEqual([]);
    table.respond().tsumogiri(2);
    expect(kinds(table.legal(1))).toEqual(["discard", "tsumo"]);
  });
});

describe("リーチ", () => {
  it("1000点未満ならできず、1000点ならできる", () => {
    const canRiichi = (score: number) => {
      const table = new Table(
        { hands: [WAIT_3M_A], draws: { 1: "9m" } },
        { scores: [score, 50000 - score, 25000, 25000] },
      );
      return table.legal(0, "discard").some((action) => action.type === "discard" && action.riichi);
    };
    expect([canRiichi(900), canRiichi(1000)]).toEqual([false, true]);
  });

  it("ツモする牌が4枚以上残っている必要がある", () => {
    const table = new Table({ hands: [undefined, WAIT_3M_A] });
    const canRiichiAt = new Map<number, boolean>();
    while (!table.result) {
      if (table.turn() === 1) {
        const riichi = table.legal(1, "discard").some((action) => action.type === "discard" && action.riichi);
        canRiichiAt.set(table.view(1).wallCount, riichi);
      }
      table.tsumogiri();
    }
    expect([canRiichiAt.get(4), canRiichiAt.get(0)]).toEqual([true, false]);
  });

  it("最初の打牌はダブルリーチで、鳴きがあれば一発は消える", () => {
    const table = new Table({
      hands: [WAIT_3M_A, undefined, "99p19m19s1234567z"], draws: { 1: "9m", 2: "9p" },
    }).riichi(0, "9m");
    expect(table.view(1).players[0].riichi).toEqual({ status: "accepted", double: true, ippatsu: true });
    expect([table.view(1).scores[0], table.view(1).deposits]).toEqual([24000, 1]);
    table.discard(1, "9p", { 2: { type: "pon", use: ["9p", "9p"] } });
    expect(table.view(1).players[0].riichi).toEqual({ status: "accepted", double: true, ippatsu: false });
  });

  it("前の人が鳴いていれば最初の打牌でもダブルリーチではない", () => {
    const table = new Table({
      hands: ["9p147m258p369s123z", WAIT_3M_A, undefined, "99p19m19s1234567z"],
      draws: { 1: "4z", 2: "5z", 3: "9m" },
    })
      .discard(0, "9p", { 3: { type: "pon", use: ["9p", "9p"] } })
      .discard(3, "1m")
      .discard(0, "5z")
      .riichi(1, "9m");
    expect(table.view(0).players[1].riichi.double).toBe(false);
  });

  const ankanAfterRiichi = (hand: string, drawn: string) =>
    new Table({
      hands: [hand],
      draws: { 1: "7z", 2: "7z", 3: "6z", 4: "6z", 5: drawn },
    }).riichi(0, "7z").tsumogiri(3).legal(0, "ankan");

  it("待ちが同じなら面子構成が変わる暗槓も可能", () => {
    expect(ankanAfterRiichi("222333444m123p9s", "3m")).toEqual([{ type: "ankan", kind: 2 }]);
  });

  it("待ちが変わる暗槓と送り槓はできない", () => {
    expect(ankanAfterRiichi("11123m456p78999s", "1m")).toEqual([]);
    expect(ankanAfterRiichi("111123m456p99s99p", "5z")).toEqual([]);
  });

  it("リーチ後はツモ切りのみ", () => {
    const table = new Table({
      hands: [WAIT_3M_A], draws: { 1: "9m", 2: "9p", 3: "9p", 4: "9p", 5: "2p" },
    }).riichi(0, "9m").tsumogiri(3);
    expect(table.legal(0)).toEqual([{ type: "discard", tile: "2p", tsumogiri: true, riichi: false }]);
  });
});

describe("カン", () => {
  it("暗槓はドラをすぐめくる", () => {
    const table = new Table({ hands: ["1111m258p369s123z"], dora: "1z9s8s", rinshan: "9m" })
      .act(0, { type: "ankan", kind: 0 });
    expect(table.view(1)).toMatchObject({ doraIndicators: ["1z", "9s"], wallCount: 68 });
    expect(table.view(0).drawn).toEqual({ tile: "9m", from: "rinshan" });
  });

  it("明槓のドラは打牌直前にめくれ、応答時には見える", () => {
    const table = new Table({
      hands: ["1m369p369s123456z", "111m258p258s1234z"],
      draws: { 1: "9p" }, dora: "1z9s", rinshan: "3m",
    }).discard(0, "1m", { 1: { type: "minkan" } });
    expect(table.view(0).doraIndicators).toEqual(["1z"]);
    table.act(1, { type: "discard", tile: "3m", tsumogiri: true, riichi: false }).respond();
    expect(table.view(0).doraIndicators).toEqual(["1z", "9s"]);
  });

  it("明槓に続けて暗槓すると嶺上牌の直前に両方めくれる", () => {
    const table = new Table({
      hands: ["1m369p369s123456z", "111m999m258p2589s"],
      draws: { 1: "9p" }, dora: "1z9s8s", rinshan: "9m",
    }).discard(0, "1m", { 1: { type: "minkan" } });
    table.act(1, { type: "ankan", kind: 8 });
    expect(table.view(0).doraIndicators).toEqual(["1z", "9s", "8s"]);
  });

  it("二人で四回カンすると次の打牌が通った後に流局し、五回目のカンはない", () => {
    const table = new Table({
      hands: ["1111m2222m35s124z", "3333m4444m58s124z"],
      draws: { 1: "9p", 2: "9p" }, rinshan: "9s9s6z6z",
    })
      .act(0, { type: "ankan", kind: 0 })
      .act(0, { type: "ankan", kind: 1 })
      .tsumogiri()
      .act(1, { type: "ankan", kind: 2 })
      .act(1, { type: "ankan", kind: 3 });
    expect(table.view(1).doraIndicators).toHaveLength(5);
    expect(table.tsumogiri().result).toMatchObject({
      outcome: { type: "abort", reason: "suukansanra" }, dealerContinues: true, nextHonba: 1,
    });
  });

  it("一人で四回カンすると続行し、四槓子で和了できる", () => {
    const table = new Table({
      hands: ["1111m2222m3333m4s"], draws: { 1: "5p" }, rinshan: "4s4s4s5p",
    });
    for (const kind of [0, 1, 2, 21]) table.act(0, { type: "ankan", kind });
    expect(table.result).toBeNull();
    table.act(0, { type: "tsumo" });
    expect(table.result?.outcome).toMatchObject({
      wins: [{ value: { yakuman: 2, yaku: [{ id: "suuankouTanki" }, { id: "suukantsu" }] } }],
    });
    expect(table.result?.deltas).toEqual([96000, -32000, -32000, -32000]);
  });

  it("ツモする牌がなければカンできず、最後の捨て牌にはロンのみ", () => {
    const table = new Table({
      hands: ["1111m258p369s124z", undefined, "2233m258p69s456z", WAIT_3M_C],
      draws: { 70: "3m" },
    });
    while (table.view(0).wallCount > 0) {
      const turn = table.turn()!;
      if (turn === 0) expect(table.legal(0, "ankan")).toHaveLength(1);
      table.tsumogiri();
    }
    expect(table.turn()).toBe(1);
    table.act(1, { type: "discard", tile: "3m", tsumogiri: true, riichi: false });
    expect(table.legal(2)).toEqual([]);
    expect(kinds(table.legal(3))).toEqual(["pass", "ron"]);
    table.respond({ 3: RON });
    expect(table.result?.outcome).toMatchObject({ wins: [{ value: { yaku: [{ id: "tanyao" }, { id: "houtei" }] } }] });
  });
});

describe("鳴き", () => {
  it("チーした牌とスジはすぐ切れない", () => {
    const table = new Table({ hands: ["3m19p19s1234567z1p", "34456m258p2589s1z"], draws: { 1: "9p" } })
      .discard(0, "3m", { 1: { type: "chi", use: ["4m", "5m"] } });
    expect(discardable(table, 1)).toEqual(["4m", "2p", "5p", "8p", "2s", "5s", "8s", "9s", "1z"]);
  });

  it("ポンした牌の4枚目はすぐ切れない", () => {
    const table = new Table({ hands: ["3m19p19s1234567z1p", "333m258p2589s125z"], draws: { 1: "9p" } })
      .discard(0, "3m", { 1: { type: "pon", use: ["3m", "3m"] } });
    expect(discardable(table, 1)).not.toContain("3m");
  });

  it("赤5を使う鳴きと使わない鳴きの両方を出す", () => {
    const table = new Table({ hands: ["5p19m19s12345677z", "05p46p2589s2589m1z"], draws: { 1: "9p" } })
      .act(0, { type: "discard", tile: "5p", tsumogiri: false, riichi: false });
    expect(table.legal(1, "pon")).toEqual([{ type: "pon", use: ["0p", "5p"] }]);
    const chi = new Table({ hands: ["4p19m19s12345677z", "05p6p258s25899m12z"], draws: { 1: "9p" } })
      .act(0, { type: "discard", tile: "4p", tsumogiri: false, riichi: false });
    expect(chi.legal(1, "chi")).toEqual([{ type: "chi", use: ["0p", "6p"] }, { type: "chi", use: ["5p", "6p"] }]);
    const pon = new Table({ hands: ["5p19m19s12345677z", "055p258s25899m12z"], draws: { 1: "9p" } })
      .act(0, { type: "discard", tile: "5p", tsumogiri: false, riichi: false });
    expect(pon.legal(1, "pon")).toEqual([{ type: "pon", use: ["0p", "5p"] }, { type: "pon", use: ["5p", "5p"] }]);
  });
});

describe("流局", () => {
  const playOut = (table: Table) => {
    while (!table.result) table.tsumogiri();
    return table.result;
  };

  it("テンパイした一人が1000点ずつ受け取り、役がなくてもテンパイ", () => {
    const result = playOut(new Table(
      { hands: [undefined, "24m123p678p567s99s"] }, { honba: 1, deposits: 1, scores: [24000, 25000, 25000, 25000] },
    ));
    expect(result).toEqual({
      outcome: { type: "exhaustive", tenpai: [false, true, false, false], nagashi: [] },
      deltas: [-1000, 3000, -1000, -1000], scores: [23000, 28000, 24000, 24000],
      deposits: 1, dealerContinues: false, nextHonba: 2,
    });
  });

  it("二人なら1500点ずつ、三人なら1000点ずつ受け取る", () => {
    const pair = playOut(new Table({ hands: [WAIT_3M_A, WAIT_3M_C] }));
    expect([pair.deltas, pair.dealerContinues]).toEqual([[1500, 1500, -1500, -1500], true]);
    const three = playOut(new Table({ hands: [WAIT_3M_A, WAIT_3M_C, WAIT_3M_B] }));
    expect(three.deltas).toEqual([1000, 1000, 1000, -3000]);
  });

  it("待ち牌4枚を手で使い切るとノーテン", () => {
    const result = playOut(new Table({ hands: ["234567p789s1111z"] }));
    expect(result.outcome).toMatchObject({ tenpai: [false, false, false, false] });
    expect(result.deltas).toEqual([0, 0, 0, 0]);
  });

  it("流し満貫はテンパイ精算に代わり、本場は付かない", () => {
    const yaochu = ["1m", "9m", "1p", "9p", "1s", "9s"];
    const draws = Object.fromEntries(Array.from({ length: 18 }, (_, i) => [1 + i * 4, yaochu[i % 6]!]));
    const result = playOut(new Table(
      { hands: ["2468m2468p2468s5z", WAIT_3M_C], draws, dora: "2z", ura: "2z" },
      { honba: 3 },
    ));
    expect(result.outcome).toMatchObject({ type: "exhaustive", nagashi: [0] });
    expect([result.deltas, result.nextHonba]).toEqual([[12000, -4000, -4000, -4000], 4]);
  });

  it("九種九牌は誰も鳴いていない第一ツモでのみ可能", () => {
    const hands = ["19m19p19s123z2345m", "19m19p19s123z2345p"];
    const table = new Table({ hands, draws: { 1: "6m", 2: "6m", 5: "6s" } });
    expect(table.legal(0, "kyuushu")).toHaveLength(1);
    table.tsumogiri();
    expect(table.legal(1, "kyuushu")).toHaveLength(1);
    table.tsumogiri(3);
    expect(table.legal(0, "kyuushu")).toEqual([]);
    const declared = new Table({ hands, draws: { 1: "6m" } }).act(0, { type: "kyuushu" });
    expect(declared.result).toMatchObject({ outcome: { reason: "kyuushu" }, dealerContinues: true, nextHonba: 1 });
  });

  it("第一巡に同じ風牌を捨てると四風連打", () => {
    const table = new Table({ draws: { 1: "1z", 2: "1z", 3: "1z", 4: "1z" } }).tsumogiri(4);
    expect(table.result?.outcome).toEqual({ type: "abort", reason: "suufonrenda" });
  });

  it("四人目のリーチが通れば流局し、リーチ棒はすべて残る", () => {
    const table = new Table({
      hands: ["123456789m123p1z", "123456789m456p2z", "123456789s123p3z", "123456789s456p4z"],
      draws: { 1: "5z", 2: "6z", 3: "7z", 4: "5z" }, dora: "8p", ura: "8p",
    });
    for (const [player, tile] of [[0, "5z"], [1, "6z"], [2, "7z"], [3, "5z"]] as const) table.riichi(player, tile);
    expect(table.result).toEqual({
      outcome: { type: "abort", reason: "suuchaRiichi" },
      deltas: [-1000, -1000, -1000, -1000], scores: [24000, 24000, 24000, 24000],
      deposits: 4, dealerContinues: true, nextHonba: 1,
    });
  });
});

describe("包", () => {
  // 1番が白を0番から、發を2番から、中を3番からポンして3番が包になる。
  const daisangen = () => {
    const pon = (tile: string): Action => ({ type: "pon", use: [tile, tile] });
    return new Table(
      {
        hands: ["1234m1234p12344s", "556677z234m5s9m19p"],
        draws: { 1: "5z", 2: "6z", 3: "1s", 4: "7z", 5: "3s", 6: "9s", 7: "5s", 8: "5s" },
      },
      { honba: 1 },
    )
      .discard(0, "5z", { 1: pon("5z") })
      .discard(1, "9m")
      .discard(2, "6z", { 1: pon("6z") })
      .discard(1, "1p")
      .tsumogiri()
      .discard(3, "7z", { 1: pon("7z") })
      .discard(1, "9p")
      .tsumogiri(2);
  };

  it("ロンは放銃者と折半し、本場は包が払う", () => {
    const { result } = daisangen().discard(0, "5s", { 1: RON });
    expect(result?.outcome).toMatchObject({ wins: [{ pao: 3, value: { yaku: [{ id: "daisangen" }] } }] });
    expect(result?.deltas).toEqual([-16000, 32300, 0, -16300]);
  });

  it("ツモは包が全額払う", () => {
    const { result } = daisangen().discard(0, "5s").act(1, { type: "tsumo" });
    expect(result?.deltas).toEqual([0, 32300, 0, -32300]);
  });
});

describe("視点と入力", () => {
  it("decisionIdは自分が受けた決定だけ数える", () => {
    const table = new Table({ hands: [YAOCHU], draws: { 1: "9m", 2: "9p", 3: "9p", 4: "9p" } });
    expect([table.view(0).decisionId, table.view(1).decisionId]).toEqual([0, null]);
    expect(table.view(0).opponentStyles).toEqual([null, "hidden", "hidden", "hidden"]);
    table.tsumogiri();
    expect(table.view(1).decisionId).toBe(0);
  });

  it("牌構成や点数の合計が誤りなら例外を投げる", () => {
    const wall = planWall({});
    expect(() => core.createRound(setup(wall.slice(1)))).toThrow();
    expect(() => core.createRound(setup(["1m", ...wall.slice(1, 135), "1m"]))).toThrow();
    expect(() => core.createRound(setup(wall, { deposits: 1 }))).toThrow();
  });
});

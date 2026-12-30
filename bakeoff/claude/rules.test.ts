import { describe, expect, it } from "vitest";
import type { Action, PlayerIndex } from "../contract/types.ts";
import { core } from "./index.ts";
import { Table } from "./testing/table.ts";
import { planWall, setup } from "./testing/tiles.ts";

const RON: Action = { type: "ron" };
// 요구패 13종이 한 장씩 있는 손
const YAOCHU = "19m19p19s1234567z";
// 3만 간짱 대기, 탕야오뿐이라 다마 론은 40부 1판 1300점
const WAIT_3M_A = "24m345p678p567s22s";
const WAIT_3M_B = "24m456p345s678m55m";
const WAIT_3M_C = "24m234p567p345s88s";

const kinds = (actions: Action[]) => actions.map(({ type }) => type).sort();
const discardable = (table: Table, player: PlayerIndex) =>
  table.legal(player, "discard").map((action) => (action.type === "discard" ? action.tile : ""));

describe("응답", () => {
  const discard3m = (responses: Partial<Record<PlayerIndex, Action>>) =>
    new Table({ hands: ["3m19p19s1234567z1p", "12m999m147p147s55z", "33m1258p258s3456z", WAIT_3M_C], draws: { 1: "9p" } })
      .discard(0, "3m", responses);
  const chi: Action = { type: "chi", use: ["1m", "2m"] };
  const pon: Action = { type: "pon", use: ["3m", "3m"] };

  it("론이 퐁과 치보다 앞선다", () => {
    const { result } = discard3m({ 1: chi, 2: pon, 3: RON });
    expect(result?.outcome).toMatchObject({ type: "win", wins: [{ winner: 3, from: 0, tile: "3m" }] });
    expect(result?.deltas).toEqual([-1300, 0, 0, 1300]);
    expect([result?.dealerContinues, result?.nextHonba]).toEqual([false, 0]);
  });

  it("퐁이 치보다 앞서고, 모두 패스해야 치가 된다", () => {
    expect(discard3m({ 1: chi, 2: pon }).turn()).toBe(2);
    expect(discard3m({ 1: chi }).view(1).players[1].melds).toEqual([
      { type: "chi", tiles: ["1m", "2m", "3m"], calledTile: "3m", from: 0, seq: null },
    ]);
  });

  it("더블론의 본장과 공탁은 방총자의 다음 차례부터 가까운 사람이 받는다", () => {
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

  it("선언패로 삼가화면 유국이고 리치봉을 내지 않는다", () => {
    const table = new Table(
      { hands: ["3m123789p111789s", WAIT_3M_A, WAIT_3M_B, WAIT_3M_C], draws: { 1: "1z" }, dora: "9m", ura: "9m" },
    ).riichi(0, "3m", { 1: RON, 2: RON, 3: RON });
    expect(table.result).toEqual({
      outcome: { type: "abort", reason: "sanchahou" },
      deltas: [0, 0, 0, 0], scores: [25000, 25000, 25000, 25000], deposits: 0, dealerContinues: true, nextHonba: 1,
    });
  });

  it("선언패로 방총하면 공탁이 없다", () => {
    const table = new Table({ hands: ["3m123789p111789s", WAIT_3M_A], draws: { 1: "1z" } }).riichi(0, "3m", { 1: RON });
    expect(table.result).toMatchObject({ deltas: [-1300, 1300, 0, 0], deposits: 0 });
  });

  it("창깡은 일발과 복합하고, 응답은 론과 패스뿐이다", () => {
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

  it("안깡에는 국사무쌍도 론할 수 없다", () => {
    const table = new Table({ hands: ["111m258p369s1123z", "9m19p19s12345677z"], draws: { 1: "1m" } })
      .act(0, { type: "ankan", kind: 0 });
    expect(table.turn()).toBe(0);
    expect(table.view(1).furiten.temporary).toBe(false);
  });
});

describe("후리텐", () => {
  // 3만-6만 대기, 탕야오
  const RYANMEN = "45m345p678p567s22s";

  it("대기 하나를 버렸으면 울려 나갔어도 다른 대기까지 론할 수 없다", () => {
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

  it("동순 후리텐은 다음 내 쯔모 뒤의 타패로 풀린다", () => {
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

  it("역이 없어 못 나는 패가 지나가도 동순 후리텐이다", () => {
    const table = new Table({ hands: ["3m19p19s1234567z1p", "24m123p678p567s22s"], draws: { 1: "9p" } })
      .act(0, { type: "discard", tile: "3m", tsumogiri: false, riichi: false });
    expect(table.legal(1, "ron")).toEqual([]);
    expect(table.respond().view(1).furiten).toEqual({ discard: false, temporary: true, riichi: false });
  });

  it("울고 나서의 타패로는 풀리지 않는다", () => {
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

  it("리치 뒤에 놓치면 끝까지 론할 수 없지만 쯔모는 된다", () => {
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

describe("리치", () => {
  it("1000점 미만이면 할 수 없고, 1000점이면 할 수 있다", () => {
    const canRiichi = (score: number) => {
      const table = new Table(
        { hands: [WAIT_3M_A], draws: { 1: "9m" } },
        { scores: [score, 50000 - score, 25000, 25000] },
      );
      return table.legal(0, "discard").some((action) => action.type === "discard" && action.riichi);
    };
    expect([canRiichi(900), canRiichi(1000)]).toEqual([false, true]);
  });

  it("쯔모할 패가 4장 이상 남아야 한다", () => {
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

  it("첫 타패는 더블리치이고, 울기가 있으면 일발이 사라진다", () => {
    const table = new Table({
      hands: [WAIT_3M_A, undefined, "99p19m19s1234567z"], draws: { 1: "9m", 2: "9p" },
    }).riichi(0, "9m");
    expect(table.view(1).players[0].riichi).toEqual({ status: "accepted", double: true, ippatsu: true });
    expect([table.view(1).scores[0], table.view(1).deposits]).toEqual([24000, 1]);
    table.discard(1, "9p", { 2: { type: "pon", use: ["9p", "9p"] } });
    expect(table.view(1).players[0].riichi).toEqual({ status: "accepted", double: true, ippatsu: false });
  });

  it("앞사람이 울었으면 첫 타패라도 더블리치가 아니다", () => {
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

  it("대기가 같으면 멘쯔 구성이 바뀌는 안깡도 할 수 있다", () => {
    expect(ankanAfterRiichi("222333444m123p9s", "3m")).toEqual([{ type: "ankan", kind: 2 }]);
  });

  it("대기가 바뀌는 안깡과 보내기깡은 할 수 없다", () => {
    expect(ankanAfterRiichi("11123m456p78999s", "1m")).toEqual([]);
    expect(ankanAfterRiichi("111123m456p99s99p", "5z")).toEqual([]);
  });

  it("리치 뒤에는 쯔모기리만 할 수 있다", () => {
    const table = new Table({
      hands: [WAIT_3M_A], draws: { 1: "9m", 2: "9p", 3: "9p", 4: "9p", 5: "2p" },
    }).riichi(0, "9m").tsumogiri(3);
    expect(table.legal(0)).toEqual([{ type: "discard", tile: "2p", tsumogiri: true, riichi: false }]);
  });
});

describe("깡", () => {
  it("안깡은 도라를 바로 연다", () => {
    const table = new Table({ hands: ["1111m258p369s123z"], dora: "1z9s8s", rinshan: "9m" })
      .act(0, { type: "ankan", kind: 0 });
    expect(table.view(1)).toMatchObject({ doraIndicators: ["1z", "9s"], wallCount: 68 });
    expect(table.view(0).drawn).toEqual({ tile: "9m", from: "rinshan" });
  });

  it("명깡의 도라는 타패 직전에 열리고, 응답할 때는 보인다", () => {
    const table = new Table({
      hands: ["1m369p369s123456z", "111m258p258s1234z"],
      draws: { 1: "9p" }, dora: "1z9s", rinshan: "3m",
    }).discard(0, "1m", { 1: { type: "minkan" } });
    expect(table.view(0).doraIndicators).toEqual(["1z"]);
    table.act(1, { type: "discard", tile: "3m", tsumogiri: true, riichi: false }).respond();
    expect(table.view(0).doraIndicators).toEqual(["1z", "9s"]);
  });

  it("명깡에 이어 안깡하면 영상패 직전에 둘 다 열린다", () => {
    const table = new Table({
      hands: ["1m369p369s123456z", "111m999m258p2589s"],
      draws: { 1: "9p" }, dora: "1z9s8s", rinshan: "9m",
    }).discard(0, "1m", { 1: { type: "minkan" } });
    table.act(1, { type: "ankan", kind: 8 });
    expect(table.view(0).doraIndicators).toEqual(["1z", "9s", "8s"]);
  });

  it("두 명이 네 번 깡하면 다음 타패가 통과한 뒤 유국이고, 다섯 번째 깡은 없다", () => {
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

  it("한 명이 네 번 깡하면 계속하고, 사깡쯔로 화료할 수 있다", () => {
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

  it("쯔모할 패가 없으면 깡할 수 없고, 마지막 버림패에는 론만 할 수 있다", () => {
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

describe("울기", () => {
  it("치한 패와 스지는 바로 버릴 수 없다", () => {
    const table = new Table({ hands: ["3m19p19s1234567z1p", "34456m258p2589s1z"], draws: { 1: "9p" } })
      .discard(0, "3m", { 1: { type: "chi", use: ["4m", "5m"] } });
    expect(discardable(table, 1)).toEqual(["4m", "2p", "5p", "8p", "2s", "5s", "8s", "9s", "1z"]);
  });

  it("퐁한 패의 네 번째 장은 바로 버릴 수 없다", () => {
    const table = new Table({ hands: ["3m19p19s1234567z1p", "333m258p2589s125z"], draws: { 1: "9p" } })
      .discard(0, "3m", { 1: { type: "pon", use: ["3m", "3m"] } });
    expect(discardable(table, 1)).not.toContain("3m");
  });

  it("적5를 쓰는 울기와 안 쓰는 울기를 모두 낸다", () => {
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

describe("유국", () => {
  const playOut = (table: Table) => {
    while (!table.result) table.tsumogiri();
    return table.result;
  };

  it("텐파이한 한 명이 1000점씩 받고, 역이 없어도 텐파이다", () => {
    const result = playOut(new Table(
      { hands: [undefined, "24m123p678p567s99s"] }, { honba: 1, deposits: 1, scores: [24000, 25000, 25000, 25000] },
    ));
    expect(result).toEqual({
      outcome: { type: "exhaustive", tenpai: [false, true, false, false], nagashi: [] },
      deltas: [-1000, 3000, -1000, -1000], scores: [23000, 28000, 24000, 24000],
      deposits: 1, dealerContinues: false, nextHonba: 2,
    });
  });

  it("두 명, 세 명이면 1500점씩, 1000점씩 받는다", () => {
    const pair = playOut(new Table({ hands: [WAIT_3M_A, WAIT_3M_C] }));
    expect([pair.deltas, pair.dealerContinues]).toEqual([[1500, 1500, -1500, -1500], true]);
    const three = playOut(new Table({ hands: [WAIT_3M_A, WAIT_3M_C, WAIT_3M_B] }));
    expect(three.deltas).toEqual([1000, 1000, 1000, -3000]);
  });

  it("기다리는 패 4장을 손에 다 쓰면 노텐이다", () => {
    const result = playOut(new Table({ hands: ["234567p789s1111z"] }));
    expect(result.outcome).toMatchObject({ tenpai: [false, false, false, false] });
    expect(result.deltas).toEqual([0, 0, 0, 0]);
  });

  it("유국만관은 텐파이 정산을 대신하고 본장을 붙이지 않는다", () => {
    const yaochu = ["1m", "9m", "1p", "9p", "1s", "9s"];
    const draws = Object.fromEntries(Array.from({ length: 18 }, (_, i) => [1 + i * 4, yaochu[i % 6]!]));
    const result = playOut(new Table(
      { hands: ["2468m2468p2468s5z", WAIT_3M_C], draws, dora: "2z", ura: "2z" },
      { honba: 3 },
    ));
    expect(result.outcome).toMatchObject({ type: "exhaustive", nagashi: [0] });
    expect([result.deltas, result.nextHonba]).toEqual([[12000, -4000, -4000, -4000], 4]);
  });

  it("구종구패는 아무도 울지 않은 첫 쯔모에서만 할 수 있다", () => {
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

  it("첫 바퀴에 같은 바람을 버리면 사풍연타다", () => {
    const table = new Table({ draws: { 1: "1z", 2: "1z", 3: "1z", 4: "1z" } }).tsumogiri(4);
    expect(table.result?.outcome).toEqual({ type: "abort", reason: "suufonrenda" });
  });

  it("네 번째 리치가 통과하면 유국이고 리치봉은 모두 남는다", () => {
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

describe("책임지불", () => {
  // 1번이 백을 0번에게, 발을 2번에게, 중을 3번에게서 퐁해 3번이 책임을 진다.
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

  it("론은 방총자와 절반씩 내고 본장은 책임자가 낸다", () => {
    const { result } = daisangen().discard(0, "5s", { 1: RON });
    expect(result?.outcome).toMatchObject({ wins: [{ pao: 3, value: { yaku: [{ id: "daisangen" }] } }] });
    expect(result?.deltas).toEqual([-16000, 32300, 0, -16300]);
  });

  it("쯔모는 책임자가 전액 낸다", () => {
    const { result } = daisangen().discard(0, "5s").act(1, { type: "tsumo" });
    expect(result?.deltas).toEqual([0, 32300, 0, -32300]);
  });
});

describe("시야와 입력", () => {
  it("decisionId는 내가 받은 결정만 센다", () => {
    const table = new Table({ hands: [YAOCHU], draws: { 1: "9m", 2: "9p", 3: "9p", 4: "9p" } });
    expect([table.view(0).decisionId, table.view(1).decisionId]).toEqual([0, null]);
    expect(table.view(0).opponentStyles).toEqual([null, "hidden", "hidden", "hidden"]);
    table.tsumogiri();
    expect(table.view(1).decisionId).toBe(0);
  });

  it("패 구성이나 점수의 합이 틀리면 예외를 던진다", () => {
    const wall = planWall({});
    expect(() => core.createRound(setup(wall.slice(1)))).toThrow();
    expect(() => core.createRound(setup(["1m", ...wall.slice(1, 135), "1m"]))).toThrow();
    expect(() => core.createRound(setup(wall, { deposits: 1 }))).toThrow();
  });
});

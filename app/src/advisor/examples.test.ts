import { expect, test } from "vitest";
import { advise } from "./index";
import { requirementsFor } from "./goal";
import { EXAMPLES } from "./testing/examples";
import { parse, positionView } from "./testing/position";
import { faceOf, kindOf } from "./tiles";
import type { Advice, Candidate, ReasonCode } from "./types";

const adviceOf = (name: keyof typeof EXAMPLES) => advise(EXAMPLES[name])!;

/** "6s", "5m:riichi", "5z5z>9m", "pass" */
function find({ candidates }: Advice, key: string): Candidate {
  const keyOf = ({ steps }: Candidate) => steps.map((action) =>
    action.type === "discard" ? action.tile + (action.riichi ? ":riichi" : "")
      : action.type === "pon" || action.type === "chi" ? action.use.join("") : action.type).join(">");
  const found = candidates.find((candidate) => keyOf(candidate) === key);
  if (!found) throw new Error(`후보가 없다: ${key}`);
  return found;
}

const rankOf = (advice: Advice, key: string) =>
  advice.ranking.find(({ candidateId }) => candidateId === find(advice, key).id)!.rank;
const ukeire = (candidate: Candidate) =>
  [candidate.ukeire.tiles.map(({ kind }) => faceOf(kind)).join(" "), candidate.ukeire.total];
const ronOf = (candidate: Candidate) => Object.fromEntries(candidate.waits.map(({ tile, ron }) =>
  [tile, ron.ok && "ron" in ron.points ? [ron.points.ron, ron.fu, ron.han] : null]));
const reason = <C extends ReasonCode>(candidate: Candidate, code: C) =>
  candidate.reasons.find((each): each is Extract<typeof each, { code: C }> => each.code === code);

test("① 完全イーシャンテン: 受け入れは20 / 16 / 12枚", () => {
  const advice = adviceOf("one");
  expect(ukeire(find(advice, "1z"))).toEqual(["5m 8m 4p 5p 7p 9p", 20]);
  expect(ukeire(find(advice, "5p"))).toEqual(["5m 8m 4p 7p", 16]);
  expect(ukeire(find(advice, "6p"))).toEqual(["5m 8m 5p 9p", 12]);
  expect(reason(find(advice, "1z"), "SAFE_TILE_LATER")).toMatchObject({ discarded: 2 });
  expect(rankOf(advice, "1z")).toBe(1);
});

test("② 待ちと打点: アガリ牌ごとにリーチとダマを分ける", () => {
  const advice = adviceOf("two");
  expect(ukeire(find(advice, "5m:riichi"))).toEqual(["6m 9m", 6]);
  expect(ronOf(find(advice, "5m:riichi"))).toEqual({ "6m": [3900, 30, 3], "9m": [2000, 30, 2] });
  expect(ronOf(find(advice, "5m"))).toEqual({ "6m": [2000, 30, 2], "9m": [1000, 30, 1] });
  expect(ukeire(find(advice, "8m:riichi"))).toEqual(["6m", 3]);
  expect(ronOf(find(advice, "8m:riichi"))).toEqual({ "6m": [2600, 40, 2] });
  expect(reason(find(advice, "8m:riichi"), "WAIT")).toMatchObject({ shape: "kanchan" });
  const ranks = ["5m:riichi", "5m", "8m:riichi"].map((key) => rankOf(advice, key));
  expect(ranks[0]).toBe(1);
  expect(ranks[1]).toBeGreaterThan(ranks[0]!);
  expect(ranks[2]).toBeGreaterThan(ranks[1]!);
});

test("③ オリる順番: 現物2枚で2巡しのげ、スジの7筒にも残る待ちがある", () => {
  const advice = adviceOf("three");
  const fold = find(advice, "4p");
  expect(rankOf(advice, "4p")).toBe(1);
  expect(fold).toMatchObject({ plan: "fold", danger: [{ label: "genbutsu" }] });
  expect(reason(fold, "SAFE_TURNS")).toMatchObject({ copies: 2, turns: 2 });
  expect(find(advice, "6s")).toMatchObject({ shanten: 3, ukeire: { total: 22 }, danger: [{ combinations: 30 }] });
  expect(find(advice, "6s").ukeire.tiles).toHaveLength(6);
  const suji = reason(find(advice, "7p"), "SUJI")!;
  expect(suji.by).toEqual([kindOf("4p")]);
  expect(suji.blocked).toEqual([parse("56p").map(kindOf)]);
  expect(suji.remaining.map(({ shape }) => shape)).toEqual(["penchan", "kanchan", "shanpon", "tanki"]
    .filter((shape) => suji.remaining.some((left) => left.shape === shape)));
  expect(suji.remaining).toEqual(expect.arrayContaining([
    expect.objectContaining({ shape: "kanchan", holds: parse("68p").map(kindOf) }),
    expect.objectContaining({ shape: "penchan", holds: parse("89p").map(kindOf) }),
  ]));
});

test("④ 現物がないとき: 壁3、端のスジ3、字牌6、内側のスジ26通り", () => {
  const advice = adviceOf("four");
  const danger = (key: string) => find(advice, key).danger[0]!;
  expect(danger("9s")).toMatchObject({ label: "kabe", combinations: 3 });
  expect(danger("1m")).toMatchObject({ label: "suji", combinations: 3 });
  expect(danger("7z")).toMatchObject({ label: "honor", combinations: 6 });
  expect(danger("3m")).toMatchObject({ label: "suji", combinations: 26 });
  // 企画では9索が1位で、7zはその下だった。CPUの1万2千局で放銃した割合は、字牌6通りが1.4±0.2%、端のスジ3通りが1.5±0.3%、
  // 壁3通りが3.2±1.2%で順番を分けられないので、この三つがほかより上であることだけを確かめる。
  expect(find(advice, "9s").plan).toBe("fold");
  const safest = ["9s", "1m", "7z"].map((key) => rankOf(advice, key));
  expect(Math.min(...safest)).toBe(1);
  for (const { candidateId, rank } of advice.ranking) {
    if (!["9s", "1m", "7z"].some((key) => find(advice, key).id === candidateId)) expect(rank).toBeGreaterThan(Math.max(...safest));
  }
});

test("④ 根拠の4萬をなくすと、1萬のスジも消える", () => {
  const river = "3z9p1s4m2z6m4z9m1p4p*";
  const others = ["4z2z1m8s3z5z6z7m3s9p", "1z6z9m2z4z1p5z9m2s", "3z1z6z8s1p9p2z7p8m"] as const;
  const view = (dealer: string) => positionView({
    rivers: [dealer, ...others], hand: "135m2356p568899s7z", me: "西", dora: "1z",
    scores: [24000, 25000, 25000, 25000], deposits: 1,
  });
  const with4m = find(advise(view(river))!, "1m");
  const without4m = find(advise(view(river.replace("4m", "5z")))!, "1m");
  expect(reason(with4m, "SUJI")!.evidence).toEqual([{ at: "river", player: 0, seq: 12 }]);
  expect(reason(without4m, "SUJI")).toBeUndefined();
  expect(reason(without4m, "MUSUJI")!.evidence).toEqual([{ at: "absent", player: 0, kind: kindOf("4m") }]);
});

test("⑤ 回し打ち: 現物の6索でイーシャンテンを保つ", () => {
  const advice = adviceOf("five");
  const detour = find(advice, "6s");
  expect(rankOf(advice, "6s")).toBe(1);
  expect(detour).toMatchObject({ plan: "detour", shanten: 1, danger: [{ label: "genbutsu" }] });
  expect(ukeire(detour)).toEqual(["6m 9m 5s 8s", 15]);
  expect(detour.value).toMatchObject({ min: 3900, max: 8000, riichi: true });
  const wide = find(advice, "2s");
  expect(wide).toMatchObject({ ukeire: { total: 18 }, danger: [{ label: "musuji", combinations: 24 }] });
  expect(wide.ukeire.tiles).toHaveLength(6);
  expect([advice.discardConfidence, advice.planConfidence]).toEqual(["clear", "clear"]);
});

test("⑥ 点数状況: どのアガリでもトップなのでダマ、東1局ならリーチ", () => {
  const advice = adviceOf("six");
  expect(advice.goal).toMatchObject({ kind: "final", target: 1, reach: "any" });
  expect(rankOf(advice, "5m")).toBe(1);
  expect(reason(find(advice, "5m"), "WIN_ENDS_FIRST")).toMatchObject({ points: 1000 });
  expect(reason(find(advice, "5m:riichi"), "REVERSAL_EASIER")).toMatchObject({
    rival: 0, ron: [5200, 3200], direct: [2600, 1600],
  });
  const even = advice.flips.find(({ condition }) => condition.code === "EVEN_SCORES_EAST_1");
  expect(even?.candidateId).toBe(find(advice, "5m:riichi").id);
});

test("⑦ 迷う局面: 打点、危険、点数の事実", () => {
  const advice = adviceOf("seven");
  const riichi = find(advice, "8s:riichi");
  const dama = find(advice, "8s");
  expect(ukeire(riichi)).toEqual(["2s 5s", 4]);
  expect([ronOf(riichi)["2s"]![0], ronOf(riichi)["5s"]![0]]).toEqual([3900, 3900]);
  expect([ronOf(dama)["2s"]![0], ronOf(dama)["5s"]![0]]).toEqual([2000, 2000]);
  const tsumo = (candidate: Candidate) => candidate.outcomes.find(({ event }) => event === "tsumo")!.points;
  expect([tsumo(riichi), tsumo(dama)]).toEqual([5200, 2700]);
  expect(riichi.danger[0]!.combinations).toBe(30);
  // リーチのロン3900点: 親(2)と北家(1)からでは30900点で、トップに100点足りない。
  const wins = riichi.reasons.filter((each) => each.code === "WIN_PLACE" && each.method === "ron" && each.points === 3900);
  expect(wins).toEqual(expect.arrayContaining([
    expect.objectContaining({ from: [1, 2], score: 30900, gapToFirst: 100, place: 2 }),
    expect.objectContaining({ from: [0], place: 1, gapToFirst: 0 }),
  ]));
  for (const candidate of [riichi, dama]) {
    expect(reason(candidate, "DEAL_IN_PLACE")).toMatchObject({ points: 12000, score: 14000, place: 4 });
  }
  const fold = find(advice, "2p");
  expect(fold).toMatchObject({ shanten: 1, ukeire: { total: 7 }, danger: [{ label: "genbutsu" }] });
  expect(fold.ukeire.tiles).toHaveLength(3);
});

test("⑦ 8索切りリーチが1位になる", () => {
  // 企画では、2筒と8索のダマも入れた三つが同じ1位だった。着順の確率と放銃率をCPUの対局に合わせてからは、リーチが上に来る。
  const advice = adviceOf("seven");
  expect(rankOf(advice, "8s:riichi")).toBe(1);
  expect(rankOf(advice, "8s")).toBe(2);
});

test("⑧ 鳴くほう: 白をポンすると役が確定し、イーシャンテンになる", () => {
  const advice = adviceOf("eight");
  const best = find(advice, "5z5z>9m");
  expect(rankOf(advice, "5z5z>9m")).toBe(1);
  expect(best).toMatchObject({ shanten: 1, value: { min: 3900, max: 7700, noYaku: "none", yaku: ["yakuhaiHaku"] } });
  expect(ukeire(best)).toEqual(["5p 6p 8p 4s 8s", 16]);
  expect(best.callable.map(({ kind, keepsYaku }) => [faceOf(kind), keepsYaku]))
    .toEqual(["5p", "6p", "8p", "4s", "8s"].map((face) => [face, true]));
  expect(ukeire(find(advice, "5z5z>6p"))).toEqual(["5p 8p 4s", 12]);
  // 残りの赤5筒でアガると、もう1翻付く。
  expect(find(advice, "5z5z>6p").value).toMatchObject({ min: 3900, max: 7700 });
  const pass = find(advice, "pass");
  expect(ukeire(pass)).toEqual(["5p 6p 8p 4s 8s 5z", 17]);
  expect(pass).toMatchObject({ shanten: 2, value: { max: 8000, riichi: true } });
  expect(rankOf(advice, "pass")).toBeGreaterThan(1);
  expect(advice.limits).toContainEqual({ code: "CALL_RANKING_PROVISIONAL" });
});

test("⑨ スルーするほう: チーするとテンパイだが、役がない", () => {
  const advice = adviceOf("nine");
  expect(rankOf(advice, "pass")).toBe(1);
  expect(ukeire(find(advice, "pass"))).toEqual(["1p 4p 7p", 11]);
  expect(find(advice, "pass").value).toMatchObject({ min: 3900, max: 3900, riichi: true });
  expect(find(advice, "pass").callable.map(({ keepsYaku }) => keepsYaku)).toEqual([false, false, false]);
  for (const [key, waits] of [["2p3p>4z", "4p 7p"], ["5p6p>4z", "1p 4p"]] as const) {
    const call = find(advice, key);
    expect(ukeire(call)).toEqual([waits, 7]);
    expect(call).toMatchObject({ shanten: 0, value: { noYaku: "all" } });
    expect(advice.ranking.find(({ candidateId }) => candidateId === call.id)!.headline.code).toBe("CALL_NO_YAKU");
  }
  const wide = find(advice, "3p5p>4z");
  expect(wide).toMatchObject({ shanten: 1, ukeire: { total: 28 }, value: { noYaku: "all" } });
  expect(wide.ukeire.tiles).toHaveLength(9);
});

test("追加の回帰: 4索は1300点、1索は8000点で、ダマでは1索だけロンできる", () => {
  const advice = advise(positionView({
    rivers: ["1z", "9m", "1z", "9m"], hand: "123m789m123p55z235s", me: "南", dora: "6z",
  }))!;
  expect(ronOf(find(advice, "5s:riichi"))).toMatchObject({ "4s": [1300, 40, 1], "1s": [8000, 40, 5] });
  const dama = find(advice, "5s");
  expect(ronOf(dama)["4s"]).toBeNull();
  expect(ronOf(dama)["1s"]).not.toBeNull();
  expect(reason(dama, "DAMA_NO_YAKU")).toMatchObject({ kinds: [kindOf("4s")], isAll: false });
});

test("4.4 目標: 8000点の4着はトップに届かず、3着には直撃5800点以上が要る", () => {
  const view = { ...EXAMPLES.six, me: 3 as const, dealer: 0 as const, scores: [40000, 33000, 19000, 8000] as [number, number, number, number], deposits: 0, honba: 0 };
  const from = (place: 1 | 3, player: number | null) => requirementsFor(view, place).find((route) => route.from === player)!.points;
  expect(from(1, 0)).toBeGreaterThan(12000);
  expect(from(3, 2)).toBeGreaterThan(5200);
  expect(from(3, 2)).toBeLessThanOrEqual(5800);
  expect(from(3, 0)).toBeGreaterThan(8000);
  expect(from(3, 0)).toBeLessThanOrEqual(12000);
});

test("フリテンでは、この打牌で捨てる牌も見る", () => {
  // 23456mから7萬を切ると1・4・7萬待ちになるが、7萬が自分の捨て牌になる。
  const advice = advise(positionView({ rivers: ["", "", "", ""], hand: "234567m234p55s678s", me: "南", dora: "1z", drawn: "7m" }))!;
  const waiting = find(advice, "7m");
  expect(ukeire(waiting)[0]).toBe("1m 4m 7m");
  expect(waiting.isFuriten).toBe(true);
  expect(reason(waiting, "FURITEN")).toBeDefined();
});

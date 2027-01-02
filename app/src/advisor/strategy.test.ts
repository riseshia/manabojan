import { expect, test, vi } from "vitest";
import { explainGuide, plainText } from "../explain/index";
import type { Lang } from "../i18n/lang";
import { advise } from "./index";
import { needFor } from "./places";
import { positionView } from "./testing/position";
import type { Advice } from "./types";

vi.setConfig({ testTimeout: 60_000 });

type Position = Parameters<typeof positionView>[0];
/** 5萬を切れば6・9萬待ちのテンパイ。ダマなら安く、リーチすれば高い。点数は東南西北の順で、東が親 */
const last = (scores: NonNullable<Position["scores"]>, me: Position["me"] = "西") => positionView({
  rivers: ["9m1z8p5z2z9s1s", "4z1z9p7z6m1s6z", "3z4z9p7z1s2s", "2z9s3z6z1p5z"],
  hand: "578m234456p33678s", dora: "9p", drawn: "7m", roundNumber: 4, me, scores,
});
/** 東を切れば速く、索子を切れば対子が残って高い */
const forked = positionView({ rivers: ["9p1z", "9s4z", "1m9p2z", "9s1m"], hand: "445577m345s13z55z7p", me: "南", dora: "9s", drawn: "7p" });
/** 6索と7索でチーすれば速くて安く、見送れば遠いが高い。収支では見送りがはっきり上 */
const costly = positionView({
  rivers: ["2z5z9m2m5z1m9p9p9s1z1p8p3p2z", "4z6z9m2s1z6z5p1p2p4z9m7m6z8s", "9s7z9p2m5z6m2m1m2m8p2p7p3z", "5z1m7z4z1p9m8m8m7z2z1p1m2s"],
  hand: "56m678p34405567s", dora: "3p", me: "西", respondTo: "南",
});

const topOf = (advice: Advice) => advice.brief.candidateId;
const textOf = (advice: Advice, lang: Lang) => explainGuide(advice, lang).lines.map(({ inlines }) => plainText(inlines, lang)).join(" ");
const sentences = (text: string) => text.split(/(?<=[.。])\s*/).filter(Boolean).length;

test("必要な点数は、子のロン、直撃、ツモで別々に、実際にある点から選ぶ", () => {
  // 7900点差。同点なら席順で負けるので、ほかの人からのロンは8000点。直撃は差が倍縮まり3950点を超える4500点。
  // ツモは、トップの子が四分の一を払う。合計6400点(1600・3200)なら、6400+1600=8000で上回る
  const view = last([18000, 37900, 30000, 14100]);
  expect(needFor(view, 1)).toEqual({ place: 1, ron: 8000, anyRon: 8000, direct: 4500, tsumo: 6400 });
  // 供託1000点と一本場の300点が入れば、6600点を超える最小の点は7100点
  expect(needFor({ ...view, deposits: 1, honba: 1 }, 1).ron).toBe(7100);
});

test("トップから取ると30000点の人がいなくなって対局が続くときも、もう一人からのロンで足りる点を言う", () => {
  // 3着の東と5200点差。北からなら5200点で並び、席順で上になる。トップの南からでは、自分が30000点に届く16000点まで対局が終わらない
  expect(needFor(last([22000, 32700, 16800, 28500]), 3)).toMatchObject({ ron: 5200, anyRon: 16000 });
});

test("親は、30000点以上のトップになるアガリでだけ対局が終わる", () => {
  // 8000点差。親にちょうど8000点はなく、次は8700点
  expect(needFor(last([25000, 33000, 28000, 14000], "東"), 1).ron).toBe(8700);
  // 300点差でも、30000点に届かないアガリでは終わらない。4500点以上で、親の次の点は4800点
  expect(needFor(last([25500, 25800, 24700, 24000], "東"), 1).ron).toBe(4800);
});

test("子でも、だれも30000点に届かないアガリでは対局が終わらない", () => {
  // 24500点から30000点まで5500点。次にある点は5800点
  expect(needFor(last([26000, 25500, 24500, 24000]), 1).ron).toBe(5800);
});

test("最後の局で少しだけトップなら、安くてもアガりやすいダマを選び、点差を言う", () => {
  const advice = advise(last([24000, 30000, 31000, 15000]))!;
  expect(topOf(advice)).toBe("discard:5m");
  expect(advice.brief.chase).toBeNull();
  expect(textOf(advice, "ko")).toContain("지금 2위와 1,000점 차로 1위예요. 싸게 나도 1위로 끝나요.");
  expect(textOf(advice, "ja")).toContain("いま2着と1000点差のトップです。安くアガってもトップで終わります。");
});

test("最後の局で1000点あれば足りるなら、ダマを選ぶ", () => {
  const advice = advise(last([24000, 30900, 30000, 15100]))!;
  expect(topOf(advice)).toBe("discard:5m");
  expect(advice.brief.chase).toMatchObject({ place: 1, reach: "sure", isAny: true });
  expect(textOf(advice, "ko")).toContain("싸게 나도 1위로 끝나요.");
});

test("ダマでは届かない点数が要るなら、リーチを選び、届きやすさの違いを理由にする", () => {
  const advice = advise(last([26000, 25500, 24500, 24000]))!;
  expect(topOf(advice)).toBe("discard:5m:riichi");
  expect(advice.brief.why).toMatchObject({ code: "PLACE", by: "points", otherId: "discard:5m" });
  expect(advice.brief.chase).toMatchObject({ place: 1, ron: 5800, reach: "rare" });
});

test("トップに届かなければ、一つ上の着順に要る点を言う", () => {
  // 3着の20000点まで14000点。8000点、12000点では足りず、次は16000点
  const advice = advise(last([20000, 52000, 6000, 22000]))!;
  expect(advice.brief.chase).toMatchObject({ place: 3, ron: 16000, reach: "never" });
  expect(textOf(advice, "ko")).toContain("3위를 하려면 론으로 16,000점 이상이 필요해요.");
  expect(textOf(advice, "ko")).toContain("부족해요.");
});

test("ロンでは足りず、ツモなら届く手は、ツモの合計を言い添える", () => {
  const advice = advise(last([20000, 50000, 15000, 15000]))!;
  expect(advice.brief.chase).toMatchObject({ place: 2, ron: 5200, tsumo: 3600, isTsumoEnough: true });
  expect(textOf(advice, "ko")).toContain("2위를 하려면 론으로 5,200점 이상이 필요해요. 쯔모면 합계 3,600점부터 돼요.");
});

test("トップからのロンは、それでだけ届く手のときに言い添える", () => {
  // 6000点差。ほかの人からは6400点、ツモは合計5200点(1300・2600)、直撃なら3200点で足りる
  const advice = advise(last([20000, 36000, 30000, 14000]))!;
  expect(advice.brief.chase).toMatchObject({ place: 1, ron: 6400, tsumo: 5200, direct: 3200, isTsumoEnough: false, isDirectEnough: true });
  expect(textOf(advice, "ko")).toContain("지금 1위에게 론하면 3,200점부터 돼요.");
  expect(textOf(advice, "ja")).toContain("いまトップの人からのロンなら、3200点から届きます。");
});

test("最後の局の比べる文は、いちばん差の付く着順で言う", () => {
  const textFor = (scores: [number, number, number, number]) => textOf(advise(last(scores))!, "ko");
  expect(textFor([18000, 37900, 30000, 14100])).toContain("1위 하기는 더 어려워져요.");
  expect(textFor([20000, 52000, 6000, 22000])).toContain("4위를 피하기는 더 어려워져요.");
});

test("速さと点数が分かれる局面では、二つの道を並べ、1位がどちらかを見出しで言う", () => {
  const advice = advise(forked)!;
  const { why, picks } = advice.brief;
  if (why.code !== "FORK") throw new Error("分かれ道の局面ではない");
  const of = (id: string) => advice.candidates.find((each) => each.id === id)!.forecast;
  const [fast, high] = [of(why.fast.candidateId), of(why.high.candidateId)];
  expect(fast.win).toBeGreaterThan(high.win);
  expect(high.points!).toBeGreaterThan(fast.points!);
  expect(picks.find(({ labels }) => labels.includes("highPoints"))!.candidateId).toBe(why.high.candidateId);
  expect(picks.find(({ labels }) => labels.includes("highChance"))!.candidateId).toBe(why.fast.candidateId);
  for (const [lang, quick, big] of [["ko", "빨리 나고 싶다면", "높은 점수를 노린다면"], ["ja", "早くアガりたいなら", "高い点数を狙うなら"]] as const) {
    const text = textOf(advice, lang);
    expect(text.startsWith(topOf(advice) === why.fast.candidateId ? quick : big)).toBe(true);
    expect([text.includes(quick), text.includes(big)]).toEqual([true, true]);
    expect(sentences(text)).toBeLessThanOrEqual(4);
  }
});

test("損の大きい道は、推奨を一つ言ったあとで、上がるものと下がるものを添えて言う", () => {
  const advice = advise(costly, undefined, { isSingle: true })!;
  const { why } = advice.brief;
  if (why.code !== "FORK") throw new Error("分かれ道の局面ではない");
  expect([topOf(advice), why.isCostly, why.high.candidateId]).toEqual(["pass", true, "pass"]);
  const text = textOf(advice, "ko");
  expect(text).toMatch(/^울지 않는 걸 추천해요\. 빨리 나고 싶다면 67삭으로 치하는 길도 있어요\. 날 확률은 \d+%에서 \d+%로 오르지만, 점수는 [\d,]+점에서 [\d,]+점쯤으로 줄어요\.$/);
  expect(textOf(advice, "ja").startsWith("鳴かないのがおすすめです。")).toBe(true);
});

test("一局戦では、収支がほとんど同じ候補の中からアガりやすいほうを選ぶ", () => {
  const [usual, single] = [advise(forked)!, advise(forked, undefined, { isSingle: true })!];
  expect(topOf(single)).not.toBe(topOf(usual));
  const winOf = (advice: Advice) => advice.candidates.find(({ id }) => id === topOf(advice))!.forecast.win;
  expect(winOf(single)).toBeGreaterThan(winOf(usual));
});

test("最後の局でなければ、必要な点数の話はしない", () => {
  const view = last([24000, 30900, 30000, 15100]);
  for (const advice of [advise({ ...view, roundNumber: 3 })!, advise(view, undefined, { isSingle: true })!]) {
    expect(advice.brief.chase).toBeNull();
    expect(advice.brief.why.code).not.toBe("PLACE");
  }
});

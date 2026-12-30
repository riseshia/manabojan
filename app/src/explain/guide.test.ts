import { expect, test, vi } from "vitest";
import { advise } from "../advisor";
import { EXAMPLES } from "../advisor/testing/examples";
import { positionView } from "../advisor/testing/position";
import { roundViews } from "../advisor/testing/rounds";
import { DANGER_GAP } from "../advisor/constants";
import { heldTiles } from "../advisor/sight";
import { type GuideLine, type GuideText, LANGS, explainGuide, plainText } from "./index";
import { factsOf, isKorean, wrongJosa } from "./testing/checks";

vi.setConfig({ testTimeout: 120_000 });

const views = [...Object.values(EXAMPLES), ...[31, 32, 33, 34, 35, 36].flatMap((seed) => roundViews(seed).filter((_, index) => index % 4 === seed % 4))];
const cases = views.map((view) => {
  const advice = advise(view)!;
  return { view, advice, ja: explainGuide(advice, "ja"), ko: explainGuide(advice, "ko") };
});
const both = cases.flatMap(({ ja, ko }) => [ja, ko]);
const textOf = ({ lang }: GuideText, lines: GuideLine[]) => lines.map(({ inlines }) => plainText(inlines, lang));
const linesOf = ({ lines, options, notes }: GuideText) =>
  [...lines, ...options.flatMap(({ gain, cost }) => [gain, cost]), ...Object.values(notes).flatMap((note) => note.lines)];

test("本文は三文以内、一枚ごとの評価は二文以内で、数は一つまで", () => {
  for (const guide of both) {
    expect(guide.lines.length).toBeLessThanOrEqual(3);
    expect(guide.options.length).toBe(guide.kind === "split" ? 2 : 0);
    for (const { grade, lines } of Object.values(guide.notes)) {
      if (grade === "best") continue;
      expect(lines.length).toBeLessThanOrEqual(2);
      expect(lines.flatMap(({ inlines }) => inlines).filter(({ t }) => t === "num").length).toBeLessThanOrEqual(1);
    }
  }
});

test("すべての候補と、切れる牌のすべてに評価がある", () => {
  for (const { view, advice, ko } of cases) {
    expect(Object.keys(ko.notes).sort()).toEqual(advice.candidates.map(({ id }) => id).sort());
    if (view.respondingTo) continue;
    const legal = new Set(view.legalActions.flatMap((action) => (action.type === "discard" ? [action.tile] : [])));
    for (const tile of heldTiles(view)) if (legal.has(tile)) expect(ko.notes[ko.byTile[tile]!]).toBeDefined();
  }
});

test("推奨の評価は本文と同じで、損と言うときは理由を付け、同じ1位を悪く言わない", () => {
  for (const { advice, ja, ko } of cases) {
    for (const guide of [ja, ko]) {
      if (guide.kind === "clear") expect(guide.notes[advice.ranking[0]!.candidateId]!.lines).toEqual(guide.lines);
      for (const { rank, candidateId } of advice.ranking) {
        const { grade, lines } = guide.notes[candidateId]!;
        if (grade === "weaker" || grade === "bad") expect([rank > 1, lines.length]).toEqual([true, 2]);
      }
    }
  }
});

test("二つの言語は、同じ牌と数を挙げる", () => {
  for (const { ja, ko } of cases) {
    expect(linesOf(ko).map(({ inlines }) => factsOf(inlines))).toEqual(linesOf(ja).map(({ inlines }) => factsOf(inlines)));
  }
});

test("使わないと決めた言い方がない", () => {
  for (const lang of LANGS) {
    const said = cases.flatMap((each) => linesOf(each[lang]));
    const texts = said.map(({ inlines }) => plainText(inlines, lang));
    expect(texts.filter((text) => /종|種|밀어|밀기|접어|나아가|버틸|undefined|NaN|null|멘젠이라/.test(text))).toEqual([]);
    if (lang === "ko") {
      expect(texts.filter((text) => !isKorean(text))).toEqual([]);
      expect(said.flatMap(({ inlines }) => wrongJosa(inlines))).toEqual([]);
    }
  }
});

test("速さと打点が同じなら、どちらが安全かを捨て牌で言う", () => {
  const view = positionView({
    rivers: ["6z4z3s4s2s1s", "6z7z4z3z2z4z", "7z4z8s4s6s2p", "6z3z2m6p3s"], me: "北", dora: "3m", hand: "666899m67p567s55z8s", drawn: "8s",
  });
  const ko = explainGuide(advise(view)!, "ko");
  expect(textOf(ko, ko.lines)).toEqual([
    "8삭을 버려요.", "5삭을 버려도 속도와 타점은 같지만, 8삭은 CPU 3이 이미 버려서 조금 더 안전해요.", "백이 나오면 퐁해도 텐파이예요.",
  ]);
  expect(textOf(ko, ko.notes[ko.byTile["5s"]!]!.lines)).toEqual(["5삭도 거의 같아요.", "다만 8삭은 CPU 3이 이미 버려서 조금 더 안전해요."]);
});

test("親のリーチに現物と、手に要らない無筋があれば、誰のリーチでなぜ通るかを言い、手だけの考えも認める", () => {
  const view = positionView({
    rivers: ["9m1z3m8p2z6m*", "4z1z9p7z9s", "1z9s2z6z4z", "2z9m3z6z1p"],
    hand: "3557m22446p3s6799p", me: "南", dora: "7z", scores: [24000, 25000, 25000, 25000], deposits: 1,
  });
  const advice = advise(view)!;
  const said = (guide: GuideText) => [textOf(guide, guide.lines), textOf(guide, guide.notes[guide.byTile["3s"]!]!.lines)];
  const [ja, ko] = [explainGuide(advice, "ja"), explainGuide(advice, "ko")];
  expect(said(ko)).toEqual([
    ["3만을 버리고 내려요.", "친인 CPU 3이 리치했는데, 3만은 본인이 이미 버린 패라 론당하지 않아요.", "손만 보면 3삭을 버리는 게 맞지만, CPU 3에게 쏘일 수 있어요."],
    ["손만 보면 3삭을 버리는 게 맞아요.", "하지만 CPU 3의 리치에 통과된 적이 없어서 쏘일 수 있어요."],
  ]);
  expect(said(ja)).toEqual([
    ["3萬を切ってオリます。", "親のCPU 3がリーチしましたが、3萬は本人がすでに切った牌なので、ロンされません。", "手だけを見れば3索切りですが、CPU 3に当たるかもしれません。"],
    ["手だけを見れば3索切りで合っています。", "でも、CPU 3のリーチに通っていないので、当たるかもしれません。"],
  ]);
  const { river } = view.players[view.dealer];
  const seqOf = (tile: string) => river.find((discarded) => discarded.tile === tile)!.seq;
  const refs = [seqOf("3m"), seqOf("6m")].map((seq) => ({ at: "river", player: view.dealer, seq }));
  for (const guide of [ja, ko]) expect(guide.lines.flatMap(({ evidence }) => evidence)).toEqual(refs);
});

test("現物や筋という用語だけで、安全な理由を済ませない", () => {
  for (const lang of LANGS) {
    const terms = cases.flatMap((each) => linesOf(each[lang])).flatMap(({ inlines }) => inlines).flatMap((inline) => (inline.t === "term" ? [inline.id] : []));
    expect(terms.filter((id) => id === "genbutsu" || id === "suji" || id === "kabe")).toEqual([]);
  }
});

test("「差がない」や「逃します」のような、何も伝えない言い方をしない", () => {
  for (const { ko } of cases) {
    const texts = textOf(ko, linesOf(ko));
    expect(texts.filter((text) => /차이가 없어요|지금 날 수 있는 손|크게 올라가/.test(text))).toEqual([]);
    expect(texts.filter((text) => /(?<![\d,])\d{4,}점/.test(text))).toEqual([]);
  }
});

test("門前の手に、役がなくてアガれないとは言わない", () => {
  for (const { view, advice } of cases) {
    if (view.hand.melds.length > 0) continue;
    const shantenOf = new Map(advice.candidates.map(({ id, shanten }) => [id, shanten]));
    for (const { candidateId, losses } of Object.values(advice.opinions)) {
      if (/^(pon|chi)/.test(candidateId)) continue;
      expect(losses.filter((point) => point.code === "YAKU" && point.isOnly)).toEqual([]);
      if (shantenOf.get(candidateId)! > 0) expect(losses.filter(({ code }) => code === "NO_YAKU")).toEqual([]);
    }
  }
});

test("まったく同じと言った候補に、違いを挙げない", () => {
  for (const { ko } of cases) {
    for (const note of Object.values(ko.notes)) if (textOf(ko, note.lines)[0]?.includes("똑같")) expect(note.lines.length).toBe(1);
  }
});

test("1位の札は、本文で勧めた候補と、それと同じと書いた候補にだけ付く", () => {
  for (const { advice, ko } of cases) {
    for (const { rank, candidateId } of advice.ranking) {
      expect([candidateId, rank === 1]).toEqual([candidateId, ["best", "same"].includes(ko.notes[candidateId]!.grade)]);
    }
  }
});

test("放銃率がはっきり違う牌を、同じとは言わない", () => {
  for (const { advice: { guide, candidates } } of cases) {
    if (guide.kind !== "same") continue;
    const rates = candidates.filter(({ id }) => guide.candidateIds.includes(id)).map(({ forecast }) => forecast.dealInNow);
    expect(Math.max(...rates) - Math.min(...rates)).toBeLessThan(DANGER_GAP);
  }
});

test("鳴きを勧めるなら、切る牌の話より先に鳴くと言う", () => {
  for (const { advice: { kind, guide }, ko } of cases) {
    if (kind !== "call" || guide.kind !== "same" || guide.candidateIds.some((id) => !/^(pon|chi)/.test(id))) continue;
    expect(textOf(ko, ko.lines)[0]).toMatch(/퐁해요|치해요|치, /);
  }
});

test("危ないと言うのは、実際に放銃率が高い牌だけ", () => {
  for (const { advice: { candidates }, ko } of cases) {
    for (const { id, forecast } of candidates) {
      if (/^(pon|chi)/.test(id) && forecast.dealInNow < DANGER_GAP && ko.notes[id]!.grade !== "best") expect(textOf(ko, ko.notes[id]!.lines).join("")).not.toContain("위험한");
    }
  }
});

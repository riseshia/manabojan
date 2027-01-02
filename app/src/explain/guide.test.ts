import { readFileSync } from "node:fs";
import type { PlayerView } from "@contract";
import { expect, test, vi } from "vitest";
import { advise } from "../advisor";
import { aimsOf } from "../advisor/brief";
import { COMMON_YAKU, DANGER_GAP, LINKS_WIN, PICK } from "../advisor/constants";
import { dangerOf } from "../advisor/danger";
import { linksOf } from "../advisor/effects";
import { genbutsuOf, heldTiles, sightOf } from "../advisor/sight";
import { EXAMPLES } from "../advisor/testing/examples";
import { positionView } from "../advisor/testing/position";
import { roundViews } from "../advisor/testing/rounds";
import scenes from "../advisor/testing/studyScenes.json";
import { countDora, kindOf } from "../advisor/tiles";
import type { Advice, Candidate, Effect, LoneHonor, Threat } from "../advisor/types";
import { rangeOf } from "../advisor/spread";
import { percentOf } from "./guide";
import { type GuideLine, type GuideText, LANGS, aimName, explainGuide, isSameKan, plainText } from "./index";
import { factsOf, isKorean, wrongJosa } from "./testing/checks";

vi.setConfig({ testTimeout: 120_000 });

const sceneViews = scenes as unknown as Record<keyof typeof scenes, PlayerView>;
const views = [
  ...Object.values(EXAMPLES), ...Object.values(sceneViews),
  ...[31, 32, 33, 34, 35, 36].flatMap((seed) => roundViews(seed).filter((_, index) => index % 4 === seed % 4)),
  // リーチとダマの差が点だけの局面
  roundViews(40)[35]!,
];
const cases = views.map((view) => {
  const advice = advise(view)!;
  return { view, advice, ja: explainGuide(advice, "ja"), ko: explainGuide(advice, "ko") };
});
const both = cases.flatMap(({ ja, ko }) => [ja, ko]);
const textOf = ({ lang }: GuideText, lines: GuideLine[]) => lines.map(({ inlines }) => plainText(inlines, lang));
const linesOf = ({ lines, options, notes, kans }: GuideText) => [
  ...lines, ...options.map(({ label }) => ({ inlines: label, evidence: [] })),
  ...Object.values(notes).flatMap(({ title, lines }) => [{ inlines: title, evidence: [] }, ...lines]), ...kans.flat(),
];
const noteOf = (guide: GuideText, id: string) => textOf(guide, guide.notes[id]!.lines);
const sentencesIn = (lang: "ko" | "ja", texts: string[]) => texts.flatMap((text) => text.match(lang === "ko" ? /요\./g : /。/g) ?? []).length;
const candidateOf = ({ candidates }: Advice, id: string): Candidate => candidates.find((each) => each.id === id)!;
/** 局面、候補、その候補を選ぶとどうなるか */
const effects = cases.flatMap(({ view, advice, ja, ko }) => Object.values(advice.brief.effects).map((effect: Effect) => ({ view, advice, ja, ko, effect, own: candidateOf(advice, effect.candidateId), best: candidateOf(advice, advice.brief.candidateId) })));

test("上は結論と理由で二文、分かれ道と着順を言うときは四文まで、下は二文までで、三文にするのは危険があるときだけ", () => {
  for (const { advice: { brief }, ja, ko } of cases) for (const guide of [ja, ko]) {
    const [head, reason] = guide.lines.map((line) => sentencesIn(guide.lang, textOf(guide, [line])));
    expect(head).toBe(1);
    // 理由が二文以上になるのは、分かれ道か、最後の局の着順を言うときだけ
    expect(reason).toBeLessThanOrEqual(brief.why.code === "FORK" || brief.why.code === "PLACE" || brief.chase ? 3 : 1);
  }
  for (const { ja, ko, effect, own } of effects) {
    for (const guide of [ja, ko]) {
      const texts = noteOf(guide, effect.candidateId);
      expect(sentencesIn(guide.lang, texts)).toBeLessThanOrEqual(effect.risk ? 3 : 2);
      expect(new Set(texts).size).toBe(texts.length);
      expect(texts.every((text) => text.trim().length > 0)).toBe(true);
      // 今アガるなら、上の一文で足りる
      expect(texts.length > 0).toBe(own.plan !== "win");
    }
  }
});

test("すべての候補と、切れる牌のすべてに、選ぶとどうなるかがある", () => {
  for (const { view, advice, ko } of cases) {
    expect(Object.keys(ko.notes).sort()).toEqual(advice.candidates.map(({ id }) => id).sort());
    if (view.respondingTo) continue;
    const legal = new Set(view.legalActions.flatMap((action) => (action.type === "discard" ? [action.tile] : [])));
    for (const tile of heldTiles(view)) if (legal.has(tile)) expect(ko.notes[ko.byTile[tile]!]).toBeDefined();
  }
});

test("日本語では「期待点数」と書き、「期待点」で止めない", () => {
  const texts = cases.flatMap(({ ja }) => textOf(ja, linesOf(ja)));
  expect(texts.some((text) => text.includes("期待点数"))).toBe(true);
  for (const text of texts) expect(text).not.toMatch(/期待点(?!数)|期待点数数/);
});

test("同じ番の候補は、題だけで見分けられる", () => {
  for (const guide of both) {
    const titles = Object.values(guide.notes).map(({ title }) => plainText(title, guide.lang));
    expect(new Set(titles).size).toBe(titles.length);
  }
});

test("下りを勧める局面では、受け入れや点の話をしない", () => {
  const folds = effects.filter(({ advice, own }) => advice.brief.isFold && own.plan === "fold");
  expect(folds.length).toBeGreaterThan(0);
  for (const { ko, effect } of folds) expect(noteOf(ko, effect.candidateId).join("")).not.toMatch(/유효패|받을 수|점수|나는/);
});

test("結論は、命じずに提案の形で言う", () => {
  const isProposal = { ko: /^[^.]*추천해요\.$/, ja: /^[^。]*(推奨します|おすすめです)。$/ };
  // 二つの道を並べるときは、何を望むならその道かを言う
  const isRoad = { ko: /^(빨리 나고 싶다면|높은 점수를 노린다면|속도와 점수를 고루 본다면) [^.]*(이에요|예요)\.$/, ja: /^(早くアガりたいなら|高い点数を狙うなら|速さと点数の両方を見るなら)、[^。]*です。$/ };
  for (const { advice: { brief: { why } }, ja, ko } of cases) for (const guide of [ja, ko]) {
    expect(textOf(guide, [guide.lines[0]])[0]).toMatch((why.code === "FORK" && !why.isCostly ? isRoad : isProposal)[guide.lang]);
  }
  for (const { ko } of cases) expect(textOf(ko, linesOf(ko)).filter((text) => /(내려|노려|버려|울어|리치해|넘겨)요\./.test(text))).toEqual([]);
});

test("プレイヤーの考えを言い当てず、データの傾向を理由にしない", () => {
  const banned = { ko: /생각이에요|노리고 있어요|고수|데이터|통계|평균|손해|멘젠이라/, ja: /つもりです|狙っています|上級者|データ|統計|平均|損/ };
  for (const lang of LANGS) expect(cases.flatMap((each) => textOf(each[lang], linesOf(each[lang]))).filter((text) => banned[lang].test(text))).toEqual([]);
});

test("危険は、リーチした人か、二度以上鳴いた人についてだけ言う", () => {
  let [riichi, open] = [0, 0];
  // 三度鳴いた相手に当たることがある局面
  const called = roundViews(37)[43]!;
  for (const { view, effect: { risk } } of [...effects, ...Object.values(advise(called)!.brief.effects).map((effect) => ({ view: called, effect }))]) {
    if (!risk) continue;
    const told = [...risk.safe, ...(risk.code === "THREAT" ? risk.hits : [])];
    for (const { player } of told) {
      const { riichi: { status }, melds } = view.players[player];
      if (status !== "none") riichi += 1;
      else {
        open += 1;
        expect(risk.safe.map((each) => each.player)).not.toContain(player);
        expect(melds.length).toBeGreaterThanOrEqual(2);
        // 当たりうるリーチ者がいれば、鳴いただけの人の話はしない
        expect(told.filter((each) => view.players[each.player].riichi.status !== "none")).toHaveLength(risk.safe.length);
      }
    }
  }
  expect(riichi).toBeGreaterThan(0);
  expect(open).toBeGreaterThan(0);
});

test("推奨より危険と言う牌は、放銃の確率がはっきり高い", () => {
  let count = 0;
  for (const { effect: { risk }, own, best } of effects) {
    if (risk?.code !== "THREAT" || !risk.isWorse) continue;
    count += 1;
    expect(own.forecast.dealInNow).toBeGreaterThan(best.forecast.dealInNow);
  }
  expect(count).toBeGreaterThan(0);
});

test("門前が崩れると言うのは、鳴く候補だけ", () => {
  let count = 0;
  for (const { effect: { causes }, own } of effects) {
    if (!causes.some(({ code }) => code === "NO_RIICHI")) continue;
    count += 1;
    expect(["pon", "chi"]).toContain(own.steps[0].type);
  }
  expect(count).toBeGreaterThan(0);
});

test("狙えると言う役に使えない牌が残っていれば、その牌も切ると言う", () => {
  let blocked = 0;
  for (const { view, effect: { hopes }, own, ko } of effects) {
    const last = own.steps.at(-1)!;
    const rest = [...heldTiles(view)];
    if (last.type === "discard") rest.splice(rest.indexOf(last.tile), 1);
    for (const { id, blockers } of hopes) {
      expect(COMMON_YAKU).not.toContain(id);
      expect(own.forecast.aims.find((aim) => aim.id === id)!.share).toBeGreaterThan(0.25);
      if (id !== "tanyao" || own.steps[0].type !== "discard") continue;
      expect(blockers).toEqual(rest.filter((tile) => tile.endsWith("z") || /^[19]/.test(tile)));
      if (blockers.length === 0) continue;
      blocked += 1;
      expect(noteOf(ko, own.id).join("")).toMatch(/까지 버리면 [^.]*탕야오[^.]*도 노릴 수/);
    }
  }
  expect(blocked).toBeGreaterThan(0);
});

test("確率の文は根拠の値と合い、推奨と比べる向きも合う", () => {
  const directions = new Set<string>();
  const reasons = new Set<string>();
  for (const { effect: { chance, merit, causes }, own, best, advice, ko } of effects) {
    if (!chance) continue;
    directions.add(chance.than);
    const said = noteOf(ko, own.id).join("");
    const told = said.match(/날 확률은 (\d+)%쯤/);
    // 表の値と5ポイント以上ずれて見えない
    if (told) expect(Math.abs(Number(told[1]) - own.forecast.win * 100)).toBeLessThanOrEqual(3.01);
    if (told && own.shanten <= 1) expect(Number(told[1])).toBe(Math.round(own.forecast.win * 100));
    if (told && chance.than === "less") expect(Number(told[1])).toBeLessThan(percentOf(best));
    if (told && chance.than === "more") expect(Number(told[1])).toBeGreaterThan(percentOf(best));
    // テンパイまでの枚数は、一枚のカードで一度だけ言う
    expect((said.match(/텐파이까지/g) ?? []).length).toBeLessThanOrEqual(1);
    if (chance.reason) {
      reasons.add(chance.reason.code);
      expect(chance.than).toBe("own");
      if (chance.reason.code === "DISTANCE") expect([chance.reason.count, own.forecast.win < 0.5]).toEqual([own.shanten, true]);
      if (chance.reason.code === "RIICHI") expect(advice.candidates.length > 0 && (chance.reason.player !== advice.me)).toBe(true);
      if (chance.reason.code === "TILES") {
        expect(chance.reason.count).toBe(own.ukeire.total);
        expect([...causes, ...(merit ? [merit] : [])].map(({ code }) => code)).not.toEqual(expect.arrayContaining([expect.stringMatching(/WIDEST|WAITS|FEWER/)]));
      }
    }
    expect(chance.win).toBe(own.forecast.win);
    if (chance.than === "same") expect(Math.abs(own.forecast.win - best.forecast.win)).toBeLessThan(0.05);
    if (chance.than === "more") expect(own.forecast.win).toBeGreaterThan(best.forecast.win);
    if (chance.than === "less") expect(own.forecast.win).toBeLessThan(best.forecast.win);
    if (chance.points) expect(own.forecast.points! > best.forecast.points!).toBe(chance.points === "more");
    if (chance.than === "same") expect(advice.brief.picks.find(({ candidateId }) => candidateId === own.id)?.labels ?? []).not.toContain("highChance");
  }
  expect([...directions].sort()).toEqual(["fold", "less", "more", "own", "same"]);
  expect([...reasons]).toEqual(expect.arrayContaining(["DISTANCE", "TILES"]));
});

test("余る牌を理由にするのは、画面の分け方でも余っていて、数も負けていないときだけ", () => {
  const codes = new Set<string>();
  for (const { view, advice: { brief, candidates } } of cases) {
    const { why, division } = brief;
    codes.add(why.code);
    if (why.code !== "LINKS" && why.code !== "SPARE") continue;
    expect(division!.left).toContain(why.tile);
    if (why.code === "SPARE") continue;
    const best = candidates.find(({ id }) => id === brief.candidateId)!;
    const { unseen } = sightOf(view);
    for (const other of why.others) {
      expect(division!.left).toContain(other);
      expect(linksOf(kindOf(why.tile), unseen)).toBeLessThan(linksOf(kindOf(other), unseen));
      const { forecast } = candidates.find(({ steps: [first] }) => first.type === "discard" && first.tile === other)!;
      expect(best.forecast.win).toBeGreaterThanOrEqual(forecast.win - LINKS_WIN);
    }
  }
  expect([...codes]).toEqual(expect.arrayContaining(["WIN", "FAR", "RIICHI_POINTS", "WAITS", "HONOR", "LINKS", "SPARE", "RIVAL"]));
});

test("受け入れと待ちの増減は、数えた枚数と合う", () => {
  for (const { effect: { merit, causes }, own, advice } of effects) {
    const totals = advice.candidates.map(({ ukeire }) => ukeire.total);
    if (merit?.code === "WIDER") expect([merit.to, merit.to > merit.from, totals.includes(merit.from)]).toEqual([own.ukeire.total, true, true]);
    for (const cause of causes) {
      if (cause.code === "FEWER") expect([cause.to, cause.to < cause.from, totals.includes(cause.from), cause.isWait]).toEqual([own.ukeire.total, true, true, own.shanten === 0]);
      if (cause.code === "FARTHER") {
        expect([cause.to, cause.to > cause.from]).toEqual([own.shanten, true]);
        expect(advice.candidates.map(({ shanten }) => shanten)).toContain(cause.from);
      }
    }
  }
});

test("手牌の分け方は、切ったあとの手牌をちょうど使い切る", () => {
  let count = 0;
  for (const { view, advice: { brief, candidates } } of cases) {
    if (!brief.division) continue;
    count += 1;
    const [first, last] = [candidates.find(({ id }) => id === brief.candidateId)!.steps[0], candidates.find(({ id }) => id === brief.candidateId)!.steps.at(-1)!];
    const called = first.type === "pon" || first.type === "chi" ? [view.respondingTo!.tile] : [];
    const { blocks, left } = brief.division;
    expect([...blocks.flatMap(({ held }) => held), ...left].sort()).toEqual([...heldTiles(view), ...called].sort());
    if (last.type === "discard") expect([...left, ...blocks.flatMap(({ held }) => held)]).toContain(last.tile);
    expect(blocks.filter(({ role }) => role === "head").length).toBeLessThanOrEqual(1);
  }
  expect(count).toBeGreaterThan(0);
});

test("点の分布は合計が1で平均が期待点数と合い、形を数えられる手にはほぼあり、範囲は8割を含む", () => {
  const countable = effects.filter(({ own: { shanten, forecast: { win } } }) => win >= PICK.listable && shanten <= 5);
  expect(countable.filter(({ own }) => own.forecast.spread).length / countable.length).toBeGreaterThan(0.85);
  for (const { own: { forecast: { spread, win, points } } } of effects) {
    if (!spread) continue;
    expect(spread.scores.reduce((sum, [, share]) => sum + share, 0)).toBeCloseTo(1, 6);
    const [low, high] = rangeOf(spread);
    expect(spread.scores.reduce((sum, [score, share]) => sum + (score >= low && score <= high ? share : 0), 0)).toBeGreaterThanOrEqual(0.8 - 1e-9);
    // 完成形まで数えた分布は、期待点数と同じ計算から出る
    if (!spread.isRough && points! < 30000) expect(Math.abs(spread.scores.reduce((sum, [score, share]) => sum + score * share, 0) / points! - 1)).toBeLessThan(0.15);
  }
});

/** 結論、理由、推奨を選ぶとどうなるか、三つの候補の順 */
const SCENE_TEXTS: Record<keyof typeof scenes, Record<"ko" | "ja", string[]>> = {
  s3: {
    ko: [
      "2삭을 버리고 다마텐으로 두는 걸 추천해요.",
      "리치하면 나중에 내릴 수 없어요.",
      "CPU 1의 단기에는 쏘일 수 있지만, 3삭이 다 보여서 양면에는 안 쏘여요.",
      "안 보이는 5만 3장을 기다리지만, 역이 없어서 론할 수 없어요.",
      "이번 국에 날 확률은 15%쯤이에요.",
      "밸런스",
      "고타점·확률",
    ],
    ja: [
      "2索を切ってダマにするのがおすすめです。",
      "リーチすると、後でオリられません。",
      "CPU 1の単騎には当たることがありますが、3索がすべて見えているので、両面には当たりません。",
      "見えていない5萬3枚を待ちますが、役がないのでロンできません。",
      "この局でアガれる確率は15%くらいです。",
      "バランス",
      "高打点・確率",
    ],
  },
  s52: {
    ko: [
      "남을 버리는 걸 추천해요.",
      "7만을 버리면 탕야오에 못 쓰는 남이 남아요.",
      "유효패 8장을 그대로 받을 수 있어요.",
      "탕야오를 노릴 수 있고, 이번 국에 날 확률은 45%쯤이에요.",
    ],
    ja: [
      "南切りを推奨します。",
      "7萬を切ると、タンヤオに使えない南が残ります。",
      "受け入れは8枚のままです。",
      "タンヤオを狙え、この局でアガれる確率は45%くらいです。",
    ],
  },
  s54: {
    ko: [
      "적5삭을 버리는 걸 추천해요.",
      "중을 버리면 유효패는 더 많지만, 혼일색에 못 쓰는 적5삭이 남아요.",
      "유효패가 37장에서 22장으로 줄고, 도라 적5삭을 쓸 수 없어요.",
      "혼일색을 노릴 수 있고, 이번 국에 날 확률은 46%쯤이에요.",
      "밸런스·확률",
      "고타점",
    ],
    ja: [
      "赤5索切りを推奨します。",
      "中を切ると、受け入れは多くなりますが、ホンイツに使えない赤5索が残ります。",
      "受け入れが37枚から22枚に減り、ドラの赤5索を使えません。",
      "ホンイツを狙え、この局でアガれる確率は46%くらいです。",
      "バランス・確率",
      "高打点",
    ],
  },
  s55: {
    ko: [
      "5만을 버리는 걸 추천해요.",
      "4만을 버리면 기다리는 패는 더 많지만, 또이또이는 노릴 수 없어요.",
      "안 보이는 4·9만 4장을 기다려요.",
      "또이또이가 붙고, 이번 국에 날 확률은 66%쯤이에요.",
    ],
    ja: [
      "5萬切りを推奨します。",
      "4萬を切ると、待ちの牌は多くなりますが、トイトイは狙えません。",
      "見えていない4・9萬4枚を待ちます。",
      "トイトイが付き、この局でアガれる確率は66%くらいです。",
    ],
  },
  s101: {
    ko: [
      "1통을 버리고 내리는 걸 추천해요.",
      "2장이 더 와야 텐파이라서, 친인 CPU 3의 리치에 맞설 만한 손패가 아니에요.",
      "친인 CPU 3이 이미 버린 패라 안 쏘여요.",
      "이 뒤에 버릴 안전한 패도 3장 있어요.",
    ],
    ja: [
      "1筒を切ってオリるのがおすすめです。",
      "テンパイまであと2枚必要なので、親のCPU 3のリーチに向かえる手牌ではありません。",
      "親のCPU 3がすでに切った牌なので、当たりません。",
      "この後に切れる安全な牌も、3枚あります。",
    ],
  },
  s305: {
    ko: [
      "9만을 버리는 걸 추천해요.",
      "3만을 버리면 유효패는 더 많지만, 탕야오에 못 쓰는 9만이 남아요.",
      "유효패가 31장에서 25장으로 줄어요.",
      "탕야오를 노릴 수 있고, 이번 국에 날 확률은 39%쯤이에요.",
      "밸런스·고타점",
      "확률",
    ],
    ja: [
      "9萬切りを推奨します。",
      "3萬を切ると、受け入れは多くなりますが、タンヤオに使えない9萬が残ります。",
      "受け入れが31枚から25枚に減ります。",
      "タンヤオを狙え、この局でアガれる確率は39%くらいです。",
      "バランス・高打点",
      "確率",
    ],
  },
  s310: {
    ko: [
      "3삭을 버리는 걸 추천해요.",
      "5통을 버리면 6통을 받을 수 없게 돼요.",
      "유효패 11장을 그대로 받을 수 있어요.",
      "일기통관을 노릴 수 있고, 이번 국에 날 확률은 31%쯤이에요.",
    ],
    ja: [
      "3索切りを推奨します。",
      "5筒を切ると、6筒を受け入れられません。",
      "受け入れは11枚のままです。",
      "イッツーを狙え、この局でアガれる確率は31%くらいです。",
    ],
  },
};

test.each(Object.entries(SCENE_TEXTS))("%s: 結論、理由、推奨を選ぶとどうなるか、候補を計算から書く", (name, expected) => {
  const advice = advise(sceneViews[name as keyof typeof scenes])!;
  for (const lang of LANGS) {
    const guide = explainGuide(advice, lang);
    const options = guide.options.map(({ label }) => plainText(label, lang));
    expect([...textOf(guide, guide.lines), ...noteOf(guide, advice.brief.candidateId), ...options]).toEqual(expected[lang]);
  }
});

test("きっかけの手: 南を切ると頭と一枚を失い、タンヤオには残りの牌も要ると言う", () => {
  const view = positionView({ rivers: ["5z5m", "3z1p", "5s5z", "1z"], hand: "348m244p46678s22z1s", me: "北", dora: "6z" });
  const advice = advise(view)!;
  const [ko, ja] = [explainGuide(advice, "ko"), explainGuide(advice, "ja")];
  expect(textOf(ko, ko.lines)).toEqual([
    "1삭을 버리는 걸 추천해요.",
    "남는 패 1삭·8만·4통 중에서 1삭이 이어질 패가 가장 적어요.",
  ]);
  expect(noteOf(ko, ko.byTile["2z"]!)).toEqual([
    "남 또이츠가 깨져서, 텐파이까지 필요한 패가 2장에서 3장으로 늘어요.",
    "1삭과 나머지 남까지 버리면 탕야오도 노릴 수 있고, 날 확률은 15%쯤으로 낮아져요.",
  ]);
  expect(noteOf(ja, ja.byTile["2z"]!)).toEqual([
    "南の対子が崩れて、テンパイまでに必要な牌が2枚から3枚に増えます。",
    "1索と残りの南も切ればタンヤオも狙え、アガれる確率は15%くらいに下がります。",
  ]);
});

test("役にならない字牌の対子を切る文は、手にある役牌の枚数で変わる", () => {
  const northOf = (hand: string, rivers: [string, string, string, string] = ["1z9s", "9m1s", "1m2z", "9p1z"], dora = "5s") => {
    const guide = explainGuide(advise(positionView({ rivers, hand, me: "東", dora }))!, "ko");
    return noteOf(guide, guide.byTile["4z"]!)[0];
  };
  expect(northOf("234m567p38s9m44z777z")).toBe("중으로 역이 이미 있어서 울어도 날 수 있지만, 북 또이츠가 깨져 머리를 다시 만들어야 하고, 텐파이까지 필요한 패가 1장에서 2장으로 늘어요.");
  expect(northOf("234m567p38s9m44z1p77z")).toBe("남은 중을 퐁하면 역이 되지만, 북 또이츠가 깨져 중을 머리로 쓰면 역이 안 되고, 텐파이까지 필요한 패가 2장에서 3장으로 늘어요.");
  expect(northOf("234m567p38s9m44z1p6s7z")).toBe("북 또이츠가 깨져 머리를 다시 만들어야 하고, 텐파이까지 필요한 패가 2장에서 3장으로 늘어요.");
  // 三元牌でなくても同じ。東場の親なので、東も役になる
  expect(northOf("234m567p38s9m44z111z", ["9s", "9m1s", "1m2z", "9p"])).toMatch(/^동으로 역이 이미 있어서/);
  // 残りの中が見えていれば、ポンの話をしない
  expect(northOf("234m567p38s9m44z1p77z", ["1z9s", "9m7z", "1m7z", "9p1z"])).not.toMatch(/퐁|역/);
  // ほかの対子が雀頭になれるなら、作り直すとは言わない
  expect(northOf("234m567p38s99m44z1p7z")).not.toMatch(/머리/);
});

test("両面で当たらない牌は、両面が消えた理由と、残っている形を言う", () => {
  const { advice } = cases.find(({ advice: { brief, kind } }) => kind === "turn" && !brief.isFold)!;
  const [, other] = advice.candidates;
  const player = ((advice.me + 2) % 4) as typeof advice.me;
  const riskWith = (hit: Partial<Threat>, more: { isWorse?: boolean; isLeast?: boolean } = {}): Effect["risk"] =>
    ({ code: "THREAT", tile: "2s", hits: [{ ...base, ...hit }], worst: player, safe: [], isWorse: false, isLeast: false, crowd: null, ...more });
  const base: Threat = {
    player, isRiichi: true, melds: 0, tile: "2s", holds: [],
    shapes: [{ shape: "kanchan", holds: [18, 20] }, { shape: "shanpon", holds: [19, 19] }, { shape: "tanki", holds: [19] }], cleared: { safe: [22], gone: [] },
  };
  const told = (risk: Effect["risk"], lang: "ko" | "ja") => {
    const effect: Effect = { ...advice.brief.effects[other!.id]!, risk };
    return noteOf(explainGuide({ ...advice, dealer: advice.me, brief: { ...advice.brief, effects: { [other!.id]: effect } } }, lang), other!.id)[0];
  };
  expect(told(riskWith({}), "ko")).toBe("CPU 2의 13삭 간짱·샨퐁·단기에는 쏘일 수 있지만, 5삭이 안전해서 양면에는 안 쏘여요.");
  expect(told(riskWith({}), "ja")).toBe("CPU 2の13索のカンチャン・シャンポン・単騎には当たることがありますが、5索が安全なので、両面には当たりません。");
  const gone = riskWith({ shapes: base.shapes.slice(1), cleared: { safe: [], gone: [20] } }, { isWorse: true });
  expect(told(gone, "ko")).toMatch(/^3삭이 다 보여서 양면에는 안 쏘여도, CPU 2의 샨퐁·단기에는 쏘일 수 있어서 .+보다 더 위험해요\.$/);
  expect(told(riskWith({ isRiichi: false, melds: 2 }), "ko")).toMatch(/^두 번 운 CPU 2는 텐파이일 수 있고, /);
  expect(told(riskWith({}, { isLeast: true }), "ko")).toBe("CPU 2의 13삭 간짱·샨퐁·단기에는 쏘일 수 있지만, 손패 중에서는 가장 덜 위험해요.");
});

test("字牌を切る理由の文", () => {
  const { advice } = cases[0]!;
  const told = (honor: Partial<LoneHonor>, seat: number) => (["ko", "ja"] as const).map((lang) => {
    const loneHonor: LoneHonor = { tile: "6z", seen: 1, isWind: false, isSeat: false, isRound: false, evidence: [], ...honor };
    const dealer = ((advice.me - seat + 4) % 4) as typeof advice.dealer;
    const guide = explainGuide({ ...advice, dealer, roundWind: 0, brief: { ...advice.brief, why: { code: "HONOR", honor: loneHonor } } }, lang);
    return textOf(guide, [guide.lines[1]]).join("");
  });
  expect(told({}, 0)).toEqual(["발은 이미 1장 나와서, 남은 2장을 모아 역을 만들기 어려워요.", "發はすでに1枚出ていて、残りの2枚を集めて役にするのは難しいです。"]);
  expect(told({ seen: 2 }, 0)).toEqual(["발은 이미 2장 나와서 이제 머리로만 쓸 수 있어요.", "發はすでに2枚出ていて、もう雀頭にしか使えません。"]);
  expect(told({ seen: 3 }, 0)).toEqual(["발은 4장이 다 보여서 더는 쓸 수 없어요.", "發は4枚とも見えていて、もう使えません。"]);
  expect(told({ tile: "4z", seen: 0, isWind: true }, 1)).toEqual(["동장의 남가라서, 북을 3장 모아도 역이 안 돼요.", "東場の南家なので、北は3枚集めても役になりません。"]);
  expect(told({ tile: "2z", isWind: true, isSeat: true }, 1)).toEqual(["남가라서 남을 모으면 역이 되지만, 이미 1장 나와서 나머지 2장을 모으기 어려워요.", "南家なので南は集めれば役になりますが、すでに1枚出ていて、残りの2枚を集めるのは難しいです。"]);
  expect(told({ tile: "1z", seen: 2, isWind: true, isSeat: true, isRound: true }, 0)).toEqual(["동장의 동가라서 동을 모으면 역이 되지만, 이미 2장 나와서 이제 머리로만 쓸 수 있어요.", "東場の東家なので東は集めれば役になりますが、すでに2枚出ていて、もう雀頭にしか使えません。"]);
});

test("字牌を別の役に使う手では、役にしにくいことを切る理由にしない", () => {
  const pairs = advise(positionView({ rivers: ["7z9m1s2p", "7z1m9s8p", "9p1m2s8s", "9m1p8m"], hand: "2244m55p3366s9p16z7z", me: "北", dora: "4m" }))!;
  expect([pairs.brief.candidateId, pairs.brief.why.code]).toEqual(["discard:7z:tsumogiri", "SPARE"]);
  for (const { advice: { brief, candidates } } of cases) {
    if (brief.why.code !== "HONOR" || brief.why.honor.seen >= 3) continue;
    const { aims } = candidateOf({ candidates } as Advice, brief.candidateId).forecast;
    expect(aims.filter(({ id, share }) => ["kokushi", "chiitoitsu", "toitoi", "honitsu"].includes(id) && share >= 0.5)).toEqual([]);
  }
});

test("二つの言語は、同じ牌と数を挙げる", () => {
  for (const { ja, ko } of cases) {
    expect(linesOf(ko).map(({ inlines }) => factsOf(inlines))).toEqual(linesOf(ja).map(({ inlines }) => factsOf(inlines)));
  }
});

test("韓国語の文は、手牌を「손」と略さない", () => {
  const files = ["./guide.ko.ts", "./ko.ts", "./glossary.ts", "../i18n/text/ko.ts"];
  const lines = files.flatMap((file) => readFileSync(new URL(file, import.meta.url), "utf8").split("\n"));
  expect(lines.filter((line) => /(?<![가-힣])손(?!패|해)/.test(line))).toEqual([]);
});

test("使わないと決めた言い方がない", () => {
  const banned = { ko: /멀어[지져]|가까워|번에 [한두세] 번|방총|론당|종|버리면 안 돼|밀[어기고다]|접어|나아가|버틸|답지|딱히|1등|[+−]|undefined|NaN|null|(?<![\d,])\d{4,}점/, ja: /遠[くざ]|近づ|回に[一二三]回|種|切ってはいけ|押し|特にな|[+＋−]|undefined|NaN|null|,\d{3}点/ };
  for (const lang of LANGS) {
    const said = cases.flatMap((each) => linesOf(each[lang]));
    const texts = said.map(({ inlines }) => plainText(inlines, lang));
    expect(texts.filter((text) => banned[lang].test(text))).toEqual([]);
    if (lang === "ko") {
      expect(texts.filter((text) => !isKorean(text))).toEqual([]);
      expect(said.flatMap(({ inlines }) => wrongJosa(inlines))).toEqual([]);
    }
  }
});

test("現物や筋という用語だけで、安全な理由を済ませない", () => {
  for (const lang of LANGS) {
    const terms = cases.flatMap((each) => linesOf(each[lang])).flatMap(({ inlines }) => inlines).flatMap((inline) => (inline.t === "term" ? [inline.id] : []));
    expect(terms.filter((id) => id === "genbutsu" || id === "suji" || id === "kabe")).toEqual([]);
  }
});

test("三つの候補は牌が重ならず、推奨から始まり、下りと鳴きの判断では並べない", () => {
  let split = 0;
  for (const { advice: { brief, candidates, kind }, ko } of cases) {
    const { picks } = brief;
    expect(ko.options).toHaveLength(picks.length > 1 ? picks.length : 0);
    if (picks.length === 0) continue;
    split += Number(picks.length > 1);
    expect([kind, brief.isFold]).toEqual(["turn", false]);
    expect(picks[0]!.candidateId).toBe(brief.candidateId);
    expect(new Set(picks.map(({ candidateId }) => candidateId)).size).toBe(picks.length);
    expect(picks.flatMap(({ labels }) => labels).sort()).toEqual(["balance", "highChance", "highPoints"]);
    const best = candidates.find(({ id }) => id === brief.candidateId)!;
    for (const { candidateId } of picks) {
      const { forecast } = candidates.find(({ id }) => id === candidateId)!;
      expect(forecast.win).toBeGreaterThanOrEqual(PICK.listable);
      expect(forecast.dealInNow - best.forecast.dealInNow).toBeLessThan(DANGER_GAP);
    }
  }
  expect(split).toBeGreaterThan(0);
});

test("同じ役牌の対子を残す候補なら、どれを切ってもその役牌の話をする", () => {
  const view = positionView({ rivers: ["9m1z5z", "4z9p", "3z1s", "2z9s"], hand: "44m11p34s788s55z66z", me: "北", dora: "4m", respondTo: "東" });
  const { candidates, brief } = advise(view)!;
  const named = (key: string) => brief.effects[candidates.find(({ id }) => id === `pon:5z5z>discard:${key}`)!.id]!.hopes.some(({ id }) => id === "yakuhaiHatsu");
  expect(["1p", "3s", "4s", "7s", "8s"].map(named)).toEqual([true, true, true, true, true]);
  expect(named("6z")).toBe(false);
});

test("相手のリーチが理由なら、強調する牌はその相手の河にある", () => {
  const threatened = cases.filter(({ advice: { brief } }) => brief.rival?.cause?.code === "THREAT");
  expect(threatened.length).toBeGreaterThan(3);
  for (const { view, advice: { brief } } of threatened) {
    const { cause, evidence } = brief.rival!;
    if (cause?.code !== "THREAT") continue;
    expect(cause.hits.map(({ player }) => view.players[player].riichi.status)).not.toContain("none");
    expect(evidence.length).toBeGreaterThan(0);
  }
});

test("放銃の理由は、残っている形と、両面が消えた理由が盤面と合う", () => {
  let cleared = 0;
  for (const { view, advice: { brief } } of cases) {
    const sight = sightOf(view);
    const threats = [brief.rival, ...Object.values(brief.effects).map(({ risk }) => ({ cause: risk }))].flatMap((each) => (each?.cause?.code === "THREAT" ? each.cause.hits : []));
    for (const threat of threats) {
      const kind = kindOf(threat.tile);
      const safe = genbutsuOf(sight, threat.player);
      const rank = kind % 9;
      // [手に持つ二枚, もう一つの待ち]
      const ryanmen = kind >= 27 ? [] : [...(rank <= 5 ? [[kind + 1, kind + 2, kind + 3]] : []), ...(rank >= 3 ? [[kind - 2, kind - 1, kind - 3]] : [])];
      const open = ryanmen.filter(([a, b, other]) => sight.unseen[a!]! > 0 && sight.unseen[b!]! > 0 && !safe.has(other!));
      expect(threat.holds.map((hold) => hold.join()).sort()).toEqual(open.map(([a, b]) => `${a},${b}`).sort());
      expect(threat.cleared !== null).toBe(ryanmen.length > 0 && open.length === 0);
      if (open.length > 0) continue;
      expect(threat.shapes.length).toBeGreaterThan(0);
      for (const { holds } of threat.shapes) for (const held of holds) expect(sight.unseen[held]).toBeGreaterThanOrEqual(holds.filter((each) => each === held).length);
      if (!threat.cleared) continue;
      cleared += 1;
      expect(threat.cleared.safe.every((each) => safe.has(each))).toBe(true);
      expect(threat.cleared.gone.every((each) => sight.unseen[each] === 0)).toBe(true);
      const told = new Set([...threat.cleared.safe, ...threat.cleared.gone]);
      for (const [a, b, other] of ryanmen) expect([a!, b!, other!].some((each) => told.has(each))).toBe(true);
    }
  }
  expect(cleared).toBeGreaterThan(0);
});

/** 二人か三人がリーチしている、自分が切る番の局面 */
const crowded = [
  ...[[1, 63], [4, 48], [5, 70], [7, 54], [11, 87], [12, 44], [13, 48], [19, 48], [4, 60], [20, 79], [35, 54], [40, 47], [98, 46]].map(([seed, index]) => roundViews(seed!)[index!]!),
  positionView({ rivers: ["1z9m5p3m*", "9s2z8p6s*", "4z1s7m", "3z9p1m2s"], hand: "2468m1357p4568s5z3m", me: "西", dora: "7z" }),
  positionView({ rivers: ["1z9m5p3m*", "9s2z8p6s*", "4z1s7m", "3z9p1m2s*"], hand: "2468m1357p4568s5z3m", me: "西", dora: "7z" }),
].map((view) => {
  const advice = advise(view)!;
  return { view, sight: sightOf(view), advice, guides: LANGS.map((lang) => explainGuide(advice, lang)) };
});

test("二人以上がリーチしていれば、だれに安全でだれに当たりうるかを全員分言う", () => {
  const seen = { two: 0, three: 0, mixed: 0, both: 0 };
  for (const { view, sight, advice, guides } of crowded) {
    expect(sight.threats.length).toBeGreaterThan(1);
    for (const { candidateId, risk } of Object.values(advice.brief.effects)) {
      const discard = candidateOf(advice, candidateId).steps.at(-1)!;
      if (discard.type !== "discard" || !risk) continue;
      const kind = kindOf(discard.tile);
      const canHit = sight.threats.filter((player) => !genbutsuOf(sight, player).has(kind) && dangerOf(sight, player, kind).combinations > 0);
      const hits = risk.code === "THREAT" ? risk.hits.filter(({ isRiichi }) => isRiichi).map(({ player }) => player) : [];
      expect([...hits].sort()).toEqual([...canHit].sort());
      expect([...hits, ...risk.safe.map(({ player }) => player)].sort()).toEqual([...sight.threats].sort());
      seen.two += Number(canHit.length === 2);
      seen.three += Number(canHit.length === 3);
      seen.mixed += Number(canHit.length > 0 && risk.safe.length > 0);
      for (const guide of guides) {
        const [first] = noteOf(guide, candidateId);
        const name = (player: number) => `CPU ${(player - view.me + 4) % 4}`;
        if (canHit.length === 3) expect(first).toMatch(/세 사람 모두|3人全員/);
        else for (const player of canHit) expect(first).toContain(name(player));
        if (canHit.length > 0) for (const { player } of risk.safe) expect(first).toMatch(new RegExp(`${name(player)}.*?(안전하|安全で)`));
        if (canHit.length === 0) expect(first).toMatch(/모두에게|누구에게도|全員に|だれにも/);
        if (canHit.length === 2 && /둘 다|の両方/.test(first!)) seen.both += 1;
      }
    }
  }
  for (const count of Object.values(seen)) expect(count).toBeGreaterThan(0);
});

test("安全だと言う理由は、捨て牌と見えている牌に合う", () => {
  const seen = new Set<string>();
  const single = [roundViews(108), roundViews(66), roundViews(37)].flatMap((round) => round.filter((view) => view.decisionId !== null && !view.respondingTo && sightOf(view).threats.length === 1).slice(0, 6));
  for (const { view, advice, guides } of [...crowded, ...single.map((view) => { const advice = advise(view)!; return { view, advice, guides: LANGS.map((lang) => explainGuide(advice, lang)) }; })]) {
    const sight = sightOf(view);
    for (const { candidateId, risk } of Object.values(advice.brief.effects)) {
      if (!risk) continue;
      const kind = kindOf(risk.tile);
      for (const { player, by } of risk.safe) {
        seen.add(by);
        const { river } = view.players[player];
        const declared = river.find(({ riichi }) => riichi)!.seq;
        const isOwn = river.some(({ tile }) => kindOf(tile) === kind);
        const hasPassed = view.players.some(({ river: each, melds }) => each.some(({ tile, seq }) => seq > declared && kindOf(tile) === kind) || melds.some(({ tiles, seq }) => seq !== null && seq > declared && kindOf(tiles[0]!) === kind));
        if (by === "OWN") expect(isOwn).toBe(true);
        if (by === "PASSED") expect([isOwn, hasPassed]).toEqual([false, true]);
        if (by === "NO_SHAPE") expect([isOwn, hasPassed, sight.unseen[kind], dangerOf(sight, player, kind).combinations]).toEqual([false, false, 0, 0]);
      }
      if (risk.code !== "SAFE" || risk.safe.some(({ by }) => by !== "NO_SHAPE")) continue;
      const texts = guides.map((guide) => noteOf(guide, candidateId)[0]);
      expect(texts[0]).toMatch(/4장이 다 보|4枚とも見えて/);
      expect(texts.join("")).not.toMatch(/리치 뒤에|リーチの後/);
    }
  }
  expect([...seen].sort()).toEqual(["NO_SHAPE", "OWN", "PASSED"]);
});

test("二人以上のリーチの文でも、undefinedのような空の値を出さない", () => {
  for (const { guides } of crowded) for (const guide of guides) {
    expect(textOf(guide, linesOf(guide)).filter((text) => /undefined|NaN|null/.test(text))).toEqual([]);
    for (const id of Object.keys(guide.notes)) expect(sentencesIn(guide.lang, noteOf(guide, id))).toBeLessThanOrEqual(3);
  }
});

test("ほかに役がないアガリの名前は、手にあるドラと合う", () => {
  const seen = new Set<string>();
  for (const { view, advice } of cases) {
    for (const candidate of advice.candidates) {
      const row = aimsOf(candidate).find(({ ids }) => ids[0] === "commonOnly" || ids[0] === "menzenTsumo");
      const last = candidate.steps.at(-1)!;
      if (!row || last.type === "ron" || last.type === "tsumo") continue;
      const [ko, ja] = (["ko", "ja"] as const).map((lang) => plainText(aimName(row, advice, lang), lang));
      const hand = heldTiles(view);
      if (last.type === "discard") hand.splice(hand.indexOf(last.tile), 1);
      const count = countDora(hand, view.doraIndicators);
      const isDama = candidate.shanten === 0 && last.type === "discard" && !last.riichi;
      if (candidate.shanten === 0) {
        const [own, ownJa] = isDama ? ["쯔모", "ツモ"] : ["리치", "リーチ"];
        expect([ko, ja]).toEqual(count > 0 ? [`${own} + 도라 ${count}`, `${ownJa}＋ドラ${count}`] : [`${own}만`, `${ownJa}のみ`]);
      } else if (candidate.shanten > 1) {
        // 遠い手では、残るとは限らない枚数を言わない
        expect(ko).toMatch(count > 0 ? /^(리치|쯔모) \+ 도라$/ : /^(리치|쯔모)만$/);
      } else if (/\d/.test(ko!)) expect(ko).toMatch(new RegExp(` ${count}$`));
      seen.add(ko!.replace(/\d/, "N"));
    }
  }
  expect([...seen]).toEqual(expect.arrayContaining(["리치만", "리치 + 도라", "리치 + 도라 N"]));
});

test("一枚だけの字牌を切る理由は、見えている枚数と、自分の風と場の風に合う", () => {
  const seenCounts = new Set<number>();
  for (const { view, advice: { brief } } of cases) {
    if (brief.why.code !== "HONOR") continue;
    const { honor: loneHonor } = brief.why;
    const kind = kindOf(loneHonor.tile);
    const count = (tiles: string[]) => tiles.filter((tile) => tile === loneHonor.tile).length;
    const rivers = view.players.flatMap(({ river }) => river.filter(({ calledBy }) => calledBy === null).map(({ tile }) => tile));
    const melds = view.players.flatMap((player) => player.melds.flatMap(({ tiles }) => tiles));
    expect(count([...heldTiles(view), ...view.hand.melds.flatMap(({ tiles }) => tiles)])).toBe(1);
    expect(loneHonor.seen).toBe(count([...rivers, ...melds, ...view.doraIndicators]));
    expect([loneHonor.isSeat, loneHonor.isRound]).toEqual([kind === 27 + ((view.me - view.dealer + 4) % 4), kind === 27 + view.roundWind]);
    if (loneHonor.seen === 0) expect([loneHonor.isWind, loneHonor.isSeat, loneHonor.isRound]).toEqual([true, false, false]);
    seenCounts.add(loneHonor.seen);
  }
  expect(seenCounts.size).toBeGreaterThan(1);
});

test("切る牌そのものを受け入れられないことだけを、理由にしない", () => {
  for (const { advice: { brief, candidates } } of cases) {
    for (const { candidateId, cause } of [brief.rival ?? [], ...Object.values(brief.effects).map(({ candidateId, causes }) => causes.map((cause) => ({ candidateId, cause })))].flat()) {
      if (cause?.code !== "TILES") continue;
      const last = candidates.find(({ id }) => id === candidateId)!.steps.at(-1)!;
      expect(last.type === "discard" && cause.kinds.every((kind) => kind === kindOf(last.tile))).toBe(false);
    }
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

test("鳴くかどうかの判断では、推奨と反対の行動を比べる", () => {
  let count = 0;
  for (const { view, advice: { brief } } of cases) {
    if (!view.respondingTo || !brief.rival || brief.rival.by === "win") continue;
    count += 1;
    const isCall = (id: string) => /^(pon|chi)/.test(id);
    expect(isCall(brief.rival.candidateId)).toBe(!isCall(brief.candidateId));
  }
  expect(count).toBeGreaterThan(0);
});

test("カンは推奨を作らず、数えられる前後の違いだけを言う", () => {
  const view = positionView({
    rivers: ["9p1z4z1m9s7z", "4z1m9s1z3z7z", "1z9m2z9s1p3z", "4z1p9m2z8m5z"], hand: "234m667p358888s55z", me: "南", dora: "7s", drawn: "8s",
  });
  const action = { type: "ankan", kind: 25 } as const;
  const legal: PlayerView = { ...view, legalActions: [...view.legalActions, action] };
  const advice = advise(legal)!;
  expect(advice.kans).toHaveLength(1);
  expect(isSameKan(advice.kans[0]!.action, action)).toBe(true);
  for (const lang of LANGS) {
    const guide = explainGuide(advice, lang);
    const texts = textOf(guide, guide.kans[0]!);
    expect(texts[0]).toBe({ ko: "깡은 추천을 계산하지 않아요.", ja: "カンの推奨は計算していません。" }[lang]);
    expect(texts).toHaveLength(2);
  }
});

test("どのアガリも、いずれかの役か「リーチのみ」に数える", () => {
  for (const { advice: { candidates } } of cases) {
    for (const { forecast: { aims, win, points } } of candidates) {
      if (win === 0 || points === null || aims.length === 0) continue;
      for (const { share } of aims) expect(share).toBeLessThanOrEqual(1 + 1e-9);
      expect(aims.reduce((sum, { share }) => sum + share, 0)).toBeGreaterThanOrEqual(1 - 1e-9);
      // 一つの役にまとまるアガリなら、その平均が全体の期待点数になる
      if (aims.length === 1) expect(aims[0]!.points).toBeCloseTo(points, 6);
    }
  }
});

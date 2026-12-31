import type { PlayerView } from "@contract";
import { expect, test, vi } from "vitest";
import { advise } from "../advisor";
import { aimsOf } from "../advisor/brief";
import { ALIKE_TOP, COMMON_YAKU, DANGER_GAP, PICK } from "../advisor/constants";
import { genbutsuOf, heldTiles, sightOf } from "../advisor/sight";
import { EXAMPLES } from "../advisor/testing/examples";
import { positionView } from "../advisor/testing/position";
import { roundViews } from "../advisor/testing/rounds";
import scenes from "../advisor/testing/studyScenes.json";
import { countDora, kindOf } from "../advisor/tiles";
import type { Cause, LoneHonor } from "../advisor/types";
import { type GuideLine, type GuideText, LANGS, aimName, explainGuide, isSameKan, plainText } from "./index";
import { factsOf, isKorean, wrongJosa } from "./testing/checks";

vi.setConfig({ testTimeout: 120_000 });

const sceneViews = scenes as unknown as Record<keyof typeof scenes, PlayerView>;
const views = [
  ...Object.values(EXAMPLES), ...Object.values(sceneViews),
  ...[31, 32, 33, 34, 35, 36].flatMap((seed) => roundViews(seed).filter((_, index) => index % 4 === seed % 4)),
];
const cases = views.map((view) => {
  const advice = advise(view)!;
  return { view, advice, ja: explainGuide(advice, "ja"), ko: explainGuide(advice, "ko") };
});
const both = cases.flatMap(({ ja, ko }) => [ja, ko]);
const textOf = ({ lang }: GuideText, lines: GuideLine[]) => lines.map(({ inlines }) => plainText(inlines, lang));
const linesOf = ({ lines, reason, options, notes, kans }: GuideText) => [
  ...lines, ...reason, ...options.flatMap(({ label, aims, overall }) => [label, aims, overall].map((inlines) => ({ inlines, evidence: [] }))),
  ...Object.values(notes).flat(), ...kans.flat(),
];
const sentencesIn = ({ lang }: GuideText, lines: GuideLine[]) => lines.flatMap(({ inlines }) => plainText(inlines, lang).match(lang === "ko" ? /요\./g : /。/g) ?? []).length;

test("理由は三文以内、ほかの牌の評価は四文以内で、空の文や同じ文の繰り返しがない", () => {
  for (const guide of both) {
    expect(sentencesIn(guide, guide.reason)).toBeLessThanOrEqual(3);
    expect(guide.lines).toHaveLength(guide.options.length > 0 ? 1 : 1 + guide.reason.length);
    for (const lines of Object.values(guide.notes)) {
      const texts = textOf(guide, lines);
      expect(sentencesIn(guide, lines.slice(1))).toBeLessThanOrEqual(3);
      expect(new Set(texts).size).toBe(texts.length);
      expect(texts.every((text) => text.trim().length > 0)).toBe(true);
    }
  }
});

test("すべての候補と、切れる牌のすべてに評価がある", () => {
  for (const { view, advice, ko } of cases) {
    expect(Object.keys(ko.notes).sort()).toEqual(advice.candidates.map(({ id }) => id).sort());
    expect(Object.values(ko.notes).every((lines) => lines.length > 0)).toBe(true);
    if (view.respondingTo) continue;
    const legal = new Set(view.legalActions.flatMap((action) => (action.type === "discard" ? [action.tile] : [])));
    for (const tile of heldTiles(view)) if (legal.has(tile)) expect(ko.notes[ko.byTile[tile]!]).toBeDefined();
  }
});

test("推奨の評価は結論と理由そのもので、ほかの牌を損と言うのは、1位の確率がはっきり低いときだけ", () => {
  for (const { advice: { brief, candidates }, ko } of cases) {
    expect(ko.notes[brief.candidateId]).toEqual([ko.lines[0], ...ko.reason]);
    const best = candidates.find(({ id }) => id === brief.candidateId)!;
    for (const { id, forecast } of candidates) {
      if (id === best.id) continue;
      const [head] = textOf(ko, ko.notes[id]!);
      const lead = best.forecast.top - forecast.top;
      if (head!.includes("거의 같아요")) expect(Math.abs(lead)).toBeLessThan(ALIKE_TOP);
      if (/(?<!합치)면 손해예요/.test(head!)) expect(lead).toBeGreaterThanOrEqual(ALIKE_TOP);
      if (brief.picks.some(({ candidateId }) => candidateId === id)) expect(textOf(ko, ko.notes[id]!).join("")).toMatch(/먼저 볼 때 추천해요(?!.*손해)/);
    }
  }
});

test("下りを勧める局面では、受け入れの話をしない", () => {
  const folds = cases.filter(({ advice }) => advice.brief.isFold);
  expect(folds.length).toBeGreaterThan(0);
  for (const { ko } of folds) expect(Object.keys(ko.notes).flatMap((id) => textOf(ko, ko.notes[id]!)).join("")).not.toMatch(/유효패|받을 수 없/);
});

test("得失の向きは、表の数字と合う", () => {
  for (const { advice: { brief, candidates } } of cases) {
    const best = candidates.find(({ id }) => id === brief.candidateId)!;
    for (const { candidateId, changes } of Object.values(brief.reviews)) {
      const own = candidates.find(({ id }) => id === candidateId)!;
      const valueOf = { win: "win", points: "points", dealIn: "dealInNow", top: "top" } as const;
      for (const { metric, isMore } of changes) {
        const [value, base] = metric === "ukeire" ? [own.ukeire.total, best.ukeire.total] : [own.forecast[valueOf[metric]]!, best.forecast[valueOf[metric]]!];
        expect([candidateId, metric, value > base]).toEqual([candidateId, metric, isMore]);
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
  const banned = { ko: /방총|론당|종|버리면 안 돼|밀[어기고다]|접어|나아가|버틸|답지|딱히|1등|[+−]|undefined|NaN|null|(?<![\d,])\d{4,}점/, ja: /種|切ってはいけ|押し|特にな|[+＋−]|undefined|NaN|null|,\d{3}点/ };
  for (const lang of LANGS) {
    const said = cases.flatMap((each) => linesOf(each[lang]));
    const texts = said.map(({ inlines }) => plainText(inlines, lang));
    // 「リーチ＋ドラ2」は表の役名なので、+を許す
    const names = new Set(cases.flatMap((each) => each[lang].options.map(({ aims }) => plainText(aims, lang))));
    expect(texts.filter((text) => banned[lang].test(names.has(text) ? text.replace(/ \+ 도라|＋ドラ/g, "") : text))).toEqual([]);
    if (lang === "ko") {
      expect(texts.filter((text) => !isKorean(text))).toEqual([]);
      expect(said.flatMap(({ inlines }) => wrongJosa(inlines))).toEqual([]);
    }
  }
});

test("結論は、命じずに提案の形で言う", () => {
  const isProposal = { ko: /^[^.]*추천해요\.( [^.]*노릴 수 있어요\.)?$/, ja: /^[^。]*(推奨します|おすすめです)。([^。]*狙えます。)?$/ };
  for (const guide of both) expect(textOf(guide, [guide.lines[0]!])[0]).toMatch(isProposal[guide.lang]);
  // 「普通は〜を切ります」は一般の打ち方の説明なので除く
  for (const { ko } of cases) {
    const told = textOf(ko, linesOf(ko)).filter((text) => !text.startsWith("보통은"));
    expect(told.filter((text) => /(내려|노려|버려|울어|리치해|넘겨)요\./.test(text))).toEqual([]);
  }
});

test("現物や筋という用語だけで、安全な理由を済ませない", () => {
  for (const lang of LANGS) {
    const terms = cases.flatMap((each) => linesOf(each[lang])).flatMap(({ inlines }) => inlines).flatMap((inline) => (inline.t === "term" ? [inline.id] : []));
    expect(terms.filter((id) => id === "genbutsu" || id === "suji" || id === "kabe")).toEqual([]);
  }
});

test("狙うと言う役は、アガリの半分を超えて付くものだけで、リーチやツモは数えない", () => {
  for (const { advice: { brief, candidates } } of cases) {
    const { aims } = candidates.find(({ id }) => id === brief.candidateId)!.forecast;
    for (const id of brief.aim) {
      expect(COMMON_YAKU).not.toContain(id);
      expect(aims.find((aim) => aim.id === id)!.share).toBeGreaterThan(0.5);
    }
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

test("比べて言える違いがない打牌だけを、結論の一行で済ませる", () => {
  const plain = cases.filter(({ advice: { kind, brief } }) => kind === "turn" && !brief.rival && !brief.loneHonor && !brief.win);
  expect(plain.length).toBeGreaterThan(0);
  for (const { advice: { brief, candidates }, ko } of plain) {
    expect(ko.reason).toEqual([]);
    const best = candidates.find(({ id }) => id === brief.candidateId)!;
    const near = candidates.filter(({ shanten, steps }) => steps.at(-1)!.type === "discard" && shanten === Math.min(...candidates.map((each) => each.shanten)));
    expect(best.ukeire.total).toBe(Math.max(...near.map(({ ukeire }) => ukeire.total)));
  }
});

/** 結論、理由、三つの候補の順 */
const SCENE_TEXTS: Record<keyof typeof scenes, Record<"ko" | "ja", string[]>> = {
  s3: {
    ko: [
      "2삭을 버리고 리치하는 걸 추천해요.",
      "보통은 적5만을 버리고 리치해서 2·5삭을 기다려요.",
      "그런데 CPU 1이 리치했고, 적5만은 67만 양면에 걸릴 수 있어서 쏘일 확률이 25%예요.",
      "기다리는 패는 똑같이 3장 남아 있어요.",
    ],
    ja: [
      "2索切りリーチを推奨します。",
      "普通は赤5萬を切ってリーチし、2・5索を待ちます。",
      "でも、CPU 1がリーチしていて、赤5萬は67萬の両面に当たることがあり、放銃の確率は25%です。",
      "待ちの牌は、どちらも同じ3枚が残っています。",
    ],
  },
  s52: {
    ko: [
      "남을 버리는 걸 추천해요. 탕야오를 노릴 수 있어요.",
      "7삭을 버리면 탕야오에 못 쓰는 남이 남아요.",
      "1위 확률은 거의 같아요.",
      "밸런스·확률 | 탕야오 | 전체 화료 확률 31%, 기대 점수 8,700점",
      "고타점 | 삼색동순 15%(10,900점) | 전체 화료 확률 25%, 기대 점수 9,900점",
    ],
    ja: [
      "南切りを推奨します。タンヤオを狙えます。",
      "7索を切ると、タンヤオに使えない南が残ります。",
      "トップの確率はほぼ同じです。",
      "バランス・確率 | タンヤオ | 全体のアガリ確率 31%、期待点 8700点",
      "高打点 | 三色同順 15%（10900点） | 全体のアガリ確率 25%、期待点 9900点",
    ],
  },
  s54: {
    ko: [
      "적5삭을 버리는 걸 추천해요. 혼일색을 노릴 수 있어요.",
      "중을 버리면 유효패가 15장 더 많아요.",
      "그런데 중을 버리면 혼일색에 못 쓰는 적5삭이 남아서 화료 확률이 32%고, 적5삭을 버리면 49%예요.",
    ],
    ja: [
      "赤5索切りを推奨します。ホンイツを狙えます。",
      "中を切ると、受け入れが15枚多くなります。",
      "でも、中を切るとホンイツに使えない赤5索が残り、アガリ確率は32%ですが、赤5索を切ると49%です。",
    ],
  },
  s55: {
    ko: [
      "5만을 버리는 걸 추천해요. 또이또이를 노릴 수 있어요.",
      "보통은 4만을 버리고 3·6만을 기다려요.",
      "그런데 4만을 버리면 또이또이를 노릴 수 없어서 기대 점수가 1,100점이고, 5만을 버리면 5,200점이에요.",
      "화료 확률은 4만을 버리는 쪽이 더 높지만, 1위 확률은 5만을 버리는 쪽이 더 높아요.",
      "밸런스·고타점 | 중·또이또이 | 전체 화료 확률 62%, 기대 점수 5,200점",
      "확률 | 중 | 전체 화료 확률 75%, 기대 점수 1,100점",
    ],
    ja: [
      "5萬切りを推奨します。トイトイを狙えます。",
      "普通は4萬を切って3・6萬を待ちます。",
      "でも、4萬を切るとトイトイを狙えず、期待点は1100点ですが、5萬を切ると5200点です。",
      "アガリ確率は4萬切りのほうが高いですが、トップの確率は5萬切りのほうが高いです。",
      "バランス・高打点 | 中・トイトイ | 全体のアガリ確率 62%、期待点 5200点",
      "確率 | 中 | 全体のアガリ確率 75%、期待点 1100点",
    ],
  },
  s101: {
    ko: [
      "3만을 버리고 내리는 걸 추천해요.",
      "보통은 백을 버려요.",
      "그런데 친인 CPU 3이 리치했고, 백은 같은 패를 들고 기다리는 샨퐁, 단기에 걸릴 수 있어서 쏘일 확률이 6%예요.",
      "텐파이까지 2장이 더 필요한데 쯔모할 기회는 5번쯤이라, 화료하기 어려워요.",
    ],
    ja: [
      "3萬を切ってオリるのがおすすめです。",
      "普通は白を切ります。",
      "でも、親のCPU 3がリーチしていて、白は同じ牌を持って待つシャンポン・単騎に当たることがあり、放銃の確率は6%です。",
      "テンパイまであと2枚必要なのに、ツモは残り5回ほどなので、アガるのは難しいです。",
    ],
  },
  s305: {
    ko: [
      "9만을 버리는 걸 추천해요. 탕야오를 노릴 수 있어요.",
      "3만을 버리면 유효패가 6장 더 많아요.",
      "그런데 3만을 버리면 탕야오에 못 쓰는 9만이 남아서 기대 점수가 3,200점이고, 9만을 버리면 4,000점이에요.",
      "화료 확률은 3만을 버리는 쪽이 더 높지만, 1위 확률은 거의 같아요.",
      "밸런스·고타점 | 탕야오 29%(4,700점) | 전체 화료 확률 48%, 기대 점수 4,000점",
      "확률 | 리치만 27%(2,500점), 핑후 18%(3,500점) | 전체 화료 확률 55%, 기대 점수 3,200점",
    ],
    ja: [
      "9萬切りを推奨します。タンヤオを狙えます。",
      "3萬を切ると、受け入れが6枚多くなります。",
      "でも、3萬を切るとタンヤオに使えない9萬が残り、期待点は3200点ですが、9萬を切ると4000点です。",
      "アガリ確率は3萬切りのほうが高いですが、トップの確率はほぼ同じです。",
      "バランス・高打点 | タンヤオ 29%（4700点） | 全体のアガリ確率 48%、期待点 4000点",
      "確率 | リーチのみ 27%（2500点）、ピンフ 18%（3500点） | 全体のアガリ確率 55%、期待点 3200点",
    ],
  },
  s310: {
    ko: [
      "5통을 버리는 걸 추천해요. 일기통관을 노릴 수 있어요.",
      "3삭을 버리면 유효패가 3장 더 많아요.",
      "그런데 3삭을 버리면 기대 점수가 8,200점이고, 5통을 버리면 9,400점이에요.",
      "밸런스·고타점 | 일기통관 | 전체 화료 확률 23%, 기대 점수 9,400점",
      "확률 | 핑후 14%(6,400점), 리치 + 도라 12%(4,800점) | 전체 화료 확률 27%, 기대 점수 5,800점",
    ],
    ja: [
      "5筒切りを推奨します。イッツーを狙えます。",
      "3索を切ると、受け入れが3枚多くなります。",
      "でも、3索を切ると、期待点は8200点ですが、5筒を切ると9400点です。",
      "バランス・高打点 | イッツー | 全体のアガリ確率 23%、期待点 9400点",
      "確率 | ピンフ 14%（6400点）、リーチ＋ドラ 12%（4800点） | 全体のアガリ確率 27%、期待点 5800点",
    ],
  },
};

test.each(Object.entries(SCENE_TEXTS))("%s: 結論、普通の切り方との違い、候補を計算から書く", (name, expected) => {
  const advice = advise(sceneViews[name as keyof typeof scenes])!;
  for (const lang of LANGS) {
    const guide = explainGuide(advice, lang);
    const options = guide.options.map(({ label, aims, overall }) => [label, aims, overall].map((inlines) => plainText(inlines, lang)).join(" | "));
    expect([...textOf(guide, [guide.lines[0]!, ...guide.reason]), ...options]).toEqual(expected[lang]);
  }
});

test("ほかの牌の評価は、離れる理由を手牌の形で言う", () => {
  const guide = explainGuide(advise(sceneViews.s55)!, "ko");
  expect(textOf(guide, guide.notes[guide.byTile["7p"]!]!)).toEqual([
    "7통을 버리면 손해예요.", "텐파이까지 1장이 더 필요해요.", "모인 7통 3장을 깨요.", "5만을 버릴 때보다 화료 확률과 기대 점수가 줄어요.",
  ]);
  expect(textOf(guide, guide.notes[guide.byTile["4m"]!]!)).toEqual([
    "4만을 버리는 건 화료 확률을 먼저 볼 때 추천해요.", "또이또이를 노릴 수 없어요.", "5만을 버릴 때보다 화료 확률이 늘지만, 기대 점수가 줄어요.",
  ]);
});

test("相手のリーチが理由なら、強調する牌はその相手の河にある", () => {
  for (const name of ["s3", "s101"] as const) {
    const view = sceneViews[name];
    const { brief } = advise(view)!;
    const { cause, evidence } = brief.rival!;
    if (cause?.code !== "THREAT") throw new Error("放銃を理由にする場面ではない");
    expect(view.players[cause.player].riichi.status).not.toBe("none");
    expect(evidence.length).toBeGreaterThan(0);
  }
});

test("放銃の理由は、残っている形と、両面が消えた理由が盤面と合う", () => {
  let cleared = 0;
  for (const { view, advice: { brief } } of cases) {
    const sight = sightOf(view);
    const threats = [brief.rival, ...Object.values(brief.reviews)].flatMap((each) => (each?.cause?.code === "THREAT" ? [each.cause] : []));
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

test("両面で当たらない牌は、両面が消えた理由と、相手が何を持てば当たるかを言う", () => {
  const { advice } = cases.find(({ advice: { brief } }) => brief.rival?.cause?.code === "THREAT" && brief.rival.by !== "call" && brief.rival.by !== "pass")!;
  const rival = advice.brief.rival!;
  const cause: Cause = {
    code: "THREAT", player: ((advice.me + 2) % 4) as typeof advice.me, isRiichi: true, melds: 0, tile: "2s", holds: [],
    shapes: [{ shape: "kanchan", holds: [18, 20] }, { shape: "shanpon", holds: [19, 19] }, { shape: "tanki", holds: [19] }], cleared: { safe: [22], gone: [] },
  };
  const told = (threat: Cause, lang: "ko" | "ja") => {
    const guide = explainGuide({ ...advice, dealer: advice.me, brief: { ...advice.brief, rival: { ...rival, cause: threat, gap: { metric: "dealIn", own: 0, other: 0.05 } } } }, lang);
    return textOf(guide, guide.reason).find((text) => text.includes("CPU 2"));
  };
  expect(told(cause, "ko")).toContain("CPU 2가 리치했고, 5삭이 안전해서 2삭은 양면에는 안 걸려도, 13삭 간짱이나 2삭을 들고 기다리는 샨퐁, 단기에 걸릴 수 있어서 쏘일 확률이 5%예요.");
  expect(told(cause, "ja")).toContain("CPU 2がリーチしていて、5索が安全なので、2索は両面には当たらなくても、13索のカンチャンや、2索を持って待つシャンポン・単騎に当たることがあり、放銃の確率は5%です。");
  const gone: Cause = { ...cause, shapes: cause.shapes.slice(1), cleared: { safe: [], gone: [20] } };
  expect(told(gone, "ko")).toContain("3삭이 다 보여서 2삭은 양면에는 안 걸려도, 같은 패를 들고 기다리는 샨퐁, 단기에");
  expect(told(gone, "ja")).toContain("3索がすべて見えているので、2索は両面には当たらなくても、同じ牌を持って待つシャンポン・単騎に");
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

test("下りの締めは、危険な牌を切ってもテンパイしない手だけに言い、難しいと言うのは間に合わない手だけ", () => {
  let count = 0;
  for (const { view, advice: { brief, candidates } } of cases) {
    const { closing, candidateId } = brief.rival ?? {};
    if (closing?.code !== "FAR") continue;
    count += 1;
    const [own, other] = [brief.candidateId, candidateId].map((id) => candidates.find((each) => each.id === id)!);
    expect(closing.shanten).toBe(Math.min(own!.shanten, other!.shanten));
    expect(closing.shanten).toBeGreaterThan(0);
    expect(closing.isOther).toBe(other!.shanten < own!.shanten);
    // 一回で進む見込みの合計より、テンパイできる見込みは高くならない
    const near = closing.isOther ? other! : own!;
    if (closing.draws === null) expect(((view.wallCount / 4 + 1) * near.ukeire.total) / sightOf(view).unseenTotal).toBeGreaterThan(1 / 3);
  }
  expect(count).toBeGreaterThan(0);
});

test("リーチできなくなることは、数がどれだけ変わるかと一緒に言う", () => {
  let count = 0;
  for (const { advice: { brief }, ko, ja } of cases) {
    for (const { candidateId, cause } of Object.values(brief.reviews)) {
      if (cause?.code !== "NO_RIICHI") continue;
      count += 1;
      expect(textOf(ko, ko.notes[candidateId]!).join(" ")).toMatch(/리치할 수 없게 돼서 (화료 확률|기대 점수)[이가] \S+( 미만)?에서 \S+( 미만)?으?로 줄어요\./);
      expect(textOf(ja, ja.notes[candidateId]!).join("")).toMatch(/リーチできなくなり、(アガリ確率|期待点)が[^。]+から[^。]+に下がります。/);
    }
  }
  expect(count).toBeGreaterThan(0);
});

test("後で下りられないことは、ほかの人がリーチしているときだけ言う", () => {
  for (const { view, advice: { brief } } of cases) {
    const isThreatened = view.players.some(({ riichi }, player) => player !== view.me && riichi.status !== "none");
    if ([brief.rival, ...Object.values(brief.reviews)].some((each) => each?.cause?.code === "LOCKED")) expect(isThreatened).toBe(true);
  }
});

test("一枚だけの字牌を切る理由は、見えている枚数と、自分の風と場の風に合う", () => {
  const seenCounts = new Set<number>();
  for (const { view, advice: { brief } } of cases) {
    const { loneHonor } = brief;
    if (!loneHonor) continue;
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

test("字牌を切る理由の文", () => {
  const { advice } = cases[0]!;
  const told = (honor: Partial<LoneHonor>, seat: number) => (["ko", "ja"] as const).map((lang) => {
    const loneHonor: LoneHonor = { tile: "6z", seen: 1, isWind: false, isSeat: false, isRound: false, evidence: [], ...honor };
    const dealer = ((advice.me - seat + 4) % 4) as typeof advice.dealer;
    const guide = explainGuide({ ...advice, dealer, roundWind: 0, brief: { ...advice.brief, rival: null, win: null, loneHonor } }, lang);
    return textOf(guide, guide.reason).join("");
  });
  expect(told({}, 0)).toEqual(["발은 이미 1장 나와서, 남은 2장을 모아 역을 만들기 어려워요.", "發はすでに1枚出ていて、残りの2枚を集めて役にするのは難しいです。"]);
  expect(told({ seen: 2 }, 0)).toEqual(["발은 이미 2장 나와서 이제 머리로만 쓸 수 있어요.", "發はすでに2枚出ていて、もう雀頭にしか使えません。"]);
  expect(told({ seen: 3 }, 0)).toEqual(["발은 이미 3장 나와서 머리로도 쓸 수 없어요.", "發はすでに3枚出ていて、雀頭にも使えません。"]);
  expect(told({ tile: "4z", seen: 0, isWind: true }, 1)).toEqual(["동장의 남가라서, 북을 3장 모아도 역이 안 돼요.", "東場の南家なので、北は3枚集めても役になりません。"]);
  expect(told({ tile: "2z", isWind: true, isSeat: true }, 1)).toEqual(["남가라서 남을 모으면 역이 되지만, 이미 1장 나와서 나머지 2장을 모으기 어려워요.", "南家なので南は集めれば役になりますが、すでに1枚出ていて、残りの2枚を集めるのは難しいです。"]);
  expect(told({ tile: "1z", seen: 2, isWind: true, isSeat: true, isRound: true }, 0)).toEqual(["동장의 동가라서 동을 모으면 역이 되지만, 이미 2장 나와서 이제 머리로만 쓸 수 있어요.", "東場の東家なので東は集めれば役になりますが、すでに2枚出ていて、もう雀頭にしか使えません。"]);
});

test("切る牌そのものを受け入れられないことだけを、理由にしない", () => {
  for (const { advice: { brief, candidates } } of cases) {
    for (const { candidateId, cause } of [brief.rival, ...Object.values(brief.reviews)].flatMap((each) => each ?? [])) {
      if (cause?.code !== "TILES") continue;
      const last = candidates.find(({ id }) => id === candidateId)!.steps.at(-1)!;
      expect(last.type === "discard" && cause.kinds.every((kind) => kind === kindOf(last.tile))).toBe(false);
    }
  }
});

test("字牌を別の役に使う手や、もっと使い道のない字牌が残る手では、字牌を切る理由を言わない", () => {
  const { brief: pairs } = advise(positionView({ rivers: ["7z9m1s2p", "7z1m9s8p", "9p1m2s8s", "9m1p8m"], hand: "2244m55p3366s9p16z7z", me: "北", dora: "4m" }))!;
  expect([pairs.candidateId, pairs.aim, pairs.loneHonor]).toEqual(["discard:7z:tsumogiri", ["chiitoitsu"], null]);
  for (const { view, advice: { brief, candidates } } of cases) {
    if (!brief.loneHonor) continue;
    const { aims } = candidates.find(({ id }) => id === brief.candidateId)!.forecast;
    if (brief.loneHonor.seen < 3) expect(aims.filter(({ id, share }) => ["kokushi", "chiitoitsu", "toitoi", "honitsu"].includes(id) && share >= 0.5)).toEqual([]);
    const held = heldTiles(view);
    const { unseen } = sightOf(view);
    const isYaku = (tile: string) => { const kind = kindOf(tile); return kind >= 31 || kind === 27 + view.roundWind || kind === 27 + ((view.me - view.dealer + 4) % 4); };
    const others = held.filter((tile) => tile.endsWith("z") && tile !== brief.loneHonor!.tile && held.filter((each) => each === tile).length === 1);
    // 役になる見込みを理由に切るなら、役にならない風は残っていない
    if (isYaku(brief.loneHonor.tile) && brief.loneHonor.seen === 1) expect(others.filter((tile) => !isYaku(tile) || unseen[kindOf(tile)]! < 2)).toEqual([]);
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
      // 一つの役にまとまるアガリなら、その平均が全体の期待点になる
      if (aims.length === 1) expect(aims[0]!.points).toBeCloseTo(points, 6);
    }
  }
});

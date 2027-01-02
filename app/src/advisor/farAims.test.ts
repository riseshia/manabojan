import { expect, test, vi } from "vitest";
import { advise } from ".";
import { aimsOf, isFar } from "./brief";
import { COMMON_YAKU } from "./constants";
import { positionView } from "./testing/position";
import { roundViews } from "./testing/rounds";
import type { Advice, Candidate } from "./types";

vi.setConfig({ testTimeout: 120_000 });

const RIVERS: [string, string, string, string] = ["9m1z", "4z9p", "3z1s", "2z9s"];
const bestOf = (advice: Advice) => advice.candidates.find(({ id }) => id === advice.brief.candidateId)!;
const studyOf = (hand: string, rivers = RIVERS) => advise(positionView({ rivers, hand, me: "西", dora: "3p" }))!;
const namesOf = (candidate: Candidate) => aimsOf(candidate).flatMap(({ ids }) => ids);
const shareOf = ({ forecast }: Candidate, id: string) => forecast.aims.find((aim) => aim.id === id)?.share ?? 0;

test.each([
  ["数牌の中ほどばかり", "2468m3567p2468s24z", "tanyao"],
  ["一色に寄った手", "123568899m466z2p3s", "honitsu"],
  ["發の対子", "24789m13p569s3366z", "yakuhaiHatsu"],
  ["順子の種が多い", "3467m23789p4589s2z", "pinfu"],
  ["色をまたいで同じ並び", "23488m1249p2356s5z", "sanshokuDoujun"],
])("遠い手でも、%sなら%sから%sを狙える役に出す", (_, hand, id) => {
  const best = bestOf(studyOf(hand));
  expect(best.shanten).toBeGreaterThanOrEqual(2);
  expect(namesOf(best)).toContain(id);
});

test("ばらばらの手には、狙える役を出さない", () => {
  const { brief, ...advice } = studyOf("1479m258p369s1357z");
  expect(namesOf(bestOf({ brief, ...advice })).filter((id) => id !== "commonOnly")).toEqual([]);
  expect(brief.effects[brief.candidateId]!.hopes).toEqual([]);
});

test("必要な牌が河に見えているほど、その役の割合が下がる", () => {
  const hand = "24789m13p569s3366z";
  const [none, one, both] = [RIVERS, ["9m1z", "4z6z", "3z1s", "2z9s"], ["9m1z", "4z6z", "3z6z", "2z9s"]]
    .map((rivers) => shareOf(bestOf(studyOf(hand, rivers as typeof RIVERS)), "yakuhaiHatsu"));
  expect(one).toBeLessThan(none!);
  expect(both).toBe(0);
});

test("遠い手の役は、全体のアガリ確率と期待点数に収まる", () => {
  let far = 0;
  for (const view of roundViews(1).filter((_, i) => i % 3 === 0)) {
    const candidates = advise(view)?.candidates ?? [];
    // 近い候補が一つでもあれば、どの候補も完成形を列挙して計算する。
    if (candidates.some(({ shanten }) => shanten < 2)) continue;
    for (const candidate of candidates) {
      const { aims, win, points } = candidate.forecast;
      // 役を数えるほうがアガれないと見た手は、先読みでアガれても役を言わない
      if (win === 0 || aims.length === 0) continue;
      far++;
      expect(aims.reduce((sum, { share }) => sum + share, 0)).toBeGreaterThanOrEqual(1 - 1e-9);
      for (const aim of aims) {
        expect(aim.share).toBeLessThanOrEqual(1);
        expect(aim.share * aim.points).toBeLessThanOrEqual(points! + 1e-6);
        expect(COMMON_YAKU).not.toContain(aim.id);
      }
      expect(aimsOf(candidate).length).toBeLessThanOrEqual(3);
    }
  }
  expect(far).toBeGreaterThan(50);
});

// どちらの局面でも、ほかの牌を切ればピンフの確率が少しだけ上がる
test.each([[13, 2], [20, 5]])("推奨の牌でも同じ役を狙えるなら、別の牌を高打点の候補に並べない (%i局の%i番目)", (seed, index) => {
  const { brief } = advise(roundViews(seed)[index]!)!;
  expect(brief.picks.filter(({ labels, candidateId }) => labels.includes("highPoints") && candidateId !== brief.candidateId)).toEqual([]);
});

test("遠い手の「リーチのみ」は、ほかに狙える役があれば最後に並ぶ", () => {
  let mixed = 0;
  for (let seed = 1; seed <= 12; seed++) {
    const view = roundViews(seed).find(({ drawn, hand }) => drawn && hand.melds.length === 0)!;
    for (const candidate of advise(view)!.candidates.filter(isFar)) {
      const ids = aimsOf(candidate).map((aim) => aim.ids[0]);
      const at = ids.indexOf("commonOnly");
      if (at < 0) continue;
      expect(at).toBe(ids.length - 1);
      if (ids.length > 1) mixed++;
    }
  }
  expect(mixed).toBeGreaterThan(0);
});

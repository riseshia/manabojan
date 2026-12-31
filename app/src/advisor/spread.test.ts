import { expect, test } from "vitest";
import { core } from "@core";
import type { TileFace } from "@contract";
import { completionsOf, tilesIn } from "./completions";
import { advise } from "./index";
import { rangeOf } from "./spread";
import { parse, positionView } from "./testing/position";
import type { Advice } from "./types";
import { countKinds, faceOf } from "./tiles";

const RIVERS: [string, string, string, string] = ["9m1z", "4z9p", "3z1s", "2z9s"];
const bestSpread = ({ candidates, brief }: Advice) => candidates.find(({ id }) => id === brief.candidateId)!.forecast.spread!;
const studyOf = (hand: string, dora = "3p", rivers = RIVERS) => advise(positionView({ rivers, hand, me: "西", dora }))!;

test("範囲は、8割が入るいちばん狭い幅になる", () => {
  expect(rangeOf({ isRough: false, scores: [[1000, 0.1], [2000, 0.5], [3900, 0.3], [8000, 0.1]] })).toEqual([2000, 3900]);
  expect(rangeOf({ isRough: false, scores: [[2600, 1]] })).toEqual([2600, 2600]);
});

test("完成形は、手牌に足りない牌だけを足した、アガリの形になる", () => {
  for (const text of ["2468m3567p2468s2z", "24789m13p569s336z", "2244m55p3366s9p1z7z"]) {
    const hand = parse(text);
    const counts = countKinds(hand);
    const { standard } = core.shanten({ concealed: hand, melds: [] });
    const unseen = counts.map((count) => 4 - count);
    const completions = completionsOf(counts, unseen, 0, standard + 1);
    expect(completions.length).toBeGreaterThan(0);
    for (const { sets, head, missing } of completions) {
      const kinds = [...sets.flatMap(tilesIn), head, head];
      const whole = countKinds(kinds.map((kind) => faceOf(kind) as TileFace));
      expect(sets).toHaveLength(4);
      expect(core.shanten({ concealed: kinds.map((kind) => faceOf(kind) as TileFace), melds: [] }).standard).toBe(-1);
      expect(whole.reduce((sum, count, kind) => sum + Math.max(0, count - counts[kind]!), 0)).toBe(missing);
      expect(whole.every((count) => count <= 4)).toBe(true);
    }
  }
});

test("遠い手の分布は目安とし、近い手の分布は完成形から数えたものになる", () => {
  expect(bestSpread(studyOf("2468m3567p2468s24z")).isRough).toBe(true);
  expect(bestSpread(studyOf("234567m45p22678s1z")).isRough).toBe(false);
});

test("完成形まであまりに遠い手には、分布を出さない", () => {
  expect(bestSpread(studyOf("1479m258p369s1357z"))).toBeNull();
});

test("遠い手の分布は、手にあるドラで動く", () => {
  const meanOf = (advice: Advice) => bestSpread(advice).scores.reduce((sum, [points, share]) => sum + points * share, 0);
  const hand = "2467m3567p2468s24z";
  // ドラ表示牌だけを替える。5筒と6索のドラは手にあり、9萬のドラはない
  expect(meanOf(studyOf(hand, "4p"))).toBeGreaterThan(meanOf(studyOf(hand, "8m")));
});

import { expect, test } from "vitest";
import type { PlayerView } from "@contract";
import { explainGuide, plainText } from "../explain";
import { isDeadTile, isNearKokushi } from "./deadTile";
import { advise } from "./index";
import { sightOf } from "./sight";
import deadEastScene from "./testing/deadEast.json";
import { positionView } from "./testing/position";
import { kindOf } from "./tiles";

const deadEast = deadEastScene as unknown as PlayerView;

test.each([true, false])("四枚とも見えた東は、ほかの浮き牌より先に切り、和了率も低く見せない(一局戦%s)", (isSingle) => {
  const advice = advise(deadEast, undefined, { isSingle })!;
  const winOf = (id: string) => advice.candidates.find((each) => each.id === id)!.forecast.win;
  expect(advice.ranking[0]!.candidateId).toBe("discard:1z");
  expect(winOf("discard:1z")).toBeGreaterThanOrEqual(winOf("discard:9m"));
  expect(JSON.stringify(explainGuide(advice, "ko"))).toContain("이 다 보여서 더는 쓸 수 없어요.");
  expect(JSON.stringify(explainGuide(advice, "ja"))).toContain("とも見えていて、もう使えません。");
});

test("使えない牌は、同じ牌も、順子にする隣の牌も残っていないもの", () => {
  const at = (rivers: [string, string, string, string], hand: string) => sightOf(positionView({ rivers, hand, me: "北", dora: "9s", drawn: "3s" }));
  const isDead = (tile: "1z" | "4z" | "9p", sight: ReturnType<typeof at>) => isDeadTile(kindOf(tile), sight);
  const honor = at(["1z1z", "1z", "", ""], "2468m4p447s14567z3s");
  expect(isDead("1z", honor)).toBe(true);
  expect(isDead("4z", honor)).toBe(false);
  // 9筒は残っていないが、7筒と8筒を引けば順子になる。8筒が四枚とも見えれば、それもできない
  expect(isDead("9p", at(["9p9p", "9p", "", ""], "2468m9p447s14567z3s"))).toBe(false);
  expect(isDead("9p", at(["9p9p", "9p8p8p", "8p8p", ""], "2468m9p447s14567z3s"))).toBe(true);
});

test("国士無双に近い手では、一枚だけの字牌を使えない牌と見ない", () => {
  const near = positionView({ rivers: ["1z1z", "1z", "", ""], hand: "19m19p19s1234z556m3s", me: "北", dora: "9s", drawn: "3s" });
  expect(isNearKokushi(near.hand)).toBe(true);
  expect(advise(near)!.ranking[0]!.candidateId).not.toBe("discard:1z");
});

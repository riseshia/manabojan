import { core } from "@core";
import type { PlayerView } from "@contract";
import { expect, test, vi } from "vitest";
import { advise } from "../advisor";
import { roundViews } from "../advisor/testing/rounds";
import { settleWin } from "../advisor/scoring";
import type { Candidate, ReasonCode } from "../advisor/types";
import { measureConsistency } from "../advisor/validation/consistency";
import { explain, plainText } from "./index";

vi.setConfig({ testTimeout: 120_000 });

const viewAt = (seed: number, index: number) => roundViews(seed)[index]!;
function read(view: PlayerView) {
  const advice = advise(view)!;
  const explanation = explain(advice);
  const candidateOf = (title: string) => {
    const line = explanation.ranking.find((each) => plainText(each.title) === title)!;
    return { rank: line.rank, candidate: advice.candidates.find(({ id }) => id === line.candidateId)!, card: explanation.cards[line.candidateId]! };
  };
  return { advice, explanation, candidateOf };
}
const has = ({ reasons }: Candidate, code: ReasonCode) => reasons.some((reason) => reason.code === code);
const lines = (sentences: { inlines: Parameters<typeof plainText>[0] }[]) => sentences.map(({ inlines }) => plainText(inlines));

test("리치 중에 론을 넘기면 쯔모로만 화료한다", () => {
  const { candidateOf } = read(viewAt(247, 78));
  expect(candidateOf("ロン").rank).toBe(1);
  const { rank, candidate, card } = candidateOf("スルー");
  expect(rank).toBeGreaterThan(1);
  expect(candidate.isFuriten).toBe(true);
  expect(candidate.forecast.win).toBeLessThan(0.3);
  // 남은 화료가 전부 쯔모다.
  expect(candidate.forecast.yaku.find(({ id }) => id === "menzenTsumo")!.chance).toBeCloseTo(1);
  expect(candidate.outcomes.some(({ event }) => event === "ron")).toBe(false);
  expect(has(candidate, "WAIT_VALUES")).toBe(false);
  expect(lines(card.demerits)).toContain("見逃すと、この局はもうロンできない");
});

test("리치가 아닐 때 론을 넘기면 다음 쯔모까지만 론할 수 없다", () => {
  const view = viewAt(355, 36);
  const { candidateOf } = read(view);
  const { candidate, card } = candidateOf("スルー");
  expect(candidate.isFuriten).toBe(false);
  expect(candidate.outcomes.some(({ event }) => event === "ron")).toBe(true);
  expect(lines(card.demerits)).toContain("次にツモるまでロンできない");
});

test("적5로 기다리면 그 타점까지 순위에 들어가고, 울면서 버린 패의 후리텐을 알린다", () => {
  const { candidateOf } = read(viewAt(355, 36));
  const pass = candidateOf("スルー");
  expect(pass.rank).toBe(1);
  const call = candidateOf("67筒でチー → 1索切り");
  expect(call.rank).toBeGreaterThan(1);
  expect(call.candidate.isFuriten).toBe(true);
  expect(call.candidate.outcomes.some(({ event }) => event === "ron")).toBe(false);
  expect(lines(call.card.demerits)).toContain("フリテンで、ロンできない");
});

test("역이 붙을 길이 남은 치를 화료할 수 없다고 단정하지 않는다", () => {
  const { candidateOf } = read(viewAt(114, 18));
  const { candidate, card } = candidateOf("45索でチー → 6萬切り");
  expect(candidate.forecast.win).toBeGreaterThan(0.05);
  expect(lines(card.demerits).join()).not.toContain("アガれない");
  expect(lines(card.demerits)[0]).toBe("役の見込みが立っていない");
});

test("쯔모일 때만 역이 붙는 치는 론만 할 수 없다고 말한다", () => {
  const view = viewAt(6172, 57);
  const { advice, explanation } = read(view);
  const call = advice.candidates.find(({ steps }) => steps[0].type === "chi" && steps[1]?.type === "discard" && steps[1].tile === "4m")!;
  expect(call.forecast.win).toBeGreaterThan(0.05);
  expect(lines(explanation.cards[call.id]!.demerits)).toContain("役が付くのはツモだけで、ロンできない");
  expect(has(call, "CALL_NO_YAKU")).toBe(false);
});

test("쯔모로 역전할 수 있으면 목표를 닿기 어렵다고 하지 않는다", () => {
  const view = viewAt(327, 35);
  const { advice, explanation } = read(view);
  expect(advice.goal).toMatchObject({ kind: "final", target: 1, reach: "realistic" });
  expect(plainText(explanation.goal.inlines)).not.toContain("届きにくい");
  const [wait] = core.waits(view.hand);
  expect(wait).toBe(10);
  expect(settleWin(view, view.me, null, { fromDealer: 1300, fromNonDealer: 700 })).toMatchObject({ endsGame: true });
});

test("역만은 판수를 말하지 않고, 도라나 몸통을 잃는다고 하지 않는다", () => {
  const { candidateOf } = read(viewAt(151, 59));
  for (const title of ["赤5萬切り", "3萬切り"]) {
    const { candidate, card } = candidateOf(title);
    expect(candidate.forecast.han).toBeNull();
    expect(card.forecast.map(({ id }) => id)).not.toContain("han");
    expect(plainText(card.forecast.find(({ id }) => id === "yaku")!.value)).toBe("役満 100%");
    expect(has(candidate, "DORA_LOST") || has(candidate, "SHAPE_BROKEN")).toBe(false);
  }
});

test("패산이 모자라면 리치와 텐파이료를 말하지 않는다", () => {
  const { candidateOf } = read(viewAt(307, 90));
  const pass = candidateOf("スルー");
  expect(lines(pass.card.merits).join()).not.toContain("リーチ");
  expect(has(candidateOf("12索でチー → 1筒切り").candidate, "DRAW_TENPAI")).toBe(false);
  expect(has(candidateOf("12索でチー → 6萬切り").candidate, "DRAW_TENPAI")).toBe(true);
});

test("이미 퐁한 역은 새로 확정된다고 하지 않는다", () => {
  const { candidateOf } = read(viewAt(105, 10));
  const { candidate, card } = candidateOf("ポン → 1筒切り");
  expect(has(candidate, "YAKU_CONFIRMED")).toBe(false);
  expect(lines(card.merits)).toContain("すでに中があり、役は残る");
});

test("이번 타패의 방총률은 리치한 사람이 있을 때 버리는 후보에만 나온다", () => {
  const threatened = read(viewAt(119, 72));
  for (const { id } of threatened.advice.candidates) {
    expect(threatened.explanation.cards[id]!.forecast.map((each) => each.id)).toContain("dealInNow");
  }
  const quiet = read(viewAt(105, 10));
  expect(quiet.explanation.forecast.map(({ id }) => id)).not.toContain("dealInNow");
});

test("무작위 국면에서 서로 어긋나는 말이 없다", () => {
  const flaws = [3037, 3168, 3251, 3253].flatMap(measureConsistency).filter(({ found }) => Object.keys(found).length > 0);
  expect(flaws).toEqual([]);
});

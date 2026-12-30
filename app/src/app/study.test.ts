import { expect, test } from "vitest";
import { EXAMPLES } from "../advisor/testing/examples";
import type { Sentence } from "../explain/index";
import { ja } from "../i18n/text/ja";
import { absentTiles, evidenceKeys, stepMarks } from "./marks";
import { badgeRank, bestOf, columnsOf, comparedLines, contrastOf, differs, isDefense, valueOf } from "./ranking";
import { sceneOf } from "./scene";
import { studiesOf } from "./study";

const examples = Object.entries(EXAMPLES).map(([name, view]) => ({ name, view, study: studiesOf(view)!.ja }));
const keys = Array.from({ length: 136 }, (_, i) => "tile-" + i);

test("actions are numbered from 1 without gaps in a call decision", () => {
  const { study } = examples.find(({ name }) => name === "eight")!;
  expect(comparedLines(study).map(({ rank }) => rank)).toEqual([1, 2]);
});

test("every visible piece of evidence points to a tile on the table", () => {
  for (const { study, view } of examples) {
    const scene = sceneOf(view, undefined, {}, { keys });
    for (const { evidence } of study.advice.candidates.flatMap(({ reasons }) => reasons)) {
      const found = evidenceKeys(evidence, view, scene, null).length + absentTiles(evidence).length;
      expect(found).toBe(new Set(evidence.map((ref) => JSON.stringify(ref))).size + repeatedInHand(evidence));
    }
  }
});

/** 手牌の根拠は同じ牌でも1枚ずつ数える */
function repeatedInHand(evidence: Sentence["evidence"]) {
  const inHand = evidence.flatMap((ref) => (ref.at === "hand" ? [ref.tile] : []));
  return inHand.length - new Set(inHand).size;
}

test("a call marks the tiles it uses and the discard as different tiles", () => {
  const { study, view } = examples.find(({ name }) => name === "eight")!;
  const scene = sceneOf(view, undefined, {}, { keys });
  const [top] = comparedLines(study);
  const candidate = study.advice.candidates.find(({ id }) => id === top!.candidateId)!;
  const marks = stepMarks(candidate, scene, ja.marks);
  expect(marks.map(({ kind }) => kind)).toEqual(["use", "use", "discard"]);
  expect(new Set(marks.map(({ key }) => key)).size).toBe(3);
});

test("the risk of the discard replaces the win rate only when defending against a riichi", () => {
  expect(examples.filter(({ study }) => isDefense(study)).map(({ name }) => name)).toEqual(["three", "four"]);
});

test("every action in a call decision has a rank, and the best action is the first one shown", () => {
  const { study, view } = examples.find(({ name }) => name === "eight")!;
  const ranks = view.legalActions.map((action) => badgeRank(study, [action]));
  expect(ranks).not.toContain(null);
  const best = bestOf(study, view.legalActions)!;
  expect(badgeRank(study, [best.steps[0]])).toBe(1);
});

test.each(examples)("$name: every ranked candidate is contrasted with another one", ({ study }) => {
  if (comparedLines(study).length < 2) return;
  for (const { candidateId } of study.explanation.ranking) {
    const contrast = contrastOf(study, candidateId);
    expect(contrast).not.toBeNull();
    expect(contrast!.rivalId).not.toBe(candidateId);
  }
});

test.each(examples)("$name: at most three columns are compared, and the top rate only when it decides", ({ study }) => {
  if (comparedLines(study).length < 2) return;
  for (const { candidateId } of study.explanation.ranking) {
    const pair = [candidateId, contrastOf(study, candidateId)!.rivalId].map((id) => study.advice.candidates.find((each) => each.id === id)!);
    const columns = columnsOf(study, pair);
    expect(columns.length).toBeGreaterThan(0);
    expect(columns.length).toBeLessThanOrEqual(3);
    if (columns.includes("top")) expect(differs(study, pair, "top")).toBe(true);
  }
});

test("リーチがなくても、鳴いた人に危ない牌なら放銃率を比べる", () => {
  const { study } = examples.find(({ name }) => name === "one")!;
  const pair = study.advice.candidates.slice(0, 2);
  expect(columnsOf(study, pair)).not.toContain("dealInNow");
  const line = { id: "dealInNow" as const, label: [], value: [{ t: "text" as const, s: "約10%" }] };
  const cards = Object.fromEntries(Object.entries(study.explanation.cards).map(([id, card]) => [id, { ...card, forecast: [...card.forecast, line] }]));
  expect(columnsOf({ ...study, explanation: { ...study.explanation, cards } }, pair)).toContain("dealInNow");
});

test("リーチが二人なら、より危ない相手への安全度を見せる", () => {
  const { study } = examples.find(({ name }) => name === "three")!;
  const candidate = study.advice.candidates[0]!;
  const danger = [
    { player: 1 as const, label: "genbutsu" as const, combinations: 0, shapes: [], evidence: [] },
    { player: 2 as const, label: "musuji" as const, combinations: 5, shapes: [], evidence: [] },
  ];
  expect(valueOf(study, { ...candidate, danger }, "safety")).toEqual([{ t: "term", id: "musuji" }]);
});

import { expect, test } from "vitest";
import { EXAMPLES } from "../advisor/testing/examples";
import { NORMAL_STYLE } from "../advisor/index";
import { plainText, type Sentence } from "../explain/index";
import { splitRanking } from "./Answer";
import { absentTiles, evidenceKeys, stepMarks } from "./marks";
import { sceneOf } from "./scene";
import { candidatesFor, studyOf } from "./study";

const examples = Object.entries(EXAMPLES).map(([name, view]) => ({ name, view, study: studyOf(view, NORMAL_STYLE)! }));
const keys = Array.from({ length: 136 }, (_, i) => "tile-" + i);
const texts = (sentences: Sentence[]) => sentences.map(({ inlines }) => plainText(inlines));

test.each(examples)("$name: hints never compare a tile with the recommended one", ({ study }) => {
  for (const { merits, demerits, safety } of Object.values(study.hints)) {
    expect(texts([...merits, ...demerits, ...safety]).join("\n")).not.toMatch(/切り|より|推奨|に減る|まま回せる/);
  }
});

test.each(examples)("$name: the tile count is shown for every candidate that keeps the shanten", ({ study, view }) => {
  if (view.respondingTo) return;
  const best = Math.min(...study.advice.candidates.map(({ shanten }) => shanten));
  for (const { id, shanten, ukeire } of study.advice.candidates) {
    if (best <= 0 || shanten !== best) continue;
    expect(texts(study.hints[id]!.merits).join()).toContain(`${ukeire.total}枚`);
  }
});

test("a call that leaves no yaku is reported apart from the other demerits", () => {
  const { study, view } = examples.find(({ name }) => name === "nine")!;
  const noYaku = study.advice.candidates.filter(({ reasons }) => reasons.some(({ code }) => code === "CALL_NO_YAKU"));
  expect(noYaku.length).toBeGreaterThan(0);
  for (const { id } of noYaku) expect(study.hints[id]!.noYaku).not.toBeNull();
  const pass = candidatesFor(study, view.legalActions.filter(({ type }) => type === "pass"));
  expect(pass.map(({ id }) => study.hints[id]!.noYaku)).toEqual([null]);
});

test("actions are numbered from 1 without gaps in a call decision", () => {
  const { study } = examples.find(({ name }) => name === "eight")!;
  const { main } = splitRanking(study);
  expect(main.map(({ rank }) => rank)).toEqual([1, 2]);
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
  const [top] = splitRanking(study).main;
  const candidate = study.advice.candidates.find(({ id }) => id === top!.candidateId)!;
  const marks = stepMarks(candidate, scene);
  expect(marks.map(({ kind }) => kind)).toEqual(["use", "use", "discard"]);
  expect(new Set(marks.map(({ key }) => key)).size).toBe(3);
});

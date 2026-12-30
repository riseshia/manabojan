import { expect, test } from "vitest";
import { EXAMPLES } from "../advisor/testing/examples";
import { roundViews } from "../advisor/testing/rounds";
import type { Sentence } from "../explain/index";
import { ja } from "../i18n/text/ja";
import { absentTiles, evidenceKeys, stepMarks } from "./marks";
import { badgeRank, bestOf, columnsOf, comparedLines, differs, isDefense, rankOf, rivalOf, topIds, valueOf } from "./ranking";
import { sceneOf } from "./scene";
import { candidatesFor, studiesOf } from "./study";
import { cardCandidates, cardEvidence } from "./StudyCard";
import { stateOf } from "./useStudy";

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

test("鳴くかどうかの判断では、順位の札がない行動にも評価がある", () => {
  const { study, view } = examples.find(({ name }) => name === "eight")!;
  for (const action of view.legalActions) {
    const [shown] = cardCandidates(study, candidatesFor(study, [action]));
    expect(study.guide.notes[shown!.id]!.lines.length).toBeGreaterThan(0);
  }
  const best = bestOf(study, view.legalActions)!;
  expect(badgeRank(study, [best.steps[0]])).toBe(1);
});

test.each(examples)("$name: 表には、文が比べている相手を並べる", ({ study }) => {
  const { advice, guide } = study;
  for (const { id } of advice.candidates) {
    const rival = rivalOf(study, id);
    expect(rival?.id).not.toBe(id);
    const { againstId } = advice.opinions[id]!;
    if (againstId) expect(rival!.id).toBe(againstId);
    expect(guide.notes[id]!.lines.length).toBeGreaterThan(0);
  }
});

test.each(examples)("$name: 表の項目は3つまでで、どれも値が違う", ({ study }) => {
  for (const candidate of study.advice.candidates) {
    const rival = rivalOf(study, candidate.id);
    if (!rival) continue;
    const columns = columnsOf(study, [candidate, rival]);
    expect(columns.length).toBeLessThanOrEqual(3);
    for (const column of columns) expect(differs(study, [candidate, rival], column)).toBe(true);
  }
});

const rounds = [3, 4].flatMap((seed) => roundViews(seed)).map((view) => ({ view, studies: studiesOf(view)! }));

test("推奨した候補はすべて1位で、2位は多くても3枚にだけ付ける", () => {
  const kinds = new Set<string>();
  for (const { view, studies: { ko: study } } of rounds) {
    kinds.add(study.guide.kind);
    for (const id of topIds(study)) expect(rankOf(study, id)).toBe(1);
    const faces = new Set(view.legalActions.filter((action) => badgeRank(study, [action]) === 2).map((action) => (action.type === "discard" ? `${action.tile}${action.riichi}` : JSON.stringify(action))));
    expect(faces.size).toBeLessThanOrEqual(3);
  }
  expect(kinds).toContain("clear");
  expect(kinds).toContain("same");
});

test("推奨、評価、根拠の牌は、同じ番の手牌と卓のものになる", () => {
  for (const { view, studies } of rounds) {
    const scene = sceneOf(view, undefined, {}, { keys });
    const discards = view.legalActions.flatMap((action) => (action.type === "discard" ? [action.tile] : []));
    for (const study of [studies.ja, studies.ko]) {
      const { advice, guide } = study;
      expect(advice.decisionId).toBe(view.decisionId);
      const ids = new Set(advice.candidates.map(({ id }) => id));
      expect(Object.keys(guide.notes).sort()).toEqual([...ids].sort());
      expect(Object.keys(guide.byTile).every((face) => discards.includes(face))).toBe(true);
      const shown = [{ kind: "main" as const }, ...advice.candidates.map((candidate) => ({ kind: "note" as const, candidate }))];
      for (const evidence of shown.map((each) => cardEvidence(study, each))) {
        if (evidence.length > 0) expect(evidenceKeys(evidence, view, scene, null).length + absentTiles(evidence).length).toBeGreaterThan(0);
      }
    }
  }
});

test("番が移ったら、前の番の答えは出さず、計算中にする", () => {
  const [before, after] = rounds;
  const answer = { view: before!.view, studies: before!.studies };
  expect(stateOf(answer, before!.view, "ko")).toEqual({ kind: "ready", study: before!.studies.ko });
  expect(stateOf(answer, after!.view, "ko")).toEqual({ kind: "computing" });
  // 局が変わると番の数え直しで同じ番号になるので、番号ではなくviewそのもので見分ける
  expect(stateOf(answer, { ...before!.view }, "ko")).toEqual({ kind: "computing" });
  expect(stateOf(answer, null, "ko")).toEqual({ kind: "computing" });
});

test("リーチがなくても、鳴いた人に危ない牌なら放銃率を比べる", () => {
  const { study } = examples.find(({ name }) => name === "one")!;
  const pair = study.advice.candidates.slice(0, 2);
  expect(columnsOf(study, pair)).not.toContain("dealInNow");
  const line = { id: "dealInNow" as const, label: [], value: [{ t: "text" as const, s: "約10%" }] };
  const cards = Object.fromEntries(Object.entries(study.explanation.cards).map(([id, card]) => [id, id === pair[0]!.id ? { ...card, forecast: [...card.forecast, line] } : card]));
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

import { expect, test } from "vitest";
import type { PlayerView } from "@contract";
import { advise } from "../advisor/index";
import { EXAMPLES } from "../advisor/testing/examples";
import { roundViews } from "../advisor/testing/rounds";
import scenes from "../advisor/testing/studyScenes.json";
import { opponentsOf } from "../cpu/characters";
import { plainText, type Sentence } from "../explain/index";
import { ja } from "../i18n/text/ja";
import { absentTiles, evidenceKeys, stepMarks } from "./marks";
import { badgeRank, bestOf, comparedLines, comparedWith, rankOf } from "./ranking";
import { sceneOf } from "./scene";
import { candidatesFor, studiesOf } from "./study";
import { cardCandidates, cardEvidence } from "./StudyCard";
import { createQueue, stateOf } from "./useStudy";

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

test("鳴くかどうかの判断では、順位の札がない行動にも評価がある", () => {
  const { study, view } = examples.find(({ name }) => name === "eight")!;
  for (const action of view.legalActions) {
    const [shown] = cardCandidates(study, candidatesFor(study, [action]));
    expect(study.guide.notes[shown!.id]!.lines.length).toBeGreaterThan(0);
  }
  const best = bestOf(study, view.legalActions)!;
  expect(badgeRank(study, [best.steps[0]])).toBe(1);
});

test.each(examples)("$name: 根拠では、見ている候補を先頭に、推奨か、文が比べている相手を並べる", ({ study }) => {
  const { brief, candidates } = study.advice;
  for (const candidate of candidates) {
    const [first, ...others] = comparedWith(study, candidate).map(({ id }) => id);
    expect(first).toBe(candidate.id);
    expect(others).not.toContain(candidate.id);
    expect(others.length).toBeLessThanOrEqual(2);
    if (candidate.id !== brief.candidateId) expect(others).toEqual([brief.candidateId]);
    else if (brief.picks.length <= 2 && brief.rival) expect(others).toContain(brief.rival.candidateId);
  }
});

const rounds = [3, 4].flatMap((seed) => roundViews(seed)).map((view) => ({ view, studies: studiesOf(view)! }));

test("1位は推奨だけに付き、2位は多くても3枚で、三つの候補が分かれる局面には付けない", () => {
  let split = 0;
  for (const { view, studies: { ko: study } } of rounds) {
    const { brief, candidates } = study.advice;
    expect(candidates.filter(({ id }) => rankOf(study, id) === 1).map(({ id }) => id)).toEqual([brief.candidateId]);
    const faces = new Set(view.legalActions.filter((action) => badgeRank(study, [action]) === 2).map((action) => (action.type === "discard" ? `${action.tile}${action.riichi}` : JSON.stringify(action))));
    expect(faces.size).toBeLessThanOrEqual(3);
    if (brief.picks.length < 2) continue;
    split += 1;
    expect(faces.size).toBe(0);
  }
  expect(split).toBeGreaterThan(0);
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

test("計算中に番が進んだら、途中の番は計算せず、最後の番だけを続けて計算する", () => {
  const posted: number[] = [];
  const queue = createQueue(({ decision }) => posted.push(decision));
  const send = (decision: number) => queue.send({ view: rounds[0]!.view, mode: "east", decision });
  send(1);
  send(2);
  send(3);
  expect(posted).toEqual([1]);
  queue.next();
  expect(posted).toEqual([1, 3]);
  // 待つ間に過ぎた番は、渡さない
  send(4);
  queue.drop(4);
  queue.next();
  send(5);
  expect(posted).toEqual([1, 3, 5]);
});

test("相手の名前は文にだけ出て、助詞も合い、推奨は変わらない", () => {
  const seated = opponentsOf(["ren", "haru", "sora", "aoi"]);
  const views = Object.values(scenes) as unknown as PlayerView[];
  const said = new Set<string>();
  for (const view of views) {
    const named = studiesOf(view, seated)!;
    expect(named.ko.advice).toEqual(advise(view));
    for (const lang of ["ja", "ko"] as const) {
      const { lines, notes } = named[lang].guide;
      for (const { inlines } of [...lines, ...Object.values(notes).flatMap((note) => note.lines)]) {
        const text = plainText(inlines, lang);
        expect(text).not.toMatch(/CPU/);
        expect(text).not.toMatch(/렌(가|는|를|와)[ ,]|(하루|소라|아오이)(이|은|을|과)[ ,]/);
        for (const [found] of text.matchAll(/(렌|하루|소라|아오이)(?:이|가|은|는|과|와) /g)) said.add(found);
      }
    }
  }
  // 終声のある名前とない名前の両方を確かめている
  expect([...said].some((each) => each.startsWith("렌"))).toBe(true);
  expect([...said].some((each) => !each.startsWith("렌"))).toBe(true);
}, 60_000);

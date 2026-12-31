import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { core } from "@core";
import type { Action } from "@contract";
import { hasChoice } from "../app/choice";
import type { Round } from "../app/FinalStandings";
import { newGame, openGame } from "../app/game";
import { step } from "../app/testing/step";
import { historyMatches, playedMatch } from "../dev/scenes";
import { LangProvider } from "../i18n/LangProvider";
import { FIRST_ROUND } from "../match/match";
import { History } from "./History";
import { decisionsOf, newRecord, restoreMatch, type SavedMatch, withRound } from "./record";
import { loadMatches, saveMatch } from "./store";

const KEY = "majang.history";
const saved = new Map<string, string>();
beforeEach(() => vi.stubGlobal("localStorage", { getItem: (key: string) => saved.get(key) ?? null, setItem: (key: string, value: string) => saved.set(key, value) }));
afterEach(() => {
  vi.unstubAllGlobals();
  saved.clear();
});

/** 画面と同じ道順で一局打ち、画面が残す記録も作る。鳴ける番とリーチできる番では必ずそうする */
function playOnScreen() {
  let game = newGame();
  const decisions: Round["decisions"] = [];
  while (!game.result) {
    const { view } = game;
    let action: Action | undefined;
    if (view.decisionId !== null) {
      action = view.legalActions.find(({ type }) => type !== "discard" && type !== "pass")
        ?? view.legalActions.find((each) => each.type === "discard" && each.riichi) ?? core.simpleCpu(view);
      if (hasChoice(view.legalActions)) decisions.push({ view, action, hands: game.handsNow() });
    }
    game = step(game, action);
  }
  return { game, decisions };
}

it("読み直した局は、全員の手牌、自分の決定、結果まで、打ったときと同じになる", () => {
  const types = new Set<string>();
  for (let i = 0; i < 60; i++) {
    const { game, decisions } = playOnScreen();
    const { me } = game.view;
    saveMatch(withRound({ ...newRecord("single", me, game.opponents), startedAt: i }, game.log, game.result!.scores));
    const { rounds: [round], opponents } = restoreMatch(loadMatches()[0]!)!;
    expect(openGame(round!.state, me, opponents).opponents).toEqual(game.opponents);
    expect(round!.result).toEqual(game.result);
    expect(decisionsOf(me, round!)).toEqual({ start: FIRST_ROUND, decisions });
    for (const { action } of game.log.moves) types.add(action.type);
  }
  for (const type of ["discard", "pon", "chi", "pass", "ron"]) expect(types).toContain(type);
}, 60_000);

it("行動の種類がどれでも、書いて読むと同じになる", () => {
  const seen = new Set<string>();
  for (let seed = 1; seed <= 400 && seen.size < 9; seed++) {
    let game = core.createRound({ ...FIRST_ROUND, wall: wallOf(seed) }).state;
    const moves = [];
    while (!core.resultOf(game)) {
      const { player, legal } = core.pendingDecisions(game)[0]!;
      const action = legal.find(({ type }) => !seen.has(type) && type !== "pass" && type !== "kyuushu") ?? legal.find(({ type }) => ["ankan", "kakan", "minkan", "pon"].includes(type)) ?? core.simpleCpu(core.viewFor(game, player));
      moves.push({ player, action });
      game = core.applyAction(game, player, action).state;
    }
    const match = withRound(newRecord("single", 0), { wall: wallOf(seed), moves }, core.resultOf(game)!.scores);
    expect(restoreMatch(match)!.rounds[0]!.state).toEqual(game);
    for (const { action } of moves) seen.add(action.type);
  }
  expect([...seen]).toEqual(expect.arrayContaining(["discard", "pon", "chi", "minkan", "ankan", "kakan", "ron", "tsumo", "pass"]));
}, 60_000);

const wallOf = (seed: number) => playedMatch(seed, "single").rounds[0]!.wall.match(/../g)!;

it("同じ対局は局が増えるたびに置き換え、11件目で一番古いものが消える", () => {
  const match = playedMatch(1, "east");
  for (let count = 1; count <= match.rounds.length; count++) saveMatch({ ...match, rounds: match.rounds.slice(0, count) });
  expect(loadMatches()).toEqual([match]);
  for (let seed = 2; seed <= 11; seed++) saveMatch(playedMatch(seed, "single"));
  expect(loadMatches().map(({ startedAt }) => startedAt)).toEqual(Array.from({ length: 10 }, (_, i) => playedMatch(11 - i, "single").startedAt));
});

it("東風戦は最後の局まであれば最終順位、途中なら次の局が残る", () => {
  const match = playedMatch(1, "east");
  expect(restoreMatch(match)!.step.kind).toBe("end");
  expect(restoreMatch({ ...match, rounds: match.rounds.slice(0, 1) })!.step.kind).toBe("next");
  expect(restoreMatch(playedMatch(1, "single"))!.step.kind).toBe("singleEnd");
});

it("版の違う記録、壊れた記録、再現すると結果が変わる記録は、その一件だけ外す", () => {
  const good = playedMatch(1, "east");
  const [round] = good.rounds;
  const broken = [
    { ...good, version: 2 }, { ...good, me: 7 }, { ...good, mode: "hanchan" }, { ...good, startedAt: 1e20 }, { ...good, rounds: [] }, { ...good, rounds: null },
    { ...good, rounds: [{ ...round!, scores: [25000, 25000, 25000, 24900] }] },
    { ...good, rounds: [{ ...round!, moves: round!.moves.split(" ").slice(0, -1).join(" ") }] },
    { ...good, rounds: [{ ...round!, moves: `${round!.moves} 0?` }] },
    { ...good, rounds: [{ ...round!, wall: round!.wall.slice(2) }] },
    { ...good, rounds: [...good.rounds, round!] },
  ] as SavedMatch[];
  expect(broken.map(restoreMatch)).toEqual(broken.map(() => null));
  const later = { ...good, startedAt: good.startedAt + 1 };
  const rowsOf = (matches: SavedMatch[]) => renderToStaticMarkup(
    <LangProvider initial="ko"><History matches={matches} isRubyOn startedAt={null} onMatch={() => {}} onReplay={() => {}} onBack={() => {}} /></LangProvider>,
  ).split("<li>").length - 1;
  expect(rowsOf([later, ...broken, good])).toBe(2);
});

it("保存した中身がJSONでなくても、保存も読み出しもできない環境でも、例外を出さない", () => {
  for (const value of ["{broken", "null", "3", '[null, 5, {"startedAt": "x"}]']) {
    saved.set(KEY, value);
    expect(loadMatches()).toEqual([]);
  }
  const match = playedMatch(1, "single");
  saveMatch(match);
  expect(loadMatches()).toEqual([match]);
  vi.stubGlobal("localStorage", { getItem: () => null, setItem: () => { throw new DOMException("", "QuotaExceededError"); } });
  expect(() => saveMatch(match)).not.toThrow();
  vi.stubGlobal("localStorage", { getItem: () => { throw new DOMException("", "SecurityError"); }, setItem: () => { throw new DOMException("", "SecurityError"); } });
  expect(() => saveMatch(match)).not.toThrow();
  expect(loadMatches()).toEqual([]);
});

it("相手の名前があれば使い、なければCPUの番号で呼ぶ", () => {
  const opponents: SavedMatch["opponents"] = [null, ...["하나", "둘", "셋"].map((name) => ({ id: name, name: { ko: name, ja: name } }))];
  const match = playedMatch(1, "east");
  const show = (each: SavedMatch) => renderToStaticMarkup(
    <LangProvider initial="ko"><History matches={[each]} isRubyOn startedAt={match.startedAt} onMatch={() => {}} onReplay={() => {}} onBack={() => {}} /></LangProvider>,
  );
  expect(show(match)).toContain("CPU 3");
  expect(show({ ...match, opponents })).toContain("셋");
  expect(show({ ...match, opponents })).not.toContain("CPU");
});

it("10件でも、ブラウザーの保存の上限（約500万文字）のごく一部に収まる", () => {
  for (const match of historyMatches().map((each, i) => playedMatch(i + 1, "east", { me: each.me }))) saveMatch(match);
  const size = saved.get(KEY)!.length;
  console.log(`東風戦10件: ${size}文字、${loadMatches().reduce((sum, { rounds }) => sum + rounds.length, 0)}局`);
  expect(size).toBeLessThan(200_000);
});

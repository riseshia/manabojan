import { expect, it, vi } from "vitest";
import { core } from "@core";
import type { Action, PlayerIndex, PlayerView } from "@contract";
import { CHARACTERS, castFor, opponentsOf, TASTES } from "../cpu/characters";
import { decide, SKILLS } from "../cpu/rules";
import { randomFrom } from "../advisor/testing/rounds";
import { playedMatch } from "../dev/scenes";
import { decisionsOf, logBefore, type Move, newRecord, restoreMatch, withRound } from "../history/record";
import { FIRST_ROUND } from "../match/match";
import { hasChoice } from "./choice";
import { newGame, resumeGame } from "./game";
import { studiesOf } from "./study";

type Game = ReturnType<typeof newGame>;

/** cpu.worker.tsと同じ答え方 */
const answersOf = ({ asked }: Game) => asked.map(({ character, view, seed }) => {
  const { taste, skill } = CHARACTERS[character];
  return decide(view, { taste: TASTES[taste], skill: SKILLS[skill], seed });
});

function finish(start: Game, mine: (view: PlayerView) => Action): Game {
  let game = start;
  while (!game.result) game = game.view.decisionId === null ? game.advance(answersOf(game)) : game.play(mine(game.view));
  return game;
}

/** 鳴けるときは鳴き、リーチできるときはリーチする人 */
const eager = (view: PlayerView) =>
  view.legalActions.find(({ type }) => type !== "discard" && type !== "pass" && type !== "kyuushu")
  ?? view.legalActions.find((action) => action.type === "discard" && action.riichi) ?? core.simpleCpu(view);
const closed = (view: PlayerView) =>
  view.legalActions.find((action) => (action.type === "discard" && action.riichi) || action.type === "ron" || action.type === "tsumo")
  ?? view.legalActions.find(({ type }) => type === "pass") ?? core.simpleCpu(view);

/** 打った一局を、ブラウザーに残る文字にしてから読み直す */
function playAndSave(number: number) {
  const me = (number % 4) as PlayerIndex;
  const random = vi.spyOn(Math, "random").mockImplementation(randomFrom(number + 1));
  const start = newGame(FIRST_ROUND, me);
  random.mockRestore();
  const game = finish(start, number % 2 ? eager : closed);
  const match = withRound(newRecord("single", me, game.opponents), game.log, game.result!.scores);
  const restored = restoreMatch(JSON.parse(JSON.stringify(match)))!.rounds[0]!;
  const { decisions } = decisionsOf(me, restored);
  const resume = (index: number) => resumeGame(FIRST_ROUND, logBefore(me, FIRST_ROUND, restored.saved, index), me, game.opponents!);
  return { me, game, restored, decisions, resume };
}

function repeat(moves: Move[], me: PlayerIndex, from: number) {
  const rest = moves.slice(from).filter(({ player }) => player === me).map(({ action }) => action);
  return () => rest.shift()!;
}

it("どの番から打ち直しても、同じ手を打てば、残りの行動も結果も元の局と同じになる", () => {
  const covered = { discard: 0, response: 0, afterRiichi: 0, kan: 0 };
  for (let i = 0; i < 12; i++) {
    const { me, game, decisions, resume } = playAndSave(i);
    for (const [index, { view }] of decisions.entries()) {
      const resumed = resume(index);
      expect(resumed.view).toEqual(view);
      const again = finish(resumed, repeat(game.log.moves, me, resumed.log.moves.length));
      expect(again.log).toEqual(game.log);
      expect(again.result).toEqual(game.result);
      covered[view.respondingTo ? "response" : "discard"]++;
      if (view.players.some(({ riichi }) => riichi.status === "accepted")) covered.afterRiichi++;
      if (view.players.some(({ melds }) => melds.some(({ type }) => type === "kakan" || type === "ankan"))) covered.kan++;
    }
  }
  for (const count of Object.values(covered)) expect(count).toBeGreaterThan(0);
}, 120_000);

it("違う手を打つと、その手から分かれて局の終わりまで進み、牌も元の記録も変わらない", () => {
  let isCpuDifferent = false;
  for (let i = 0; i < 6; i++) {
    const { me, game, restored, decisions, resume } = playAndSave(i);
    const before = JSON.stringify(restored.saved);
    for (const [index, { view, action }] of decisions.entries()) {
      const other = view.legalActions.find((each) => JSON.stringify({ ...each, tsumogiri: 0 }) !== JSON.stringify({ ...action, tsumogiri: 0 }))!;
      const resumed = resume(index);
      const at = resumed.log.moves.length;
      let next = resumed.play(other);
      while (!next.result) {
        const { seats, wall } = next.scene;
        const keys = [...wall, ...Object.values(seats).flatMap((s) => [...s.hand, ...(s.drawn ? [s.drawn] : []), ...s.river, ...s.melds.flatMap((m) => m.tiles)])].map(({ key }) => key);
        // CPUが鳴くかを決めている間だけは、ふつうの対局でも、次の人のツモ牌が仮のkeyになる
        if (!next.asked[0]?.view.respondingTo) expect(keys.filter((key, k) => keys.indexOf(key) !== k)).toEqual([]);
        if (next.asked.length > 0) next = next.advance(answersOf(next));
        else {
          const { legalActions } = next.view;
          const mine = core.simpleCpu(next.view);
          expect(legalActions).toContainEqual(mine);
          next = next.play(mine);
        }
      }
      expect(next.log.moves.slice(0, at)).toEqual(game.log.moves.slice(0, at));
      expect(next.log.moves[at]).toEqual({ player: me, action: other });
      expect(next.log.wall).toEqual(game.log.wall);
      const cpuMoves = (moves: Move[]) => moves.slice(at).filter(({ player }) => player !== me);
      isCpuDifferent ||= JSON.stringify(cpuMoves(next.log.moves)) !== JSON.stringify(cpuMoves(game.log.moves));
    }
    expect(JSON.stringify(restored.saved)).toBe(before);
  }
  expect(isCpuDifferent).toBe(true);
}, 120_000);

it("CPUの種を残していない古い記録でも、東風戦の途中の局を、その番の点数と手牌から続けられる", () => {
  const me = 1;
  const opponents = opponentsOf(castFor(me));
  const { rounds } = restoreMatch(playedMatch(1, "east", { me, opponents }))!;
  const round = rounds.at(-1)!;
  const { decisions } = decisionsOf(me, round);
  const index = decisions.length >> 1;
  const resumed = resumeGame(round.start, logBefore(me, round.start, round.saved, index), me, opponents);
  expect(round.saved.seed).toBeUndefined();
  expect(resumed.view).toEqual(decisions[index]!.view);
  expect(hasChoice(resumed.view.legalActions)).toBe(true);
  expect(finish(resumed, closed).result).not.toBeNull();
});

it("最後の局を打ち直しても、その局を始めた点数と着順で解説する", () => {
  const me = 1;
  const opponents = opponentsOf(castFor(me));
  const { rounds } = restoreMatch(playedMatch(1, "east", { me, opponents }))!;
  const round = rounds.findLast(({ start }) => start.roundNumber === 4)!;
  const { decisions } = decisionsOf(me, round);
  const place = [...round.start.scores].filter((score) => score > round.start.scores[me]).length + 1;
  const told = decisions.map(({ view }, index) => {
    const resumed = resumeGame(round.start, logBefore(me, round.start, round.saved, index), me, opponents);
    const [studies, usual] = [studiesOf(resumed.view, opponents, "east"), studiesOf(view, opponents, "east")];
    expect(studies!.ja.guide).toEqual(usual!.ja.guide);
    return studies!.ja.advice.brief;
  });
  expect(place).toBeGreaterThan(1);
  const chases = told.flatMap(({ chase }) => (chase ? [chase] : []));
  expect(chases.length).toBeGreaterThan(0);
  for (const chase of chases) expect(chase.place).toBeLessThan(place);
}, 120_000);

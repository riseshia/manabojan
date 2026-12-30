import type { PlayerIndex, RoundResult } from "@contract";
import { expect, test } from "vitest";
import { explain, plainText } from "../explain";
import { afterRound, standingsOf } from "../match/match";
import { goalOf } from "./goal";
import { advise } from "./index";
import { placeOf, pointSteps, settleWin, totalPoints } from "./scoring";
import { EXAMPLES } from "./testing/examples";

const PLAYERS = [0, 1, 2, 3] as const;
type Scores = [number, number, number, number];
const SCORES: Scores[] = [
  [25000, 25000, 25000, 25000], [20000, 29000, 34000, 17000], [40000, 33000, 19000, 8000], [26000, 25000, 24500, 24500],
  [29000, 28000, 22000, 21000], [30000, 30000, 20000, 20000], [1000, 48000, 30000, 21000], [24000, 26000, 20000, 30000],
];
const situation = (roundWind: 0 | 1, roundNumber: 1 | 2 | 3 | 4, scores: Scores, me: PlayerIndex) =>
  ({ ...EXAMPLES.six, roundWind, roundNumber, dealer: (roundNumber - 1) as PlayerIndex, scores, me, honba: 0, deposits: 0 });

test("화료로 대국이 끝나는지와 그때의 등수가 진행 규칙과 같다", () => {
  let ended = 0;
  for (const roundWind of [0, 1] as const) for (const roundNumber of [1, 2, 3, 4] as const) for (const scores of SCORES) {
    for (const winner of PLAYERS) for (const from of [...PLAYERS.filter((player) => player !== winner), null]) {
      const view = situation(roundWind, roundNumber, scores, winner);
      for (const points of pointSteps(winner === view.dealer, from === null ? "tsumo" : "ron")) {
        const settled = settleWin(view, winner, from, points);
        const result: RoundResult = {
          outcome: { type: "win", wins: [] }, scores: settled.scores, deltas: [0, 0, 0, 0], deposits: 0,
          nextHonba: 0, dealerContinues: winner === view.dealer,
        };
        const step = afterRound({ roundWind, roundNumber, honba: 0, deposits: 0, scores }, result);
        expect(settled.endsGame).toBe(step.kind === "end");
        if (step.kind === "end") ended++;
        const standings = standingsOf(settled.scores);
        for (const player of PLAYERS) expect(placeOf(settled.scores, player)).toBe(standings.findIndex((each) => each.player === player) + 1);
      }
    }
  }
  expect(ended).toBeGreaterThan(100);
});

test("목표의 조건은 대국이 실제로 끝나는 가장 싼 화료다", () => {
  for (const roundWind of [0, 1] as const) for (const scores of SCORES) for (const me of PLAYERS) {
    const view = situation(roundWind, 4, scores, me);
    const goal = goalOf(view, []);
    if (goal.kind !== "final") throw new Error("마지막 국이어야 한다");
    expect(goal.target < goal.currentPlace || goal.target === 1).toBe(true);
    for (const { place, routes } of goal.requirements) for (const { method, from, points } of routes) {
      for (const step of pointSteps(me === view.dealer, method)) {
        const { scores: after, endsGame } = settleWin(view, me, from, step);
        const isEnough = endsGame && placeOf(after, me) <= place;
        if (points === null || totalPoints(step) < points) expect(isEnough).toBe(false);
        if (totalPoints(step) === points) expect(isEnough).toBe(true);
      }
    }
  }
});

const goalText = (view: ReturnType<typeof situation>) => plainText(explain(advise(view)!).goal.inlines);

test("동4국 8000점 4위: 4위를 목표라고 하지 않고, 위 등수에 필요한 점수를 말한다", () => {
  expect(goalText(situation(0, 4, [8000, 33000, 19000, 40000], 0)))
    .toMatch(/^目標：(3着|2着|トップ)終了 — 安いアガリでは4着のまま終わります。.*点以上のロン.*が条件です/);
});

test("동4국 친 2위: 화료하면 친이 이어진다고 말한다", () => {
  expect(goalText(situation(0, 4, [45000, 19000, 16000, 20000], 3)))
    .toMatch(/^目標：トップ終了 — 安いアガリでは親が続き、対局は終わりません。/);
});

test("남2국 26000점 1위: 30000점에 못 미치면 이어진다고 말한다", () => {
  const text = goalText(situation(1, 2, [26000, 25000, 24500, 24500], 0));
  expect(text).toMatch(/^目標：トップ終了 — 安いアガリでは30000点に届かず、次の局に続きます。/);
});

import type { RoundSetup } from "../../contract/types.ts";
import type { Check } from "../check.ts";
import { errorKind, errorMessage, Recorder } from "../check.ts";
import { canonical, isSame } from "../compare.ts";
import { createRandom } from "../random.ts";
import type { AnyCore, Step } from "../round.ts";
import { describeSteps, isFinished, MAX_STEPS, playRandomRound, PLAYERS, randomSetup } from "../round.ts";
import { legalProblems, resultProblems, viewProblems } from "../schema.ts";
import { sortFaces } from "../tiles.ts";

function playCpuRound(core: AnyCore, setup: RoundSetup, steps: Step[], onState: (state: unknown) => void): unknown {
  let { state } = core.createRound(setup);
  onState(state);
  while (!isFinished(core, state)) {
    if (steps.length >= MAX_STEPS) throw new Error(`${MAX_STEPS}번의 행동 뒤에도 끝나지 않음`);
    const decision = core.pendingDecisions(state)[0];
    if (!decision) throw new Error("국이 끝나지 않았는데 결정이 없음");
    const view = core.viewFor(state, decision.player);
    const action = core.simpleCpu(view);
    if (!isSame(action, core.simpleCpu(view))) throw new Error("simpleCpu가 같은 시야에 다른 행동을 냄");
    steps.push({ player: decision.player, action });
    ({ state } = core.applyAction(state, decision.player, action));
    onState(state);
  }
  return state;
}

function finalProblems(core: AnyCore, state: unknown, setup: RoundSetup): string[] {
  const result = core.resultOf(state)!;
  const { scores, deltas, deposits, outcome } = result;
  const problems = resultProblems(result);
  if (scores.reduce((sum, score) => sum + score, 0) + deposits * 1000 !== 100000) problems.push(`점수와 공탁의 합: ${scores} + ${deposits}`);
  if (scores.some((score, player) => score !== setup.scores[player]! + deltas[player]!)) problems.push("scores ≠ setup.scores + deltas");
  if (core.pendingDecisions(state).length > 0) problems.push("끝난 국에 결정이 남음");
  const isNonDealerWin = outcome.type === "win" && outcome.wins.every(({ winner }) => winner !== setup.roundNumber - 1);
  if (result.nextHonba !== (isNonDealerWin ? 0 : setup.honba + 1)) problems.push(`nextHonba ${result.nextHonba}`);
  if (outcome.type === "win") {
    if (result.dealerContinues === isNonDealerWin) problems.push(`화료 뒤 dealerContinues ${result.dealerContinues}`);
    if (deposits !== 0) problems.push(`화료 뒤 공탁 ${deposits}`);
    const riichiSticks = PLAYERS.map((player) => outcome.wins.reduce((sum, { payments }) => sum + payments[player], 0) - deltas[player]);
    if (riichiSticks.some((points) => points !== 0 && points !== 1000)) problems.push(`payments와 deltas의 차이가 리치봉이 아님: ${riichiSticks}`);
  }
  return problems;
}

export const completion: Check = {
  id: "completion",
  contractItems: "1, 2",
  title: "완주와 보존 (형식 검사 포함)",
  total: { full: 20000, quick: 200 },
  shardSize: { full: 200, quick: 20 },
  minimumCoverage: {
    "화료": { full: 1000, quick: 10 },
    "리치 화료": { full: 200, quick: 1 },
    "황패유국": { full: 1000, quick: 10 },
    "더블론": { full: 10, quick: 0 },
    "깡": { full: 1000, quick: 5 },
    "울기": { full: 5000, quick: 50 },
  },
  run([core], { seed, count }) {
    const recorder = new Recorder();
    for (let index = seed; index < seed + count; index++) {
      const random = createRandom(index);
      const setup = randomSetup(random);
      // 절반은 simpleCpu, 나머지는 균등 선택과 화료 우선 선택을 번갈아 쓴다.
      const mode = index % 2 === 0 ? "cpu" : index % 4 === 1 ? "uniform" : "winFirst";
      const steps: Step[] = [];
      const reproduction = () => ({ seed: index, mode, setup, steps: describeSteps(steps) });
      const wall = canonical(sortFaces(setup.wall));
      const onState = (state: unknown) => {
        const tiles = canonical(sortFaces(core!.auditTiles(state)));
        if (tiles !== wall) recorder.fail("패 보존", `auditTiles: ${tiles}`, reproduction());
        // 형식 검사는 네 명의 시야를 모두 만들어 비싸므로 일부 국에서만 한다.
        if (index % 8 > 1) return;
        const problems = [
          ...core!.pendingDecisions(state).flatMap(({ legal, player }) => legalProblems(legal, `${player}의 legal`)),
          ...PLAYERS.flatMap((player) => viewProblems(core!.viewFor(state, player))),
        ];
        for (const problem of problems) recorder.fail(`형식: ${problem.split(":")[0]}`, problem, reproduction());
      };
      try {
        const state = mode === "cpu"
          ? playCpuRound(core!, setup, steps, onState)
          : playRandomRound(core!, setup, random, mode, steps, { onState });
        for (const problem of finalProblems(core!, state, setup)) recorder.fail(`결과: ${problem.split(":")[0]}`, problem, reproduction());
        const { outcome } = core!.resultOf(state)!;
        if (outcome.type === "win") {
          recorder.cover("화료");
          if (outcome.wins.length === 2) recorder.cover("더블론");
          if (outcome.wins.some(({ value }) => value.yaku.some(({ id }) => id === "riichi"))) recorder.cover("리치 화료");
        } else recorder.cover(outcome.type === "abort" ? `도중유국 ${outcome.reason}` : "황패유국");
        for (const { action } of steps) {
          if (["ankan", "kakan", "minkan"].includes(action.type)) recorder.cover("깡");
          if (["pon", "chi"].includes(action.type)) recorder.cover("울기");
        }
      } catch (error) {
        recorder.fail(errorKind(error), errorMessage(error), reproduction());
      }
      recorder.report.checked++;
    }
    return recorder.report;
  },
};

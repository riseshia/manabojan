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
    if (steps.length >= MAX_STEPS) throw new Error(`${MAX_STEPS}回の行動後も終わらない`);
    const decision = core.pendingDecisions(state)[0];
    if (!decision) throw new Error("局が終わっていないのに決定がない");
    const view = core.viewFor(state, decision.player);
    const action = core.simpleCpu(view);
    if (!isSame(action, core.simpleCpu(view))) throw new Error("simpleCpuが同じ視点に違う行動を返す");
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
  if (scores.reduce((sum, score) => sum + score, 0) + deposits * 1000 !== 100000) problems.push(`点数と供託の合計: ${scores} + ${deposits}`);
  if (scores.some((score, player) => score !== setup.scores[player]! + deltas[player]!)) problems.push("scores ≠ setup.scores + deltas");
  if (core.pendingDecisions(state).length > 0) problems.push("終了した局に決定が残る");
  const isNonDealerWin = outcome.type === "win" && outcome.wins.every(({ winner }) => winner !== setup.roundNumber - 1);
  if (result.nextHonba !== (isNonDealerWin ? 0 : setup.honba + 1)) problems.push(`nextHonba ${result.nextHonba}`);
  if (outcome.type === "win") {
    if (result.dealerContinues === isNonDealerWin) problems.push(`和了後の dealerContinues ${result.dealerContinues}`);
    if (deposits !== 0) problems.push(`和了後の供託 ${deposits}`);
    const riichiSticks = PLAYERS.map((player) => outcome.wins.reduce((sum, { payments }) => sum + payments[player], 0) - deltas[player]);
    if (riichiSticks.some((points) => points !== 0 && points !== 1000)) problems.push(`paymentsとdeltasの差がリーチ棒でない: ${riichiSticks}`);
  }
  return problems;
}

export const completion: Check = {
  id: "completion",
  contractItems: "1, 2",
  title: "完走と保存 (形式検査を含む)",
  total: { full: 20000, quick: 200 },
  shardSize: { full: 200, quick: 20 },
  minimumCoverage: {
    "和了": { full: 1000, quick: 10 },
    "リーチ和了": { full: 200, quick: 1 },
    "荒牌流局": { full: 1000, quick: 10 },
    "ダブロン": { full: 10, quick: 0 },
    "カン": { full: 1000, quick: 5 },
    "鳴き": { full: 5000, quick: 50 },
  },
  run([core], { seed, count }) {
    const recorder = new Recorder();
    for (let index = seed; index < seed + count; index++) {
      const random = createRandom(index);
      const setup = randomSetup(random);
      // 半分はsimpleCpu、残りは一様選択と和了優先選択を交互に使う。
      const mode = index % 2 === 0 ? "cpu" : index % 4 === 1 ? "uniform" : "winFirst";
      const steps: Step[] = [];
      const reproduction = () => ({ seed: index, mode, setup, steps: describeSteps(steps) });
      const wall = canonical(sortFaces(setup.wall));
      const onState = (state: unknown) => {
        const tiles = canonical(sortFaces(core!.auditTiles(state)));
        if (tiles !== wall) recorder.fail("牌の保存", `auditTiles: ${tiles}`, reproduction());
        // 形式検査は四人の視点をすべて作るので高くつき、一部の局でのみ行う。
        if (index % 8 > 1) return;
        const problems = [
          ...core!.pendingDecisions(state).flatMap(({ legal, player }) => legalProblems(legal, `${player}のlegal`)),
          ...PLAYERS.flatMap((player) => viewProblems(core!.viewFor(state, player))),
        ];
        for (const problem of problems) recorder.fail(`形式: ${problem.split(":")[0]}`, problem, reproduction());
      };
      try {
        const state = mode === "cpu"
          ? playCpuRound(core!, setup, steps, onState)
          : playRandomRound(core!, setup, random, mode, steps, { onState });
        for (const problem of finalProblems(core!, state, setup)) recorder.fail(`結果: ${problem.split(":")[0]}`, problem, reproduction());
        const { outcome } = core!.resultOf(state)!;
        if (outcome.type === "win") {
          recorder.cover("和了");
          if (outcome.wins.length === 2) recorder.cover("ダブロン");
          if (outcome.wins.some(({ value }) => value.yaku.some(({ id }) => id === "riichi"))) recorder.cover("リーチ和了");
        } else recorder.cover(outcome.type === "abort" ? `途中流局 ${outcome.reason}` : "荒牌流局");
        for (const { action } of steps) {
          if (["ankan", "kakan", "minkan"].includes(action.type)) recorder.cover("カン");
          if (["pon", "chi"].includes(action.type)) recorder.cover("鳴き");
        }
      } catch (error) {
        recorder.fail(errorKind(error), errorMessage(error), reproduction());
      }
      recorder.report.checked++;
    }
    return recorder.report;
  },
};

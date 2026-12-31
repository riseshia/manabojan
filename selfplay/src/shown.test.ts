import assert from "node:assert/strict";
import { join } from "node:path";
import { test } from "node:test";
import { pathToFileURL } from "node:url";
import type { Action, PlayerIndex, PlayerView } from "../../core/contract.ts";
import { resultOf } from "./decisions.ts";
import { playMatch } from "./playMatch.ts";
import { ENGINE_DIR, type Forecast, optionsOf } from "./styles/engine.ts";
import { type Shown, recorder, withOutcomes } from "./styles/shown.ts";

type Advice = { candidates: { id: string; steps: Action[]; forecast: Forecast; shanten: number; ukeire: { total: number } }[]; ranking: { candidateId: string }[] };
const { advise } = await import(pathToFileURL(join(ENGINE_DIR, "app/src/advisor/index.ts")).href) as { advise: (view: PlayerView) => Advice };

test("対戦で打つ手と残す値は、画面に出す推奨の1位と一致する", async () => {
  let checked = 0;
  const player = (view: PlayerView) => {
    const options = optionsOf(view);
    const top = options[0]!;
    if (view.legalActions.length > 1 && checked++ % 5 === 0) {
      const { candidates, ranking } = advise(view);
      const best = candidates.find(({ id }) => id === ranking[0]!.candidateId)!;
      assert.deepEqual(top.steps, best.steps);
      assert.deepEqual(top.forecast(), best.forecast);
      assert.deepEqual([top.shanten, top.ukeire], [best.shanten, best.ukeire.total]);
      for (const { steps, dealInNow } of options) {
        const same = candidates.find((each) => JSON.stringify(each.steps) === JSON.stringify(steps))!;
        assert.equal(dealInNow, same.forecast.dealInNow);
      }
    }
    return top.steps[0]!;
  };
  await playMatch(6900001, [player, player, player, player], ["base", "base", "base", "base"]);
  assert.ok(checked > 200);
});

test("判断ごとの記録は、その局の結果と一致する", async () => {
  const notes: Shown[] = [];
  const seats = ([0, 1, 2, 3] as PlayerIndex[]).map((player) => recorder(player, notes));
  const match = withOutcomes(await playMatch(6900002, seats as Parameters<typeof playMatch>[1], ["base", "base", "base", "base"]), notes);
  assert.equal(match.shown.length, notes.length);
  const wins = match.rounds.flatMap((round) => { const { outcome } = resultOf(round); return outcome.type === "win" ? outcome.wins : []; });
  const wonRounds = new Set(match.shown.filter(({ wonPoints }) => wonPoints !== null).map(({ round, player }) => `${round}/${player}`));
  assert.equal(wonRounds.size, wins.length);
  for (const { tiles, rons } of match.shown) assert.ok(Object.keys(rons).every((tile) => tile in tiles));
});

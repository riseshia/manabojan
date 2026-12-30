import assert from "node:assert/strict";
import { test } from "node:test";
import { core } from "../../bakeoff/claude/index.ts";
import { kindOf } from "../../bakeoff/claude/tiles.ts";
import type { Counts } from "./checks.ts";
import { checkDanger, dangerRowsOf, dangersOf } from "./danger.ts";
import { decisionsOf } from "./decisions.ts";
import { playMatch } from "./playMatch.ts";
import type { MatchRecord } from "./record.ts";
import { samplesOf } from "./samples.ts";
import { wildPlayer } from "./testing/wildPlayer.ts";

async function wildMatch(seed: number): Promise<MatchRecord> {
  const player = wildPlayer(seed);
  return playMatch(seed, [player, player, player, player], ["a", "b", "c", "d"]);
}

test("実際に切った牌の正解はコアのロン、牌譜のロン、点数と一致する", async (t) => {
  const counts: Counts = {};
  for (let seed = 1; seed <= 60; seed++) for (const round of (await wildMatch(seed)).rounds) checkDanger(round, counts);
  t.diagnostic(JSON.stringify(counts));
  assert.equal(counts.matchedRons, counts.recordedRons);
  for (const kind of ["matchedRons", "blockedByFuriten", "blockedByNoYaku"]) assert.ok((counts[kind] ?? 0) > 0, `${kind}が一度も出なかった`);
});

test("切らなかった牌も、切った場合にコアがロンを許すかと一致する", async () => {
  let [ronnable, afterKan] = [0, 0];
  for (let seed = 1; seed <= 20; seed++) {
    for (const round of (await wildMatch(seed)).rounds) {
      for (const { state, player, action } of decisionsOf(round)) {
        if (action.type !== "discard") continue;
        const dangers = dangersOf({ state, player });
        const { legal } = core.pendingDecisions(state).find((pending) => pending.player === player)!;
        for (const choice of legal) {
          if (choice.type !== "discard") continue;
          const offered = core.pendingDecisions(core.applyAction(state, player, choice).state)
            .filter((pending) => pending.player !== player && pending.legal.some(({ type }) => type === "ron"));
          assert.deepEqual(
            dangers.filter(({ rons }) => choice.tile in rons).map((danger) => danger.player).sort(),
            offered.map((pending) => pending.player).sort(),
          );
          ronnable += offered.length;
        }
        if (state.doraCount < state.kanCount + 1) afterKan++;
      }
    }
  }
  assert.ok(ronnable > 0 && afterKan > 0);
});

test("サンプルとidで結び付き、打牌の決定ごとに一行", async () => {
  const match = await wildMatch(3);
  const discards = [...samplesOf(match)].filter(({ label }) => label.action.type === "discard");
  const rows = [...dangerRowsOf(match)];
  assert.deepEqual(rows.map(({ id }) => id), discards.map(({ id }) => id));
  rows.forEach(({ opponents }, i) => {
    const { me } = discards[i]!.input;
    assert.deepEqual(opponents.map(({ player }) => player), [1, 2, 3].map((steps) => (me + steps) % 4));
  });
});

test("赤5と通常の5はロン可否が常に同じで、点数だけ違う", async () => {
  let different = 0;
  for (let seed = 1; seed <= 30; seed++) {
    for (const { opponents } of dangerRowsOf(await wildMatch(seed))) {
      for (const { rons } of opponents) {
        const reds = Object.keys(rons).filter((tile) => tile[0] === "0");
        const fives = Object.keys(rons).filter((tile) => tile[0] === "5" && tile[1] !== "z");
        assert.deepEqual(reds.map(kindOf), fives.map(kindOf));
        for (const red of reds) {
          assert.ok(rons[red]! >= rons[`5${red[1]}`]!);
          if (rons[red]! > rons[`5${red[1]}`]!) different++;
        }
      }
    }
  }
  assert.ok(different > 0);
});

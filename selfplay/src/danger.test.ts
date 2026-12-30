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

test("실제로 버린 패의 정답은 코어의 론과 기보의 론, 점수에 맞는다", async (t) => {
  const counts: Counts = {};
  for (let seed = 1; seed <= 60; seed++) for (const round of (await wildMatch(seed)).rounds) checkDanger(round, counts);
  t.diagnostic(JSON.stringify(counts));
  assert.equal(counts.matchedRons, counts.recordedRons);
  for (const kind of ["matchedRons", "blockedByFuriten", "blockedByNoYaku"]) assert.ok((counts[kind] ?? 0) > 0, `${kind}이 한 번도 나오지 않았다`);
});

test("버리지 않은 패도, 그 패를 버리면 코어가 론을 허락하는지와 같다", async () => {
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

test("표본과 id로 이어지고, 버린 결정마다 한 줄이다", async () => {
  const match = await wildMatch(3);
  const discards = [...samplesOf(match)].filter(({ label }) => label.action.type === "discard");
  const rows = [...dangerRowsOf(match)];
  assert.deepEqual(rows.map(({ id }) => id), discards.map(({ id }) => id));
  rows.forEach(({ opponents }, i) => {
    const { me } = discards[i]!.input;
    assert.deepEqual(opponents.map(({ player }) => player), [1, 2, 3].map((steps) => (me + steps) % 4));
  });
});

test("빨간 5와 보통 5는 론할 수 있는지가 언제나 같고 점수만 다르다", async () => {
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

import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import { test } from "node:test";
import { core } from "../../bakeoff/claude/index.ts";
import type { Action, PlayerView } from "../../bakeoff/contract/types.ts";
import { decisionsOf, stateAfter } from "./decisions.ts";
import { playMatch } from "./playMatch.ts";
import type { Player } from "./players.ts";
import { runAll } from "./pool.ts";
import { filesIn } from "./record.ts";
import type { Task } from "./tasks.ts";
import { wildPlayer } from "./testing/wildPlayer.ts";

test("같은 시드면 작업자 수가 달라도 같은 파일이 나온다", async () => {
  const root = mkdtempSync(join(tmpdir(), "selfplay-test-"));
  const written = async (workerCount: number) => {
    const out = join(root, String(workerCount));
    const tasks = [1, 4, 7].map((seed): Task => ({ kind: "generate", seeds: [seed, seed + 1, seed + 2], player: "simpleCpu", out }));
    await runAll(tasks, workerCount);
    return filesIn(out).map((file) => [basename(file), readFileSync(file).toString("base64")]);
  };
  try {
    const single = await written(1);
    assert.equal(single.length, 3);
    assert.deepEqual(await written(3), single);
  } finally {
    rmSync(root, { recursive: true });
  }
});

test("기보에서 꺼낸 시야와 행동은 둘 때 플레이어가 받은 시야와 낸 행동이다", async () => {
  let doraRevealedByDiscard = 0;
  for (let seed = 1; seed <= 30; seed++) {
    const asked: { view: PlayerView; action: Action }[] = [];
    const inner = wildPlayer(seed);
    // 비동기로 답하는 AI도 같은 경로를 타는지 함께 본다.
    const player: Player = async (view) => {
      const action = await inner(view);
      asked.push({ view, action });
      return action;
    };
    const { rounds } = await playMatch(seed, [player, player, player, player], ["a", "b", "c", "d"]);
    const restored = rounds.flatMap((round) =>
      [...decisionsOf(round)].map(({ state, player: seat, action }) => ({ view: core.viewFor(state, seat), action })));
    assert.deepEqual(restored, asked);
    doraRevealedByDiscard += rounds.flatMap(({ events }) =>
      events.filter(({ type }, i) => type === "doraRevealed" && events[i + 1]?.type === "discarded")).length;
  }
  assert.ok(doraRevealedByDiscard > 0);
});

test("이벤트를 앞에서부터 잘라 재생하면 그 시점의 상태가 된다", async () => {
  const player = wildPlayer(5);
  const { rounds } = await playMatch(5, [player, player, player, player], ["a", "b", "c", "d"]);
  for (const { events } of rounds) {
    let state: ReturnType<typeof stateAfter> | null = null;
    for (const [i, event] of events.entries()) {
      state = stateAfter(state, event);
      assert.deepEqual(core.replay(events.slice(0, i + 1)), state);
    }
  }
});

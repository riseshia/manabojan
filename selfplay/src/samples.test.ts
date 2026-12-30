import assert from "node:assert/strict";
import { test } from "node:test";
import { core } from "../../bakeoff/claude/index.ts";
import { createRandom, shuffle } from "../../bakeoff/claude/testing/random.ts";
import type { RoundSetup } from "../../bakeoff/contract/types.ts";
import { shuffleHidden } from "./checks.ts";
import { decisionsOf, resultOf } from "./decisions.ts";
import { playMatch } from "./playMatch.ts";
import type { MatchRecord } from "./record.ts";
import { inputOf, samplesOf } from "./samples.ts";
import { wildPlayer } from "./testing/wildPlayer.ts";

const NAMES: [string, string, string, string] = ["a", "b", "c", "d"];

async function wildMatch(seed: number): Promise<MatchRecord> {
  const player = wildPlayer(seed);
  return playMatch(seed, [player, player, player, player], NAMES);
}

test("입력에는 정해진 필드만 있다", async () => {
  const fields = [
    "me", "roundWind", "roundNumber", "dealer", "honba", "deposits", "scores", "wallCount", "doraIndicators", "hand", "drawn",
    "players", "furiten", "respondingTo", "legalActions",
  ];
  for (const { input } of samplesOf(await wildMatch(1))) {
    assert.deepEqual(Object.keys(input).sort(), [...fields].sort());
    for (const player of input.players) assert.deepEqual(Object.keys(player).sort(), ["melds", "riichi", "river"]);
  }
});

test("숨은 정보 바꾸기는 상대 손을 실제로 바꾸고, 보이는 것이 바뀌면 입력도 바뀐다", async () => {
  const { rounds } = await wildMatch(2);
  const random = createRandom(2);
  for (const { state, player } of decisionsOf(rounds[0]!)) {
    const shuffled = shuffleHidden(state, player, random);
    const opponent = ((player + 1) % 4) as typeof player;
    assert.notDeepEqual(core.viewFor(shuffled, opponent).hand, core.viewFor(state, opponent).hand);
    assert.notDeepEqual(inputOf(core.viewFor(shuffled, opponent)), inputOf(core.viewFor(state, opponent)));
  }
});

test("아직 뽑지 않은 패가 달라 결말이 바뀌어도, 그때까지의 입력은 같다", async () => {
  const random = createRandom(3);
  let changedResults = 0;
  for (let seed = 1; seed <= 20; seed++) {
    const match = await wildMatch(seed);
    const [round] = match.rounds;
    const decisions = [...decisionsOf(round!)];
    const count = Math.floor(random() * decisions.length);
    const { drawCount, kanCount, doraCount, setup } = decisions[count]!.state;
    const unseen = setup.wall.flatMap((_, i) =>
      (i >= 52 + drawCount && i < 122) || (i >= 122 + kanCount && i < 126) || i >= 126 + doraCount ? [i] : []);
    const wall = [...setup.wall];
    shuffle(random, unseen).forEach((source, i) => { wall[unseen[i]!] = setup.wall[source]!; });
    const changed: RoundSetup = { ...setup, wall };

    const { state: initial, events } = core.createRound(changed);
    let state = initial;
    for (let step = 0; !core.resultOf(state); step++) {
      const known = step < count ? decisions[step]! : null;
      const { player } = known ?? core.pendingDecisions(state)[0]!;
      const next = core.applyAction(state, player, known?.action ?? core.simpleCpu(core.viewFor(state, player)));
      state = next.state;
      events.push(...next.events);
    }
    const inputsOf = (events_: typeof events) =>
      [...samplesOf({ ...match, rounds: [{ events: events_, unobserved: [] }] })].slice(0, count + 1).map(({ id, input }) => ({ id, input }));
    assert.deepEqual(inputsOf(events), inputsOf(round!.events));
    if (JSON.stringify(resultOf({ events })) !== JSON.stringify(resultOf(round!))) changedResults++;
  }
  assert.ok(changedResults > 0);
});

test("라벨은 국의 결과와 최종 순위에 맞는다", async () => {
  let [rons, tsumos] = [0, 0];
  for (let seed = 1; seed <= 20; seed++) {
    const match = await wildMatch(seed);
    const last = match.rounds.length - 1;
    for (const { id, label } of samplesOf(match)) {
      const [, index, seat] = id.split(":").map(Number) as [number, number, number];
      const { outcome, deltas } = resultOf(match.rounds[index]!);
      const wins = outcome.type === "win" ? outcome.wins : [];
      const own = wins.find(({ winner }) => winner === seat);
      assert.equal(label.roundDelta, deltas[seat]);
      assert.equal(match.standings[label.finalRank - 1]!.player, seat);
      assert.equal(label.win?.received ?? null, own?.payments[seat] ?? null);
      assert.equal(label.dealIn !== null, wins.some(({ from }) => from === seat));
      assert.ok(!(label.win && label.dealIn));
      if (label.dealIn && label.dealIn.lost > 0) rons++;
      const { setup } = match.rounds[index]!.events[0] as { setup: RoundSetup };
      const isPlain = setup.honba === 0 && setup.deposits === 0 && index < last && wins.length === 1 && own?.pao === null;
      const sticks = match.rounds[index]!.events.filter(({ type }) => type === "riichiAccepted").length * 1000;
      if (isPlain && label.win) {
        assert.equal(label.win.points, label.win.received - sticks);
        if (own!.from === null) tsumos++;
      }
    }
  }
  assert.ok(rons > 0 && tsumos > 0);
});

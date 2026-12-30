import assert from "node:assert/strict";
import { test } from "node:test";
import { decisionsOf } from "./decisions.ts";
import { matchToMjai } from "./mjaiExport.ts";
import { type MjaiEvent, fromPai, toPai } from "./mjaiFormat.ts";
import { matchFromMjai } from "./mjaiImport.ts";
import { playMatch } from "./playMatch.ts";
import { samplesOf } from "./samples.ts";
import { wildPlayer } from "./testing/wildPlayer.ts";

async function wildMatch(seed: number) {
  const player = wildPlayer(seed);
  return playMatch(seed, [player, player, player, player], ["a", "b", "c", "d"]);
}

test("牌の名前をmjai表記に変換する", () => {
  assert.deepEqual(["1m", "0m", "5p", "0s", "1z", "4z", "5z", "6z", "7z"].map(toPai), ["1m", "5mr", "5p", "5sr", "E", "N", "P", "F", "C"]);
  assert.deepEqual(["9s", "5pr", "W", "C"].map(fromPai), ["9s", "0p", "3z", "7z"]);
  assert.throws(() => fromPai("?"));
});

test("カンドラが打牌の後に記録され、点数増減がない牌譜も同じサンプルになる", async () => {
  let moved = 0;
  for (let seed = 1; seed <= 30; seed++) {
    const match = await wildMatch(seed);
    const events: MjaiEvent[] = matchToMjai(match).map((event) =>
      event.type === "hora" || event.type === "ryukyoku" ? { ...event, deltas: undefined } : event);
    for (let i = 0; i + 1 < events.length; i++) {
      if (events[i]!.type === "dora" && events[i + 1]!.type === "dahai") {
        [events[i], events[i + 1]] = [events[i + 1]!, events[i]!];
        moved++;
      }
    }
    const originals = new Map([...samplesOf(match)].map((sample) => [sample.id, sample]));
    for (const sample of samplesOf(matchFromMjai(events, match.id))) assert.deepEqual(sample, originals.get(sample.id));
  }
  assert.ok(moved > 0);
});

test("他の応答に負けた人のパスはサンプルから除く", async () => {
  let overridden = 0;
  for (let seed = 1; seed <= 20; seed++) {
    const match = await wildMatch(seed);
    const imported = matchFromMjai(matchToMjai(match), match.id);
    const chosen = match.rounds.flatMap((round) => [...decisionsOf(round)].map(({ action }) => action.type));
    const read = imported.rounds.flatMap((round) => [...decisionsOf(round)].map(({ action }) => action.type));
    overridden += chosen.filter((type, i) => type !== read[i]).length;
    const dropped = imported.rounds.reduce((sum, { unobserved }) => sum + unobserved.length, 0);
    assert.equal([...samplesOf(imported)].length, chosen.length - dropped);
  }
  assert.ok(overridden > 0);
});

test("コアの計算と合わない牌譜は受け入れない", async () => {
  const events = matchToMjai(await wildMatch(1));
  const changed = (type: MjaiEvent["type"], change: object) => {
    const index = events.findIndex((event) => event.type === type);
    assert.ok(index >= 0);
    return events.map((event, i) => (i === index ? ({ ...event, ...change } as MjaiEvent) : event));
  };
  assert.throws(() => matchFromMjai(changed("hora", { deltas: [1, 2, 3, 4] }), "x"), /和了点/);
  assert.throws(() => matchFromMjai(changed("start_kyoku", { bakaze: "W" }), "x"), /場風/);
  assert.throws(() => matchFromMjai(events.slice(0, -1), "x"), /最後まで/);
});

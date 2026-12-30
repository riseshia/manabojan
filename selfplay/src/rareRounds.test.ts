import assert from "node:assert/strict";
import { test } from "node:test";
import { core } from "../../bakeoff/claude/index.ts";
import type { RoundResult } from "../../bakeoff/contract/types.ts";
import { checkHiddenInfo, checkRoundTrip } from "./checks.ts";
import { resultOf } from "./decisions.ts";
import { playMatch } from "./playMatch.ts";
import { wildPlayer } from "./testing/wildPlayer.ts";

const isAbort = (reason: string) => ({ outcome }: RoundResult) => outcome.type === "abort" && outcome.reason === reason;
const hasChankan = ({ outcome }: RoundResult) =>
  outcome.type === "win" && outcome.wins.some(({ value }) => value.yaku.some(({ id }) => id === "chankan"));

// 드물어서 무작위로는 잘 나오지 않는다. 그 국이 나오는 시드를 찾아 고정했다.
const CASES = [
  { name: "삼가화", seed: 1428, player: core.simpleCpu, isTarget: isAbort("sanchahou") },
  { name: "창깡", seed: 100008, player: wildPlayer(100008), isTarget: hasChankan },
  { name: "사깡산료", seed: 100025, player: wildPlayer(100025), isTarget: isAbort("suukansanra") },
];

for (const { name, seed, player, isTarget } of CASES) {
  test(`${name}: 그런 국이 있는 대국도 mjai 왕복과 숨은 정보 검사를 통과한다`, async () => {
    const match = await playMatch(seed, [player, player, player, player], ["a", "b", "c", "d"]);
    assert.ok(match.rounds.map(resultOf).some(isTarget));
    checkRoundTrip(match, {});
    checkHiddenInfo(match, {});
  });
}

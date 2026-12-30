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

// 稀でランダムではなかなか出ない。その局が出るシードを探して固定した。
const CASES = [
  { name: "三家和", seed: 1428, player: core.simpleCpu, isTarget: isAbort("sanchahou") },
  { name: "槍槓", seed: 100008, player: wildPlayer(100008), isTarget: hasChankan },
  { name: "四槓散了", seed: 100025, player: wildPlayer(100025), isTarget: isAbort("suukansanra") },
];

for (const { name, seed, player, isTarget } of CASES) {
  test(`${name}: そうした局がある対局もmjai往復と隠し情報の検査を通る`, async () => {
    const match = await playMatch(seed, [player, player, player, player], ["a", "b", "c", "d"]);
    assert.ok(match.rounds.map(resultOf).some(isTarget));
    checkRoundTrip(match, {});
    checkHiddenInfo(match, {});
  });
}

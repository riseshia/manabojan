import assert from "node:assert/strict";
import { test } from "node:test";
import { type Counts, checkHiddenInfo, checkRoundTrip } from "../checks.ts";
import { playMatch } from "../playMatch.ts";
import { wildPlayer } from "./wildPlayer.ts";

const MATCHES = 60;

/** シードの束ごとにファイルを分け、テストランナーに並列で回させる */
export function testRoundTrip(firstSeed: number): void {
  test(`mjaiに書き出して読んでも同じ局面で、隠し情報を変えても入力が同じ (シード ${firstSeed} から)`, async (t) => {
    const counts: Counts = {};
    for (let seed = firstSeed; seed < firstSeed + MATCHES; seed++) {
      const player = wildPlayer(seed);
      const match = await playMatch(seed, [player, player, player, player], ["a", "b", "c", "d"]);
      checkRoundTrip(match, counts);
      checkHiddenInfo(match, counts);
    }
    t.diagnostic(JSON.stringify(counts));
    for (const kind of ["ankan", "kakan", "minkan", "chi", "pon", "kyuushu", "tsumo", "ron", "2win", "exhaustive"]) {
      assert.ok((counts[kind] ?? 0) > 0, `${kind}が一度も出なかった`);
    }
  });
}

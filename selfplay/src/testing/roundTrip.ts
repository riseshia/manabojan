import assert from "node:assert/strict";
import { test } from "node:test";
import { type Counts, checkHiddenInfo, checkRoundTrip } from "../checks.ts";
import { playMatch } from "../playMatch.ts";
import { wildPlayer } from "./wildPlayer.ts";

const MATCHES = 60;

/** 시드 묶음마다 파일을 나눠 테스트 러너가 병렬로 돌리게 한다 */
export function testRoundTrip(firstSeed: number): void {
  test(`mjai로 내보냈다 읽어도 같은 국면이고, 숨은 정보를 바꿔도 입력이 같다 (시드 ${firstSeed}부터)`, async (t) => {
    const counts: Counts = {};
    for (let seed = firstSeed; seed < firstSeed + MATCHES; seed++) {
      const player = wildPlayer(seed);
      const match = await playMatch(seed, [player, player, player, player], ["a", "b", "c", "d"]);
      checkRoundTrip(match, counts);
      checkHiddenInfo(match, counts);
    }
    t.diagnostic(JSON.stringify(counts));
    for (const kind of ["ankan", "kakan", "minkan", "chi", "pon", "kyuushu", "tsumo", "ron", "2win", "exhaustive"]) {
      assert.ok((counts[kind] ?? 0) > 0, `${kind}이 한 번도 나오지 않았다`);
    }
  });
}

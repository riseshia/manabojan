import { core } from "@core";
import type { TileFace } from "@contract";
import { expect, test } from "vitest";
import { improvingKinds, shantenOf } from "./fastHand";
import { randomFrom } from "./rollout";

const kindOf = (face: TileFace) => "mpsz".indexOf(face[1]!) * 9 + Number(face[0]) - 1;

test("別に作ったシャンテンと有効牌がコアと一致する", () => {
  const random = randomFrom(7);
  for (let round = 0; round < 400; round++) {
    // 一色に寄った手も出るように、種類の幅を変えながら引く。
    const width = [34, 18, 9][round % 3]!;
    const wall = Array.from({ length: width * 4 }, (_, i): TileFace => `${(Math.floor(i / 4) % 9) + 1}${"mpsz"[Math.floor(i / 36)]}`);
    const concealed = Array.from({ length: 13 }, () => wall.splice(Math.floor(random() * wall.length), 1)[0]!);
    const counts = new Uint8Array(34);
    for (const tile of concealed) counts[kindOf(tile)]!++;
    const expected = core.shanten({ concealed, melds: [] }).min;
    expect([concealed.join(""), shantenOf(counts)]).toEqual([concealed.join(""), expected]);
    if (expected > 0) {
      const { tiles } = core.ukeire({ concealed, melds: [] }, new Array<number>(34).fill(0));
      expect(improvingKinds(counts, expected)).toEqual(tiles.map(({ kind }) => kind));
    }
  }
});

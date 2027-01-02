import { expect, test } from "vitest";
import type { PlayerView } from "@contract";
import { dangerOf } from "./danger";
import { isOpen, riichiReadsOf } from "./ryanmen";
import { sightOf } from "./sight";
import fiveSou from "./testing/fiveSou.json";
import { positionView } from "./testing/position";
import { roundViews } from "./testing/rounds";

const nameOf = (waits: readonly number[]) => waits.map((kind) => (kind % 9) + 1).join("") + "mps"[Math.floor(waits[0]! / 9)];

test("残った両面を、手で数えた答えと同じに数える", () => {
  const [read, ...others] = riichiReadsOf(sightOf(fiveSou as unknown as PlayerView));
  expect(others).toEqual([]);
  expect(read!.lines).toHaveLength(18);
  expect(read!.lines.filter(isOpen).map(({ waits }) => nameOf(waits))).toEqual(["47m", "25s", "36s", "47s", "58s", "69s"]);
  const blocksOf = (name: string) => read!.lines.find(({ waits }) => nameOf(waits) === name)!.blocks.map(({ kind, by }) => `${(kind % 9) + 1} ${by}`);
  expect(blocksOf("14p")).toEqual(["1 own", "4 passed"]);
  expect(blocksOf("25p")).toEqual(["2 passed", "5 own"]);
  expect(blocksOf("14s")).toEqual(["1 own"]);
});

test("真ん中の牌が四枚とも見えていれば、両面は残らない", () => {
  const view = positionView({ rivers: ["3m3m", "9p9p*", "3m3m", ""], hand: "24688p447s14567z3s", me: "北", dora: "9s", drawn: "3s" });
  const read = riichiReadsOf(sightOf(view))[0]!;
  const lines = Object.fromEntries(read.lines.map(({ waits, blocks }) => [nameOf(waits), blocks]));
  expect(lines["25m"]).toEqual([{ kind: 2, by: "gone" }]);
  expect(lines["47m"]).toEqual([]);
});

test("牌ごとの危険と、残った両面が食い違わない", () => {
  let seen = 0;
  for (const view of [fiveSou as unknown as PlayerView, ...[51, 52, 53, 54].flatMap((seed) => roundViews(seed))]) {
    const sight = sightOf(view);
    for (const { player, lines } of riichiReadsOf(sight)) for (let kind = 0; kind < 27; kind++) {
      const open = dangerOf(sight, player, kind).shapes.filter(({ shape, combinations }) => shape === "ryanmen" && combinations > 0).map(({ waits }) => nameOf([...waits].sort((a, b) => a - b)));
      expect(open.sort()).toEqual(lines.filter((line) => isOpen(line) && line.waits.includes(kind)).map(({ waits }) => nameOf(waits)).sort());
      seen++;
    }
  }
  expect(seen).toBeGreaterThan(100);
});

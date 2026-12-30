import type { Action } from "@contract";
import { expect, it, vi } from "vitest";
import { newGame } from "./game";

function dealWithSeed(start: number) {
  let seed = start;
  const random = vi
    .spyOn(Math, "random")
    .mockReturnValueOnce(0)
    .mockImplementation(() => ((seed = Math.imul(seed, 1664525) + 1013904223) >>> 0) / 2 ** 32);
  try {
    return newGame();
  } finally {
    random.mockRestore();
  }
}

function playTsumogiri(start: number) {
  let game = dealWithSeed(start);
  for (let step = 0; !game.result && step < 200; step++) {
    const { view, scene } = game;
    expect(scene.wall.length).toBe(view.wallCount + 14);
    for (const seat of [scene.seats.right, scene.seats.across, scene.seats.left]) {
      expect(seat.hand.every((t) => t.face === null)).toBe(true);
    }
    const action = view.legalActions.find(
      (a) => a.type === "pass" || (a.type === "discard" && a.tsumogiri && !a.riichi),
    );
    game = game.play(action);
  }
  return game;
}

// 特定のシードに頼ると、CPUの打ち方を変えるたびに局の結末が変わって壊れる
it("reveals only eligible hands after ron, tsumo and exhaustive draw", () => {
  const missing = new Set(["ron", "tsumo", "exhaustive"]);
  for (let seed = 1; missing.size > 0 && seed <= 500; seed++) {
    const game = playTsumogiri(seed);
    const outcome = game.result!.outcome;
    const ending = outcome.type === "win" ? (outcome.wins[0]!.from === null ? "tsumo" : "ron") : outcome.type;
    if (!missing.delete(ending)) continue;
    const { right, across, left } = game.scene.seats;
    for (const [index, seat] of [right, across, left].entries()) {
      const isRevealed =
        outcome.type === "win"
          ? outcome.wins.some((w) => w.winner === index + 1)
          : outcome.type === "exhaustive" && outcome.tenpai[index + 1];
      expect(seat.hand.every((t) => t.face !== null)).toBe(isRevealed);
    }
  }
  expect([...missing]).toEqual([]);
}, 30_000);

it.each([0, 1, 2, 3])("plays seat %i through settlement with distinct tile identities", (me) => {
  const random = vi.spyOn(Math, "random").mockReturnValueOnce((me + 0.5) / 4);
  let seed = 71;
  random.mockImplementation(() => ((seed = Math.imul(seed, 1664525) + 1013904223) >>> 0) / 2 ** 32);
  try {
    let game = newGame();
    expect(game.view.me).toBe(me);
    expect(game.scene.seats.me.wind).toBe("東南西北"[me]);
    expect(game.scene.wall[0]?.side).toBe(["right", "me", "left", "across"][me]);
    for (let step = 0; step < 200 && !game.result; step++) {
      const { view, scene } = game;
      const a =
        view.legalActions.find((a) => a.type === "chi" || a.type === "pon") ??
        view.legalActions.find((a) => a.type === "pass" || (a.type === "discard" && !a.riichi));
      const selected =
        a?.type === "discard" && !a.tsumogiri
          ? scene.seats.me.hand.findLast((t) => t.face === a.tile)
          : undefined;
      game = game.play(a, selected?.key);
      const seats = Object.values(game.scene.seats);
      const all = [
        ...game.scene.wall,
        ...seats.flatMap((s) => [
          ...s.hand,
          ...(s.drawn ? [s.drawn] : []),
          ...s.river,
          ...s.melds.flatMap((m) => m.tiles),
        ]),
      ];
      expect(new Set(all.map((t) => t.key)).size).toBe(all.length);
      if (selected) {
        const next = game.scene.seats.me;
        expect(next.river.at(-1)?.key).toBe(selected.key);
        for (const t of [...scene.seats.me.hand, ...(scene.seats.me.drawn ? [scene.seats.me.drawn] : [])]) {
          if (t !== selected) expect(next.hand).toContainEqual(t);
        }
      }
      if (a?.type === "chi" || a?.type === "pon") {
        const source = Object.values(scene.seats).find((s) => s.isTurn)!;
        const called = game.scene.seats.me.melds.at(-1)!.tiles.find((t) => t.sideways)!;
        expect(called.key).toBe(source.river.at(-1)!.key);
      }
    }
    expect(game.result).not.toBeNull();
    expect(game.scene.seats.me.score).toBe(game.result!.scores[me]);
  } finally {
    random.mockRestore();
  }
});

it("keeps the draw key for tsumogiri and transfers the next wall tile to the CPU", () => {
  vi.spyOn(Math, "random").mockReturnValueOnce(0);
  const game = newGame();
  vi.restoreAllMocks();
  const next = game.play(game.view.legalActions.find((a) => a.type === "discard" && a.tsumogiri));
  expect(next.scene.seats.me.river[0]?.key).toBe(game.scene.seats.me.drawn?.key);
  expect(next.scene.seats.right.drawn?.key).toBe(game.scene.wall[0]?.key);
});

it("moves a discard into a chi and leaves a separate river marker", () => {
  let game = dealWithSeed(1);
  let action: Action | undefined;
  for (let seed = 1; !action && seed <= 500; seed++) {
    const start = dealWithSeed(seed);
    game = start.play(start.view.legalActions.find((a) => a.type === "discard" && a.tsumogiri && !a.riichi));
    for (let i = 0; i < 3 && game.view.decisionId === null && !game.result; i++) game = game.play();
    action = game.view.legalActions.find((a) => a.type === "chi");
  }
  expect(action).toBeDefined();
  const before = game.scene.seats;
  const after = game.play(action).scene.seats;
  const called = before.left.river.at(-1)!;
  expect(after.left.river.at(-1)?.key).not.toBe(called.key);
  const meld = after.me.melds[0]!;
  expect(meld.tiles.find((t) => t.sideways)?.key).toBe(called.key);
  expect(
    meld.tiles
      .filter((t) => !t.sideways)
      .every((t) => before.me.hand.some((h) => h.key === t.key && h.face === t.face)),
  ).toBe(true);
});

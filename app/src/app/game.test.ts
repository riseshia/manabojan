import type { Action } from "@contract";
import { expect, it, vi } from "vitest";
import { newGame } from "./game";
import { FIRST_ROUND } from "../match/match";
import { simpleAnswers, step as advance } from "./testing/step";
import type { TableScene } from "../table/types";
import { openHands, sceneOf, SIDES } from "./scene";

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
    game = advance(game, action);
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
    expect(game.scene.seats.me.wind).toBe(me);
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
      game = advance(game, a, selected?.key);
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
        // 鳴かれた牌は副露へ移り、河には印だけが残る
        if (!next.river.at(-1)!.isCalled) expect(next.river.at(-1)!.key).toBe(selected.key);
        for (const t of [...scene.seats.me.hand, ...(scene.seats.me.drawn ? [scene.seats.me.drawn] : [])]) {
          if (t !== selected) expect(next.hand).toContainEqual(t);
        }
      }
      // ほかの人のロンやポンが優先されると、鳴きは通らない
      if ((a?.type === "chi" || a?.type === "pon") && game.scene.seats.me.melds.length > scene.seats.me.melds.length) {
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
  const next = advance(game, game.view.legalActions.find((a) => a.type === "discard" && a.tsumogiri));
  expect(next.scene.seats.me.river[0]?.key).toBe(game.scene.seats.me.drawn?.key);
  expect(next.scene.seats.right.drawn?.key).toBe(game.scene.wall[0]?.key);
});

it("moves a discard into a chi and leaves a separate river marker", () => {
  let game = dealWithSeed(1);
  let action: Action | undefined;
  for (let seed = 1; !action && seed <= 500; seed++) {
    const start = dealWithSeed(seed);
    game = advance(start, start.view.legalActions.find((a) => a.type === "discard" && a.tsumogiri && !a.riichi));
    for (let i = 0; i < 3 && game.view.decisionId === null && !game.result; i++) game = advance(game);
    action = game.view.legalActions.find((a) => a.type === "chi");
  }
  expect(action).toBeDefined();
  const before = game.scene.seats;
  const after = advance(game, action).scene.seats;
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

it("相手の手を開くと3人の手牌がすべて表になり、枚数、牌の位置、ほかの場は変わらない", () => {
  let game = dealWithSeed(3);
  for (let step = 0; !game.result && step < 200; step++) {
    if (game.view.decisionId !== null) {
      const { seats, ...table } = openHands(game.scene, game.view.me, game.handsNow());
      expect(table).toEqual({ ...table, wall: game.scene.wall });
      expect(seats.me).toEqual(game.scene.seats.me);
      for (const side of ["right", "across", "left"] as const) {
        const closed = game.scene.seats[side];
        expect(seats[side].hand.every(({ face }) => face !== null)).toBe(true);
        expect({ ...seats[side], hand: seats[side].hand.map(({ key }) => key) }).toEqual({ ...closed, hand: closed.hand.map(({ key }) => key) });
      }
      const across = game.handsNow()[(game.view.me + 2) % 4]!;
      expect(seats.across.hand.map(({ face }) => face)).toEqual(across);
    }
    game = advance(game, game.view.legalActions.find((a) => a.type === "pass" || (a.type === "discard" && a.tsumogiri && !a.riichi)));
  }
});

function repeatedKeys({ seats, wall }: TableScene) {
  const tiles = Object.values(seats).flatMap((s) => [...s.hand, ...(s.drawn ? [s.drawn] : []), ...s.river, ...s.melds.flatMap((m) => m.tiles)]);
  const keys = [...wall, ...tiles].map(({ key }) => key);
  return keys.filter((key, i) => keys.indexOf(key) !== i);
}

it("続けて打っても、牌のkeyは重ならず、河はviewと同じで、鳴かれた牌の実物は捨てた人の所から副露へ移る", () => {
  const calls = new Set<string>();
  const wallKeys = Array.from({ length: 136 }, (_, i) => `tile-${i}`);
  for (let seed = 1; seed <= 120; seed++) {
    let game = dealWithSeed(seed);
    const isCaller = seed % 2 === 0;
    for (let step = 0; !game.result && step < 200; step++) {
      const { view, scene: before } = game;
      const action =
        (isCaller && ["minkan", "pon", "chi"].map((type) => view.legalActions.find((a) => a.type === type)).find(Boolean)) ||
        view.legalActions.find((a) => a.type === "pass" || (a.type === "discard" && !a.riichi && a.tsumogiri === (step % 3 > 0))) ||
        view.legalActions.find((a) => a.type === "discard" && !a.riichi);
      game = advance(game, action);
      const { seats } = game.scene;
      const place = `seed ${seed}, step ${step}`;
      const replayed = sceneOf(game.view, undefined, {}, { keys: wallKeys });
      expect(repeatedKeys(game.scene), place).toEqual([]);
      expect(repeatedKeys(replayed), place).toEqual([]);
      for (const [offset, side] of SIDES.entries()) {
        const { river, melds } = game.view.players[(game.view.me + offset) % 4]!;
        expect(seats[side].river.map((t) => [t.face, t.isCalled]), place).toEqual(river.map((r) => [r.tile, r.calledBy !== null]));
        const meld = melds.at(-1);
        if (melds.length === before.seats[side].melds.length || !meld || meld.from === null) continue;
        const from = SIDES[(meld.from - game.view.me + 4) % 4]!;
        const { hand, drawn, river: discards } = before.seats[from];
        const source = [...hand, drawn, discards.length === seats[from].river.length ? discards.at(-1) : null].map((t) => t?.key);
        expect(source, place).toContain(seats[side].melds.at(-1)!.tiles.find((t) => t.sideways)!.key);
        calls.add(`${meld.type} ${side} ${from}`);
      }
    }
  }
  const pairs = SIDES.flatMap((side) => SIDES.filter((from) => from !== side).map((from) => `pon ${side} ${from}`));
  const chis = SIDES.map((side, i) => `chi ${side} ${SIDES[(i + 3) % 4]}`);
  expect([...pairs, ...chis].filter((call) => !calls.has(call))).toEqual([]);
  expect([...calls].some((call) => call.startsWith("minkan"))).toBe(true);
}, 60_000);

it("CPUに渡すのはその席から見えるものだけで、答えはまとめて進む", () => {
  let game = newGame(undefined, 0);
  for (let turn = 0; !game.result && turn < 300; turn++) {
    const { asked, opponents, view } = game;
    expect(asked.length > 0).toBe(view.decisionId === null);
    for (const { character, view: seen } of asked) {
      expect(opponents![seen.me]!.id).toBe(character);
      expect(seen.legalActions.length).toBeGreaterThan(0);
      expect(seen.opponentStyles.filter((style) => style !== null)).toEqual(["hidden", "hidden", "hidden"]);
      expect(Object.keys(seen).sort()).toEqual(Object.keys(view).sort());
    }
    game = asked.length > 0 ? game.advance(simpleAnswers(game)) : game.play(view.legalActions.find(({ type }) => type === "pass") ?? view.legalActions.findLast((a) => a.type === "discard" && !a.riichi)!);
  }
  expect(game.result).not.toBeNull();
});

it("三人の相手は重ならず、次の局でも同じ席に座る", () => {
  const { opponents } = newGame(undefined, 2);
  expect(opponents![2]).toBeNull();
  expect(new Set(opponents!.map((each) => each?.id)).size).toBe(4);
  expect(newGame({ ...FIRST_ROUND, roundNumber: 2 }, 2, opponents).opponents).toBe(opponents);
});

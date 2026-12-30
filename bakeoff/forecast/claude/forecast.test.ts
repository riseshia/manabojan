import assert from "node:assert/strict";
import { test } from "node:test";
import { core } from "../../claude/index.ts";
import { createRandom, randomInt, shuffle } from "../../claude/testing/random.ts";
import { FULL_SET, countKinds, removeTiles } from "../../claude/tiles.ts";
import { viewFor } from "../../claude/view.ts";
import type { Meld, RoundSetup } from "../../contract/types.ts";
import { inputOf } from "../../../selfplay/src/samples.ts";
import { boardOf } from "./board.ts";
import { acceptanceOf, shantenOf } from "./hand.ts";
import { predict } from "./index.ts";

const random = createRandom(7);
/** 親が最初の手番で暗槓できるように積む。ランダムではほぼ出ない */
const QUAD = ["1z", "1z", "1z", "1z"];

function setupOf(dealt: string[] = []): RoundSetup {
  return { wall: [...dealt, ...shuffle(random, removeTiles(FULL_SET, dealt))], roundWind: 0, roundNumber: 1, honba: 0, deposits: 0, scores: [25000, 25000, 25000, 25000] };
}

/** 一色に寄せてテンパイに近い手も出るようにする */
function randomHand(size: number): string[] {
  const pool = random() < 0.5 ? FULL_SET : FULL_SET.filter((tile) => tile.endsWith("m") || tile.endsWith("z"));
  return shuffle(random, pool).slice(0, size);
}

test("シャンテンと有効牌がコアと一致する", () => {
  for (let trial = 0; trial < 3000; trial++) {
    const meldCount = randomInt(random, 4);
    const concealed = randomHand(13 - meldCount * 3);
    const melds: Meld[] = Array.from({ length: meldCount }, () => ({ type: "chi", tiles: ["1s", "2s", "3s"], calledTile: "1s", from: 0, seq: null }));
    const counts = countKinds(concealed);
    const unseen = countKinds([...concealed, ...melds.flatMap(({ tiles }) => tiles)]).map((count) => Math.max(0, 4 - count));
    const expected = core.ukeire({ concealed, melds }, new Array<number>(34).fill(0));
    const actual = acceptanceOf(counts, meldCount, unseen);
    assert.equal(shantenOf(counts, meldCount), expected.shanten);
    assert.deepEqual(actual, { shanten: expected.shanten, kinds: expected.tiles.map(({ kind }) => kind), total: expected.total });
  }
});

test("ランダムに打った局のすべての合法行動で確率と打点が範囲内にある", async () => {
  const types = new Set<string>();
  for (let trial = 0; trial < 20; trial++) {
    let { state } = core.createRound(setupOf(QUAD));
    while (!core.resultOf(state)) {
      const { player, legal } = core.pendingDecisions(state)[0]!;
      const input = inputOf(viewFor(state, player));
      const predictions = await predict(legal.map((action) => ({ input, action })));
      predictions.forEach(({ win, dealIn, points }, index) => {
        const { type } = legal[index]!;
        types.add(type);
        assert.ok(win >= 0 && dealIn >= 0 && win + dealIn <= 1 + 1e-9, `${type}: ${win}, ${dealIn}`);
        assert.ok(type === "kyuushu" ? points === 0 : points >= 300 && points < 100000, `${type}: ${points}`);
        if (type === "tsumo" || type === "ron") assert.equal(win, 1);
      });
      const calls = legal.filter(({ type }) => type !== "discard" && type !== "pass" && type !== "kyuushu");
      const action = calls.length > 0 && random() < 0.5 ? calls[randomInt(random, calls.length)]! : legal[randomInt(random, legal.length)]!;
      state = core.applyAction(state, player, action).state;
    }
  }
  for (const type of ["discard", "pass", "pon", "chi", "minkan", "ankan", "kakan"]) assert.ok(types.has(type), `${type}が出なかった`);
});

test("同じ局面を別にコピーして入れても、入力を変えなくても同じ予測になる", async () => {
  const { state } = core.createRound(setupOf());
  const { player, legal } = core.pendingDecisions(state)[0]!;
  const input = inputOf(viewFor(state, player));
  const before = structuredClone(input);
  const together = await predict(legal.map((action) => ({ input, action })));
  const apart = await predict(legal.map((action) => ({ input: structuredClone(input), action })));
  assert.deepEqual(together, apart);
  assert.deepEqual(input, before);
});

test("リーチした相手が切った牌はロンされない牌と読む", () => {
  const { state } = core.createRound(setupOf());
  const input = inputOf(viewFor(state, 0));
  const river = [{ tile: "0p", seq: 0, tsumogiri: false, riichi: true, calledBy: null }];
  const accepted = { river, melds: [], riichi: { status: "accepted" as const, double: true, ippatsu: true } };
  const passed = { river: [{ tile: "9s", seq: 1, tsumogiri: true, riichi: false, calledBy: null }], melds: [], riichi: { status: "none" as const, double: false, ippatsu: false } };
  const { opponents } = boardOf({ ...input, players: [input.players[0], accepted, passed, input.players[3]] });
  assert.equal(opponents[0]!.isSafe[13], true);
  assert.equal(opponents[0]!.isSafe[26], true);
  assert.equal(opponents[1]!.isSafe[13], false);
});

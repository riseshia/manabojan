import { expect, test } from "vitest";
import type { Action, TileFace } from "@contract";
import { hasChoice, isDiscardForced } from "./choice";
import { roundViews } from "../advisor/testing/rounds";
import { comparedWith, rankOf } from "./ranking";
import { studiesOf } from "./study";

const discard = (tile: TileFace, tsumogiri = false): Action => ({ type: "discard", tile, tsumogiri, riichi: false });
const TSUMOGIRI = discard("5m", true);

test("リーチのあとの、引いた牌を切るだけの番には選ぶことがなく、次の局の最初の番にはある", () => {
  expect(hasChoice([TSUMOGIRI])).toBe(false);
  // 同じ牌なら、手から切ってもツモ切りでも同じ
  expect(hasChoice([TSUMOGIRI, discard("5m")])).toBe(false);
  expect(hasChoice([])).toBe(false);
  const [first] = roundViews(31);
  expect(hasChoice(first!.legalActions)).toBe(true);
  expect(isDiscardForced(first!.legalActions)).toBe(false);
});

test("リーチのあとでも、ツモ、カン、ロンを決める番は残る", () => {
  for (const action of [{ type: "tsumo" }, { type: "ankan", kind: 4 }] satisfies Action[]) {
    expect([hasChoice([TSUMOGIRI, action]), isDiscardForced([TSUMOGIRI, action])]).toEqual([true, true]);
  }
  expect([hasChoice([{ type: "ron" }, { type: "pass" }]), isDiscardForced([{ type: "ron" }, { type: "pass" }])]).toEqual([true, false]);
  expect(isDiscardForced([TSUMOGIRI, discard("1z")])).toBe(false);
});

test("リーチのあとにツモできる番では、引いた牌を切るのとは比べない", () => {
  const base = roundViews(31)[0]!;
  const view = {
    ...base,
    hand: { concealed: ["1p", "2p", "3p", "4p", "5p", "6p", "7s", "8s", "9s", "9m", "9m", "2m", "3m"] as TileFace[], melds: [] },
    drawn: { tile: "4m" as TileFace, from: "wall" as const },
    players: base.players.map((player, i) => (i === base.me ? { ...player, riichi: { status: "accepted" as const, double: false, ippatsu: false } } : player)) as typeof base.players,
    legalActions: [discard("4m", true), { type: "tsumo" }] satisfies Action[],
  };
  const study = studiesOf(view)!.ko;
  const tsumo = study.advice.candidates.find(({ steps: [first] }) => first.type === "tsumo")!;
  expect(rankOf(study, tsumo.id)).toBe(1);
  expect(comparedWith(study, tsumo)).toEqual([tsumo]);
});

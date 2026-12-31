import { expect, it } from "vitest";
import { type Kept, recall } from "./kept";

const view = { decisionId: 7 };
const kept: Kept<string, { isBasisOpen: boolean }> = { turn: view, isChoosingRiichi: false, selected: null, viewed: "3m", pinned: null, card: { isBasisOpen: true } };

it("閉じて開くと、同じ候補と根拠に戻る", () => {
  expect(recall(kept, { turn: view, isChoosingRiichi: false, selected: null })).toMatchObject({ viewed: "3m", card: { isBasisOpen: true } });
});

it("番が変わると忘れる", () => {
  expect(recall(kept, { turn: { decisionId: 7 }, isChoosingRiichi: false, selected: null })).toBeNull();
});

it("振り返りで隣の番へ動いて戻っても、忘れたままにする", () => {
  const round = {};
  const first = { round, index: 0 };
  expect(recall({ ...kept, turn: first }, { turn: first, isChoosingRiichi: false, selected: null })).not.toBeNull();
  expect(recall({ ...kept, turn: first }, { turn: { round, index: 0 }, isChoosingRiichi: false, selected: null })).toBeNull();
});

it("閉じている間に牌を選び直すか、リーチの牌選びに移ると、そちらから見せる", () => {
  expect(recall(kept, { turn: view, isChoosingRiichi: false, selected: "k1" })).toBeNull();
  expect(recall(kept, { turn: view, isChoosingRiichi: true, selected: null })).toBeNull();
});

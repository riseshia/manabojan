import { describe, expect, it } from "vitest";
import { runBulk } from "./testing/bulk.ts";

const TIMEOUT = 30_000;

// シードを広げた大量検査は testing/bulk.ts を直接実行する。
describe("ランダム進行", () => {
  it("全局が終了し、牌と点数が保存される", { timeout: TIMEOUT }, () => {
    runBulk("cpu", 0, 100);
    runBulk("play", 0, 200);
  });

  it("イベントだけで復元できる", { timeout: TIMEOUT }, () => {
    runBulk("replay", 0, 20);
  });

  it("入力を変えず、応答順で結果が変わらない", { timeout: TIMEOUT }, () => {
    expect(runBulk("purity", 0, 20).responseOrders).toBeGreaterThan(0);
  });

  it("隠し情報が視点に漏れない", { timeout: TIMEOUT }, () => {
    expect(runBulk("hidden", 0, 50).hiddenHands).toBeGreaterThan(0);
  });
});

describe("majiang-core との照合", () => {
  it("シャンテン、有効牌、待ちが一致する", { timeout: TIMEOUT }, () => {
    runBulk("shanten", 0, 5000);
  });

  it("役、符、点数が一致し、内訳の合計が合う", { timeout: TIMEOUT }, () => {
    runBulk("win", 0, 10000);
  });
});

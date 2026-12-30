import { describe, expect, it } from "vitest";
import { runBulk } from "./testing/bulk.ts";

const TIMEOUT = 30_000;

// 시드를 넓힌 대량 검사는 testing/bulk.ts를 직접 실행한다.
describe("무작위 진행", () => {
  it("모든 국이 끝나고 패와 점수가 보존된다", { timeout: TIMEOUT }, () => {
    runBulk("cpu", 0, 100);
    runBulk("play", 0, 200);
  });

  it("이벤트만으로 복원된다", { timeout: TIMEOUT }, () => {
    runBulk("replay", 0, 20);
  });

  it("입력을 바꾸지 않고, 응답 순서가 결과를 바꾸지 않는다", { timeout: TIMEOUT }, () => {
    expect(runBulk("purity", 0, 20).responseOrders).toBeGreaterThan(0);
  });

  it("숨은 정보가 시야에 새지 않는다", { timeout: TIMEOUT }, () => {
    expect(runBulk("hidden", 0, 50).hiddenHands).toBeGreaterThan(0);
  });
});

describe("majiang-core 대조", () => {
  it("샹텐, 유효패, 대기가 같다", { timeout: TIMEOUT }, () => {
    runBulk("shanten", 0, 5000);
  });

  it("역, 부, 점수가 같고 내역의 합이 맞는다", { timeout: TIMEOUT }, () => {
    runBulk("win", 0, 10000);
  });
});

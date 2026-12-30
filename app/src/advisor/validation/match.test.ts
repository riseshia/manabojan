import { expect, test, vi } from "vitest";
import { advise } from "../index";
import { roundViews } from "../testing/rounds";
import { recommend } from "./match";

vi.setConfig({ testTimeout: 120_000 });

test("대국 검증은 advise의 1위대로 둔다", () => {
  for (const view of [21, 22, 23].flatMap(roundViews).filter((_, index) => index % 4 === 0)) {
    const { candidates, ranking } = advise(view)!;
    expect(recommend(view).action).toEqual(candidates.find(({ id }) => id === ranking[0]!.candidateId)!.steps[0]);
  }
});

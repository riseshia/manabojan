import { expect, test, vi } from "vitest";
import { advise } from "../index";
import { roundViews } from "../testing/rounds";
import { recommend } from "./match";

vi.setConfig({ testTimeout: 120_000 });

test("対局の検証は、adviseの1位のとおりに打つ", () => {
  for (const view of [21, 22, 23].flatMap(roundViews).filter((_, index) => index % 4 === 0)) {
    const { candidates, ranking } = advise(view)!;
    expect(recommend(view).action).toEqual(candidates.find(({ id }) => id === ranking[0]!.candidateId)!.steps[0]);
  }
});

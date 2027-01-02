import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, expect, it, vi } from "vitest";
import type { PlayerView } from "@contract";
import { advise, rangeOf, shownWin, type Advice, type Candidate } from "../advisor";
import { EXAMPLES } from "../advisor/testing/examples";
import { roundViews } from "../advisor/testing/rounds";
import scenes from "../advisor/testing/studyScenes.json";
import { explain, explainGuide, UNNAMED } from "../explain";
import { LangProvider } from "../i18n/LangProvider";
import { ko } from "../i18n/text/ko";
import { Basis } from "./Basis";
import { comparedWith } from "./ranking";
import type { Study } from "./study";

afterEach(() => vi.unstubAllGlobals());

const advices = [...Object.values(EXAMPLES), ...(Object.values(scenes) as unknown as PlayerView[]), ...roundViews(37).filter((_, index) => index % 4 === 3)].map((view) => advise(view)!);
const studyOf = (advice: Advice): Study => ({ advice, explanation: explain(advice, "ko"), guide: explainGuide(advice, "ko"), opponents: UNNAMED });

/** 候補ごとの、期待点数の欄のHTML */
function cellsOf(study: Study, shown: Candidate): string[] {
  vi.stubGlobal("localStorage", { getItem: () => "ko" });
  const html = renderToStaticMarkup(<LangProvider><Basis study={study} shown={shown} /></LangProvider>);
  const column = html.split('<th scope="col">').findIndex((each) => each.includes("기대 점수"));
  return column < 0 ? [] : html.split("<tbody>").slice(1).map((each) => each.split("<td>")[column]!);
}

it("候補ごとに、自分の点数の範囲と山を出し、分布がない候補には出さない", () => {
  let [drawn, empty, rough] = [0, 0, 0];
  for (const advice of advices) {
    const study = studyOf(advice);
    for (const shown of advice.candidates) {
      const cells = cellsOf(study, shown);
      if (cells.length === 0) continue;
      const list = comparedWith(study, shown);
      expect(cells).toHaveLength(list.length);
      for (const [i, { plan, forecast: { spread, win } }] of list.entries()) {
        const isDrawn = plan !== "fold" && spread !== null && shownWin(win) > 0;
        expect(cells[i]!.includes("<svg")).toBe(isDrawn);
        if (!isDrawn) { empty += 1; continue; }
        drawn += 1;
        expect(cells[i]!.replace(/<[^>]+>/g, "")).toContain(ko.answer.pointRange(...rangeOf(spread)));
        expect(cells[i]!.includes("어림")).toBe(spread.isRough);
        rough += Number(spread.isRough);
      }
    }
  }
  expect(Math.min(drawn, empty, rough)).toBeGreaterThan(0);
});

it("並んだ山は縦の尺がそろい、同じ分布なら同じ形になる", () => {
  const study = studyOf(advices.find(({ candidates }) => candidates.every(({ forecast }) => forecast.spread))!);
  const [shown] = study.advice.candidates;
  const ownOf = (cell: string) => /class="hillOwn" d="([^"]*)"/.exec(cell)![1];
  const same = shown!.forecast.spread;
  const candidates = study.advice.candidates.map((each) => ({ ...each, plan: shown!.plan, forecast: { ...each.forecast, win: shown!.forecast.win, spread: same } }));
  const cells = cellsOf({ ...study, advice: { ...study.advice, candidates } }, candidates[0]!);
  expect(cells.length).toBeGreaterThan(1);
  expect(new Set(cells.map(ownOf)).size).toBe(1);
});

import { renderToStaticMarkup } from "react-dom/server";
import { expect, it } from "vitest";
import type { Action } from "@contract";
import { Actions } from "./Actions";

const ignore = () => {};
const labelsOf = (legal: Action[]) => {
  const html = renderToStaticMarkup(
    <Actions legal={legal} isChoosingRiichi={false} isFuriten={false} onRiichi={ignore} onCancel={ignore} onSubmit={ignore} onHover={ignore} onHold={ignore} />,
  );
  return [...html.matchAll(/<button[^>]*?(?:aria-label="([^"]*)")?>(.*?)<\/button>/g)].map(([, name, content]) => name ?? content!.replace(/<[^>]*>/g, ""));
};

it("offers every way to call at once, so that a choice is visible before pressing", () => {
  expect(labelsOf([
    { type: "chi", use: ["3m", "4m"] },
    { type: "chi", use: ["4m", "0m"] },
    { type: "chi", use: ["4m", "5m"] },
    { type: "pon", use: ["6m", "6m"] },
    { type: "pass" },
  ])).toEqual(["3萬と4萬でチー", "4萬と赤5萬でチー", "4萬と5萬でチー", "ポン", "スルー"]);
  expect(labelsOf([{ type: "ankan", kind: 0 }, { type: "kakan", tile: "0p" }])).toEqual(["1萬でカン", "赤5筒でカン"]);
});

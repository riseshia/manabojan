import { renderToStaticMarkup } from "react-dom/server";
import { expect, it } from "vitest";
import type { Action } from "@contract";
import { Actions } from "./Actions";

const ignore = () => {};
const labelsOf = (legal: Action[], isChoosingRiichi = false) => {
  const html = renderToStaticMarkup(
    <Actions
      legal={legal} isChoosingRiichi={isChoosingRiichi} isFuriten={false} isPreview={false} onDiscard={null}
      rankOf={() => null} isShown={() => false} onChoose={ignore} onCancel={ignore} onHover={ignore} onHold={ignore}
    />,
  );
  return [...html.matchAll(/<button([^>]*)>(.*?)<\/button>/g)].map(([, attributes, content]) => /aria-label="([^"]*)"/.exec(attributes!)?.[1] ?? content!.replace(/<[^>]*>/g, ""));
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

it("リーチの牌を選ぶ間は、取り消すボタンだけを出す", () => {
  const riichi: Action = { type: "discard", tile: "9s", tsumogiri: false, riichi: true };
  expect(labelsOf([riichi, { type: "ankan", kind: 0 }])).toEqual(["リーチ", "カン"]);
  expect(labelsOf([riichi, { type: "ankan", kind: 0 }], true)).toEqual(["キャンセル"]);
});

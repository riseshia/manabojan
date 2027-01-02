import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, expect, it, vi } from "vitest";
import { LangProvider } from "../i18n/LangProvider";
import { ja } from "../i18n/text/ja";
import { ko } from "../i18n/text/ko";
import { QuitButton } from "./QuitButton";

afterEach(() => vi.unstubAllGlobals());

it.each([["ja", ja], ["ko", ko]] as const)("続きのある対局をやめるときだけ、再開できないと断る(%s)", (lang, text) => {
  vi.stubGlobal("localStorage", { getItem: () => lang });
  const menuOf = (isOpened: boolean, isUnfinished: boolean) =>
    renderToStaticMarkup(<LangProvider><QuitButton isOpened={isOpened} isUnfinished={isUnfinished} onQuit={() => {}} /></LangProvider>);
  expect(menuOf(false, true)).toContain(text.menu.quit);
  expect(menuOf(false, true)).toContain(text.menu.quitNote);
  expect(menuOf(false, false)).toContain(text.standings.toTitle);
  expect(menuOf(true, false)).toContain(text.history.toRounds);
  for (const isOpened of [true, false]) expect(menuOf(isOpened, false)).not.toContain(text.menu.quitNote);
});

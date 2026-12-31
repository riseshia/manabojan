import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, expect, it, vi } from "vitest";
import type { Action, PlayerView } from "@contract";
import { LangProvider } from "../i18n/LangProvider";
import type { Lang } from "../i18n/lang";
import { ReplayTurn } from "./ReplayTurn";

afterEach(() => vi.unstubAllGlobals());

const ignore = () => {};
const PON: Action = { type: "pon", use: ["2p", "2p"] };
const LOW: Action = { type: "chi", use: ["1p", "3p"] };
const HIGH: Action = { type: "chi", use: ["3p", "4p"] };
const PASS: Action = { type: "pass" };
const DISCARD: Action = { type: "discard", tile: "3m", tsumogiri: false, riichi: false };

/** 画面の文。牌の絵は、読み上げの名前で書く */
function textOf(lang: Lang, legalActions: Action[], action: Action, respondingTo: PlayerView["respondingTo"] = { from: 1, tile: "2p", kind: "discard", seq: 36 }) {
  vi.stubGlobal("localStorage", { getItem: () => lang });
  const view = { me: 2, legalActions, respondingTo } as PlayerView;
  const html = renderToStaticMarkup(<LangProvider><ReplayTurn view={view} names={["나", "하루", "소라", "렌"]} action={action} isShown={() => false} onHover={ignore} onPick={ignore} /></LangProvider>);
  return html.replace(/<rt>.*?<\/rt>/g, "").replace(/<i [^>]*aria-label="([^"]*)"[^>]*><\/i>/g, "[$1]").replace(/<[^>]+>/g, "");
}

it("だれのどの牌をどう鳴けたかと、自分の選択を出す", () => {
  expect(textOf("ko", [PON, LOW, HIGH, PASS], PASS)).toBe("렌의[2통]2통퐁치[1통][3통][3통][4통]내 선택:스루");
  expect(textOf("ja", [PON, LOW, HIGH, PASS], HIGH)).toBe("렌の[2筒]2筒ポンチー[1筒][3筒][3筒][4筒]あなたの選択：チー[3筒][4筒]");
  expect(textOf("ko", [PON, PASS], PON)).toBe("렌의[2통]2통퐁가능내 선택:퐁");
});

it("ロンと、自分の番のカンも出す", () => {
  expect(textOf("ko", [{ type: "ron" }, PASS], { type: "ron" })).toBe("렌의[2통]2통론가능내 선택:론");
  expect(textOf("ja", [{ type: "ankan", kind: 0 }, DISCARD], DISCARD, null)).toBe("あなたの番カン[1萬]できるあなたの選択：3萬切り");
});

it("牌を切るだけの番には出さない", () => {
  expect(textOf("ko", [DISCARD, { ...DISCARD, riichi: true }], DISCARD, null)).toBe("");
});

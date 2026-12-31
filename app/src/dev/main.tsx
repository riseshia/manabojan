import { Suspense } from "react";
import { createRoot } from "react-dom/client";
import { LangProvider } from "../i18n/LangProvider";
import { LANGS } from "../i18n/lang";
import { History } from "../history/History";
import { Match } from "../lobby/Lobby";
import { castFor, opponentsOf } from "../cpu/characters";
import { type Copied, historyMatches, openCopied, openPlayed, SCENE_NAMES, viewOf } from "./scenes";

const params = new URLSearchParams(location.search);
const name = params.get("scene");
const options = {
  isAnswerOn: params.has("answer") ? params.get("answer") === "1" : undefined,
  isBasisOpen: params.get("basis") === "1",
};
/** JSONは長いので、サーバーへ送らない#のあとに置く */
const copied = location.hash.length > 1 ? (JSON.parse(decodeURIComponent(location.hash.slice(1))) as Copied) : null;
window.addEventListener("hashchange", () => location.reload());

function Scene() {
  const view = name && viewOf(name);
  if (copied) return <Match mode={copied.mode ?? "east"} opened={openCopied(copied, options)} />;
  if (view) return <Match mode="east" opened={openCopied({ view, opponents: opponentsOf(castFor(view.me, () => 0)) }, options)} />;
  if (name === "result" || name === "replay") return <Match mode="east" opened={openPlayed(name, options)} />;
  if (name === "history" || name === "rounds") {
    const matches = historyMatches();
    return <History matches={matches} isRubyOn startedAt={name === "rounds" ? matches[0]!.startedAt : null} onMatch={() => {}} onReplay={() => {}} onBack={() => {}} />;
  }
  return <Index />;
}

function Index() {
  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        location.hash = encodeURIComponent(new FormData(event.currentTarget).get("json") as string);
      }}
    >
      <ul>{SCENE_NAMES.map((each) => <li key={each}><a href={`?scene=${each}`}>{each}</a></li>)}</ul>
      <p><textarea name="json" rows={12} cols={80} placeholder="対局中にCキーで写したJSON" /></p>
      <button>開く</button>
    </form>
  );
}

const lang = LANGS.find((each) => each === params.get("lang"));
createRoot(document.getElementById("root")!).render(<LangProvider initial={lang}><Suspense><Scene /></Suspense></LangProvider>);

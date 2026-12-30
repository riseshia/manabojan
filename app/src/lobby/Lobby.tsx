import { lazy, Suspense, useEffect, useLayoutEffect, useRef, useState } from "react";
import { tileImageUrl } from "../table3d/tileImages";
import { markCompact } from "../ui/device";
import { isSoundOn, setSoundOn, type SoundGroup, wakeSound } from "../audio/player";
import { LangPicker, LangProvider, useText } from "../i18n/LangProvider";
import "../ui/theme.css";
import "./lobby.css";

markCompact();

const gameModule = import("../app/App");
const Game = lazy(async () => ({ default: (await gameModule).App }));

function Match() {
  const container = useRef<HTMLDivElement>(null);
  const menu = useRef<HTMLDialogElement>(null);
  const settings = useRef<HTMLDialogElement>(null);
  const menuButton = useRef<HTMLButtonElement>(null);
  const [isMenuOpen, setMenuOpen] = useState(false);
  const [isRubyOn, setRubyOn] = useState(true);
  const [sounds, setSounds] = useState({ effects: isSoundOn("effects"), voice: isSoundOn("voice") });
  const { menu: say, settings: { title: settingsTitle } } = useText();

  useLayoutEffect(() => {
    const root = container.current!;
    return () => {
      // The table replaces its canvas after a lost context, so look it up now.
      const canvas = root.querySelector(".table3d canvas");
      // The table stops rendering on unmount but leaves context disposal to GC.
      if (canvas instanceof HTMLCanvasElement) {
        canvas.getContext("webgl2")?.getExtension("WEBGL_lose_context")?.loseContext();
      }
    };
  }, []);

  useEffect(() => {
    if (!isMenuOpen) return;
    // Clicking the backdrop moves focus out of the dialog, so its own handlers would miss keys.
    // Shift may have been pressed before the menu opened; the game still needs to see its release.
    function block(event: KeyboardEvent) {
      if (event.type === "keydown" || event.key !== "Shift") event.stopImmediatePropagation();
    }
    window.addEventListener("keydown", block, true);
    window.addEventListener("keyup", block, true);
    return () => {
      window.removeEventListener("keydown", block, true);
      window.removeEventListener("keyup", block, true);
    };
  }, [isMenuOpen]);

  function openMenu() {
    menu.current!.showModal();
    setMenuOpen(true);
  }

  function toggleSound(group: SoundGroup) {
    setSoundOn(group, !sounds[group]);
    setSounds({ ...sounds, [group]: !sounds[group] });
  }

  function openSettings() {
    menu.current!.close();
    settings.current!.showModal();
  }

  function onMenuClose() {
    setMenuOpen(false);
    // The dialog hands focus back to this button, where Enter and Space would reopen the menu.
    menuButton.current!.blur();
  }

  return (
    <div ref={container}>
      <Game isRubyOn={isRubyOn} settings={settings} onExit={() => history.back()} />
      <button ref={menuButton} className="matchMenu ui-button is-icon" aria-label={say.title} aria-haspopup="dialog" onClick={openMenu}>
        <svg viewBox="0 0 22 22" aria-hidden="true">
          <path d="M2 5H20 M2 11H20 M2 17H20" stroke="currentColor" strokeWidth="2" />
        </svg>
      </button>
      <dialog ref={menu} className="matchDialog ui ui-panel" aria-label={say.title} onClose={onMenuClose}>
        <button className="ui-button is-main" onClick={() => menu.current!.close()}>{say.resume}</button>
        <button className="ui-button" role="switch" aria-checked={isRubyOn} onClick={() => setRubyOn(!isRubyOn)}>
          {say.ruby(isRubyOn)}
        </button>
        <button className="ui-button" onClick={openSettings}>{settingsTitle}</button>
        {(["effects", "voice"] as const).map((group) => (
          <button key={group} className="ui-button" role="switch" aria-checked={sounds[group]} onClick={() => toggleSound(group)}>
            {say[group](sounds[group])}
          </button>
        ))}
        {/* 音声の規約で求められている表示 */}
        <p className="ui-sub" lang="ja">VOICEVOX:ずんだもん</p>
        <LangPicker />
        <button className="ui-button" onClick={() => history.back()}>{say.quit}</button>
        <p className="ui-sub">{say.quitNote}</p>
      </dialog>
    </div>
  );
}

export function Lobby() {
  const [isPlaying, setPlaying] = useState(false);

  useEffect(() => {
    // 指で長押しすると出るメニューは、長押しで見る解説のじゃまになる
    function block(event: MouseEvent) {
      if (matchMedia("(pointer: coarse)").matches || (event as PointerEvent).pointerType === "touch") event.preventDefault();
    }
    window.addEventListener("contextmenu", block);
    return () => window.removeEventListener("contextmenu", block);
  }, []);

  function start() {
    wakeSound();
    history.pushState(null, "");
    setPlaying(true);
  }

  useEffect(() => {
    function leave() {
      setPlaying(false);
    }
    function enter(event: KeyboardEvent) {
      if (event.key === "Enter" && !(event.target instanceof Element && event.target.closest(".langPicker")) && !event.repeat && !event.altKey && !event.metaKey && !event.ctrlKey) {
        event.preventDefault();
        start();
      }
    }
    if (isPlaying) window.addEventListener("popstate", leave);
    else window.addEventListener("keydown", enter);
    return () => {
      window.removeEventListener("popstate", leave);
      window.removeEventListener("keydown", enter);
    };
  }, [isPlaying]);

  return (
    <LangProvider>
      {isPlaying ? <Suspense fallback={null}><Match /></Suspense> : <Title onStart={start} />}
    </LangProvider>
  );
}

function Title({ onStart }: { onStart: () => void }) {
  const { menu } = useText();
  return (
    <main className="lobby">
      <div className="lobbyFelt">
        <div className="lobbyTiles" aria-hidden="true">
          {["6z", "1p", "7z"].map((face) => (
            <img key={face} src={tileImageUrl(face)} alt="" />
          ))}
        </div>
        <h1 lang="ja">学ぼうじゃん</h1>
        <button className="lobbyStart ui-button is-main" onClick={onStart}>{menu.start}</button>
        <LangPicker />
      </div>
    </main>
  );
}

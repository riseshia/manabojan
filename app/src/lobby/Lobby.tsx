import { lazy, Suspense, useEffect, useEffectEvent, useLayoutEffect, useRef, useState } from "react";
import type { Snapshot } from "../app/App";
import { areHandsSavedOpen, saveHandsOpen } from "../app/replayHands";
import { MATCH_MODES, type MatchMode } from "../match/match";
import { markCompact } from "../ui/device";
import { isSoundOn, setSoundOn, type SoundGroup, wakeSound } from "../audio/player";
import { LangPicker, LangProvider, useText } from "../i18n/LangProvider";
import { rich } from "../ui/ruby";
import "../ui/theme.css";
import titleUrl from "./title.svg";
import "./lobby.css";

markCompact();

const gameModule = import("../app/App");
const Game = lazy(async () => ({ default: (await gameModule).App }));

const COPIED_MS = 1600;
const SOURCE_URL = "https://github.com/riseshia/manabojan";
const MODE_KEY = "majang.match";
const savedMode = (): MatchMode => MATCH_MODES.find((mode) => mode === localStorage.getItem(MODE_KEY)) ?? "east";
const RUBY_KEY = "majang.ruby";
const isSavedRubyOn = () => localStorage.getItem(RUBY_KEY) !== "off";

function Match({ mode }: { mode: MatchMode }) {
  const container = useRef<HTMLDivElement>(null);
  const menu = useRef<HTMLDialogElement>(null);
  const menuButton = useRef<HTMLButtonElement>(null);
  const [isMenuOpen, setMenuOpen] = useState(false);
  const [isRubyOn, setRubyOn] = useState(isSavedRubyOn);
  const [areHandsOpen, setHandsOpen] = useState(areHandsSavedOpen);
  const [sounds, setSounds] = useState({ effects: isSoundOn("effects"), voice: isSoundOn("voice") });
  const snapshot = useRef<Snapshot>(null);
  const [copied, setCopied] = useState<{ isDone: boolean } | null>(null);
  const { menu: say } = useText();

  async function copySnapshot() {
    try {
      await navigator.clipboard.writeText(snapshot.current!.read());
      setCopied({ isDone: true });
    } catch {
      setCopied({ isDone: false });
    }
  }
  useEffect(() => {
    if (!copied) return;
    const timer = setTimeout(() => setCopied(null), COPIED_MS);
    return () => clearTimeout(timer);
  }, [copied]);
  const onKeyDown = useEffectEvent((event: KeyboardEvent) => {
    // 韓国語入力のままでも効くよう、文字ではなくキーの位置で見る
    if (event.code === "KeyC" && !event.repeat && !event.altKey && !event.ctrlKey && !event.metaKey) void copySnapshot();
  });
  useEffect(() => {
    const keydown = (event: KeyboardEvent) => onKeyDown(event);
    window.addEventListener("keydown", keydown);
    return () => window.removeEventListener("keydown", keydown);
  }, []);

  useLayoutEffect(() => {
    const root = container.current!;
    return () => {
      // 卓はコンテキストを失うとcanvasを作り直すので、ここで探す
      const canvas = root.querySelector(".table3d canvas");
      // 卓は外れると描画を止めるが、コンテキストの破棄はGCに任せている
      if (canvas instanceof HTMLCanvasElement) {
        canvas.getContext("webgl2")?.getExtension("WEBGL_lose_context")?.loseContext();
      }
    };
  }, []);

  useEffect(() => {
    if (!isMenuOpen) return;
    // 背景を押すとフォーカスが窓の外へ出て、窓のリスナーではキーを受け取れない
    function block(event: KeyboardEvent) {
      event.stopImmediatePropagation();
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

  function toggleRuby() {
    localStorage.setItem(RUBY_KEY, isRubyOn ? "off" : "on");
    setRubyOn(!isRubyOn);
  }

  function toggleHands() {
    saveHandsOpen(!areHandsOpen);
    setHandsOpen(!areHandsOpen);
  }

  function toggleSound(group: SoundGroup) {
    setSoundOn(group, !sounds[group]);
    setSounds({ ...sounds, [group]: !sounds[group] });
  }

  function onMenuClose() {
    setMenuOpen(false);
    // 窓を閉じるとこのボタンにフォーカスが戻り、EnterやSpaceでまた開いてしまう
    menuButton.current!.blur();
  }

  return (
    <div ref={container}>
      <Game mode={mode} isRubyOn={isRubyOn} areHandsOpen={areHandsOpen} onToggleHands={toggleHands} onExit={() => history.back()} snapshot={snapshot} />
      {copied && !isMenuOpen && <p className="copied ui ui-panel" role="status">{copied.isDone ? say.copied : say.copyFailed}</p>}
      <button ref={menuButton} className="matchMenu ui-button is-icon" aria-label={say.title} aria-haspopup="dialog" onClick={openMenu}>
        <svg viewBox="0 0 22 22" aria-hidden="true">
          <path d="M2 5H20 M2 11H20 M2 17H20" stroke="currentColor" strokeWidth="2" />
        </svg>
      </button>
      <dialog ref={menu} className="matchDialog ui ui-panel" aria-label={say.title} onClose={onMenuClose}>
        <button className="ui-button is-main" onClick={() => menu.current!.close()}>{say.resume}</button>
        <button className="ui-button" role="switch" aria-checked={isRubyOn} onClick={toggleRuby}>
          {say.ruby(isRubyOn)}
        </button>
        <button className="ui-button" role="switch" aria-checked={areHandsOpen} onClick={toggleHands}>
          {say.replayHands(areHandsOpen)}
        </button>
        {(["effects", "voice"] as const).map((group) => (
          <button key={group} className="ui-button" role="switch" aria-checked={sounds[group]} onClick={() => toggleSound(group)}>
            {say[group](sounds[group])}
          </button>
        ))}
        <p className="ui-sub">{rich(say.estimateNote)}</p>
        {/* 音声の規約で求められている表示 */}
        <p className="ui-sub" lang="ja">VOICEVOX:ずんだもん</p>
        <LangPicker />
        <button className="ui-button" onClick={copySnapshot}>{copied ? (copied.isDone ? say.copied : say.copyFailed) : say.copy}</button>
        <button className="ui-button" onClick={() => history.back()}>{say.quit}</button>
        <p className="ui-sub">{say.quitNote}</p>
        <a className="sourceLink ui-sub" href={SOURCE_URL} target="_blank" rel="noreferrer">{say.source}</a>
      </dialog>
    </div>
  );
}

export function Lobby() {
  const [isPlaying, setPlaying] = useState(false);
  const [mode, setMode] = useState(savedMode);

  useEffect(() => {
    // 指で長押しすると出るメニューは、牌を選ぶじゃまになる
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

  function chooseMode(next: MatchMode) {
    localStorage.setItem(MODE_KEY, next);
    setMode(next);
  }

  useEffect(() => {
    function leave() {
      setPlaying(false);
    }
    function enter(event: KeyboardEvent) {
      if (event.key === "Enter" && !(event.target instanceof Element && event.target.closest(".langPicker, .modePicker")) && !event.repeat && !event.altKey && !event.metaKey && !event.ctrlKey) {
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
      {isPlaying ? <Suspense fallback={null}><Match mode={mode} /></Suspense> : <Title mode={mode} onMode={chooseMode} onStart={start} />}
    </LangProvider>
  );
}

type TitleProps = { mode: MatchMode; onMode: (mode: MatchMode) => void; onStart: () => void };

function Title({ mode, onMode, onStart }: TitleProps) {
  const { menu } = useText();
  return (
    <main className="lobby">
      <div className="lobbyFelt">
        <h1 lang="ja"><img src={titleUrl} alt="学ぼうじゃん" /></h1>
        <div className="modePicker ui-ruby" role="group" aria-label={menu.mode}>
          {MATCH_MODES.map((each) => (
            <button
              key={each}
              className="ui-button"
              aria-pressed={each === mode}
              // 焦点が残ると、Enterが対局開始ではなくこのボタンに効く
              onPointerDown={(event) => event.preventDefault()}
              onClick={() => onMode(each)}
            >
              {rich(menu.modes[each])}
            </button>
          ))}
        </div>
        <button className="lobbyStart ui-button is-main" onClick={onStart}>{menu.start}</button>
        <LangPicker />
      </div>
    </main>
  );
}

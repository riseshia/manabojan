import { useState, useEffect, useEffectEvent, useMemo, useRef, type RefObject } from "react";
import type { Action, PlayerView } from "@contract";
import type { TileRef } from "../advisor/index";
import { tileText } from "../explain/inline";
import { playEffect, playVoice } from "../audio/player";
import { cuesBetween } from "../audio/tableSounds";
import { afterRound, FIRST_ROUND } from "../match/match";
import { useLang, useText } from "../i18n/LangProvider";
import type { ActionKind, TableHandle, TableMark, TableWin } from "../table/types";
import { calloutsBetween, RIICHI_HOLD_MS } from "../table3d/callouts";
import { LANDING_MS } from "../table3d/renderer";
import { Table3D } from "../table3d/Table3D";
import { useIsCompact, useIsLow, useIsPortrait, useIsTouch } from "../ui/device";
import { Actions, actionLabel, isRiichi } from "./Actions";
import { Answer, hasRanks, splitRanking, type Chosen } from "./Answer";
import { newGame } from "./game";
import { evidenceKeys, respondingKey, sideOf, stepMarks } from "./marks";
import { Overlay } from "./Overlay";
import { Peek } from "./Peek";
import { Result } from "./Result";
import { sceneOf } from "./scene";
import { FinalStandings, type Round } from "./FinalStandings";
import { StyleSettings, useStyle } from "./StyleSettings";
import { candidatesFor } from "./study";
import { useShift } from "./useShift";
import { useStudy } from "./useStudy";
import "../ui/theme.css";
import "./app.css";
import "./study.css";

const CPU_DELAY_MS = 550;
/** 宣言と開いた手牌を見てから精算に移るまで */
const SETTLE_DELAY_MS = 1400;

const NEW_MATCH: Round[] = [{ start: FIRST_ROUND, decisions: [] }];
/** 振り返りの卓は、記録したviewだけから組み直す */
const REPLAY_KEYS = Array.from({ length: 136 }, (_, i) => `replay-${i}`);

/** スマホの解説の窓の幅（px）。卓はこのぶん左へ寄る */
const COMPACT_ANSWER_WIDTH = 300;
/** 低い画面で解説の右に並べる、メニューと行動のボタンの幅。study.cssと同じ */
const LOW_SIDE_WIDTH = 134;
/** 縦の画面での解説の高さ。画面の高さに対する比。study.cssと同じ */
const PORTRAIT_ANSWER_HEIGHT = 0.345;

type Hover = { kind: "tile"; key: string } | { kind: "actions"; view: PlayerView; actions: Action[]; actionKind: ActionKind };

type Props = {
  isRubyOn: boolean;
  /** 打ち方の設定。対局のメニューからも開く */
  settings: RefObject<HTMLDialogElement | null>;
  onExit: () => void;
};

export function App({ isRubyOn, settings, onExit }: Props) {
  const lang = useLang();
  const text = useText();
  const { controls: say } = text;
  const [game, setGame] = useState(() => newGame());
  const [picked, select] = useState<string | null>(null);
  const [isPickingRiichi, setPickingRiichi] = useState(false);
  const [settledGame, setSettledGame] = useState<typeof game | null>(null);
  const [isTableShown, setTableShown] = useState(false);
  const [rounds, setRounds] = useState(NEW_MATCH);
  const [isFinalShown, setFinalShown] = useState(false);
  const [replayed, setReplayed] = useState<{ round: Round; index: number } | null>(null);
  const [openedView, setOpenedView] = useState<PlayerView | null>(null);
  const [hover, setHover] = useState<Hover | null>(null);
  const [focusedId, setFocusedId] = useState<string | null>(null);
  const [pointed, setPointed] = useState<{ evidence: TileRef[]; at: DOMRect } | null>(null);
  const [style, setStyle] = useStyle();
  const [isHolding, setHolding] = useState(false);
  const isPeeking = useShift() || isHolding;
  const isTouch = useIsTouch();
  const isCompact = useIsCompact();
  const isLow = useIsLow();
  const isPortrait = useIsPortrait();
  const table = useRef<TableHandle>(null);

  const { result } = game;
  const isSettled = settledGame === game;
  const round = rounds.at(-1)!;
  const step = result && afterRound(round.start, result);
  const past = replayed?.round.decisions[replayed.index];
  const view = past?.view ?? game.view;
  const scene = useMemo(() => (past ? sceneOf(past.view, undefined, {}, { keys: REPLAY_KEYS }) : game.scene), [past, game]);
  const isChoosingRiichi = past ? isRiichi(past.action) : isPickingRiichi;
  const canStudy = past !== undefined || (!result && view.decisionId !== null);
  const isOpen = canStudy && openedView === view;
  const studyState = useStudy(canStudy ? view : null, style);
  const study = studyState.kind === "ready" ? studyState.study : null;

  const { hand, drawn } = scene.seats.me;
  const tiles = drawn ? [...hand, drawn] : hand;
  const selected = past ? discardedKey(past.action) : picked;
  const discards = new Map<string, Action>();
  for (const action of view.legalActions) {
    if (action.type !== "discard" || action.riichi !== isChoosingRiichi) continue;
    for (const tile of tiles) {
      if (tile.face === action.tile && action.tsumogiri === (tile === drawn)) discards.set(tile.key, action);
    }
  }
  const keys = tiles.map((tile) => tile.key).filter((key) => discards.has(key));

  function chooseRiichi(isPicking: boolean) {
    select(null);
    setPickingRiichi(isPicking);
    setHover(null);
  }
  function hold(target: Hover | null) {
    setHover(target);
    setHolding(target !== null);
  }
  function openAnswer(target: PlayerView | null) {
    setOpenedView(target);
    setPointed(null);
    setFocusedId(null);
  }
  function submit(action: Action) {
    // A forced discard after riichi leaves nothing to look back on.
    if (view.legalActions.length > 1) setRounds([...rounds.slice(0, -1), { ...round, decisions: [...round.decisions, { view, action }] }]);
    chooseRiichi(false);
    openAnswer(null);
    setGame(game.play(action, selected ?? undefined));
  }
  function choose(key: string) {
    const action = discards.get(key);
    if (!action) return;
    if (selected === key) submit(action);
    else select(key);
  }
  function replay(target: typeof replayed) {
    setReplayed(target);
    setHover(null);
    openAnswer(target && target.round.decisions[target.index]!.view);
  }
  function replayStep(offset: number) {
    const { round, index } = replayed!;
    if (round.decisions[index + offset]) replay({ round, index: index + offset });
  }
  function goNext() {
    setTableShown(false);
    if (step!.kind === "end") {
      setFinalShown(true);
      return;
    }
    setRounds([...rounds, { start: step!.start, decisions: [] }]);
    setGame(newGame(step!.start, view.me));
  }
  function restart() {
    setRounds(NEW_MATCH);
    setFinalShown(false);
    setGame(newGame());
  }

  useEffect(() => {
    if (result || view.decisionId !== null) return;
    const isRiichi = game.previous && calloutsBetween(game.previous, game.scene).some(({ kind }) => kind === "riichi");
    const timer = setTimeout(() => setGame(game.play()), CPU_DELAY_MS + (isRiichi ? RIICHI_HOLD_MS : 0));
    return () => clearTimeout(timer);
  }, [game, result, view.decisionId]);
  useEffect(() => {
    if (!game.previous) return;
    const landing = matchMedia("(prefers-reduced-motion: reduce)").matches ? 0 : LANDING_MS;
    const { effects, voices } = cuesBetween(game.previous, game.scene, winsOf(), landing);
    for (const { name, at } of effects) playEffect(name, at / 1000);
    for (const { name, at } of voices) playVoice(name, at / 1000);
  }, [game]);
  useEffect(() => {
    if (!result) return;
    const timer = setTimeout(() => setSettledGame(game), SETTLE_DELAY_MS);
    return () => clearTimeout(timer);
  }, [game, result]);
  // While a dialog is open, focus can sit on the page body, so its own handlers miss some keys.
  const isElsewhere = (e: KeyboardEvent) =>
    document.querySelector("dialog[open]") !== null || e.altKey || e.ctrlKey || e.metaKey;
  const onKeyDown = useEffectEvent((e: KeyboardEvent) => {
    if (isElsewhere(e)) return;
    if (e.key === " " && canStudy) {
      e.preventDefault();
      if (!e.repeat) openAnswer(isOpen ? null : view);
    } else if (past) {
      if (e.key === "Escape") replay(null);
      if (e.key === "ArrowLeft") replayStep(-1);
      if (e.key === "ArrowRight") replayStep(1);
    } else if (result) {
      if (e.key === "Enter" && !e.repeat && !isSettled) {
        e.preventDefault();
        setSettledGame(game);
      }
    } else if (e.key === "Escape") {
      chooseRiichi(false);
    } else if (keys.length && (e.key === "ArrowLeft" || e.key === "ArrowRight")) {
      e.preventDefault();
      const step = e.key === "ArrowLeft" ? -1 : 1;
      const start = selected ? keys.indexOf(selected) : step === 1 ? -1 : 0;
      select(keys[(start + step + keys.length) % keys.length]!);
    } else if (e.key === "Enter" && selected && !(e.target instanceof Element && e.target.closest(".study"))) {
      e.preventDefault();
      if (!e.repeat) choose(selected);
    }
  });
  // Firefox presses a focused button on keyup even when the keydown was cancelled.
  const onKeyUp = useEffectEvent((e: KeyboardEvent) => {
    if (e.key === " " && canStudy && !isElsewhere(e)) e.preventDefault();
  });
  useEffect(() => {
    // Subscribed once: a listener replaced while another one handles the same key press would miss that press.
    const keydown = (e: KeyboardEvent) => onKeyDown(e);
    const keyup = (e: KeyboardEvent) => onKeyUp(e);
    window.addEventListener("keydown", keydown);
    window.addEventListener("keyup", keyup);
    return () => {
      window.removeEventListener("keydown", keydown);
      window.removeEventListener("keyup", keyup);
    };
  }, []);

  const hoveredKey = hover?.kind === "tile" ? hover.key : null;
  function peekTarget(): { actions: Action[]; kind: ActionKind | null } | null {
    if (!isPeeking || !canStudy || !hover) return null;
    if (hover.kind === "actions") return hover.view === view ? { actions: hover.actions, kind: hover.actionKind } : null;
    const action = discards.get(hover.key);
    return action ? { actions: [action], kind: null } : null;
  }
  const peek = peekTarget();
  const peeked = peek && study ? candidatesFor(study, peek.actions) : [];
  const peekedHint = peeked.length === 1 ? study!.hints[peeked[0]!.id]! : null;
  const evidence = peekedHint
    ? [...peekedHint.merits, ...peekedHint.demerits, ...peekedHint.safety].flatMap((sentence) => sentence.evidence)
    : !peek && isOpen && pointed ? pointed.evidence : [];

  // 指で長押ししている間は、カードと同じ牌だけを持ち上げる
  const shownSelected = isHolding && hoveredKey && discards.has(hoveredKey) ? hoveredKey : selected;
  const chosenAction = past ? past.action : selected ? discards.get(selected) : undefined;
  const chosen: Chosen | null = chosenAction && study
    ? { ids: candidatesFor(study, [chosenAction]).map(({ id }) => id), label: actionLabel(chosenAction, text) }
    : null;

  return (
    <main className={isRubyOn ? "ui" : "ui is-ruby-off"} onClick={result && !isSettled ? () => setSettledGame(game) : undefined}>
      <link
        rel="icon"
        href="data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 32 32'%3E%3Crect x='4' y='1' width='24' height='30' rx='4' fill='ivory'/%3E%3Ccircle cx='16' cy='16' r='7' fill='firebrick'/%3E%3C/svg%3E"
      />
      <Table3D
        ref={table}
        scene={scene}
        marks={tableMarks()}
        selectableKeys={past ? [] : keys}
        wins={isSettled ? [] : winsOf()}
        coveredBottom={isPortrait && isOpen ? PORTRAIT_ANSWER_HEIGHT : 0}
        coveredRight={isCompact && !isPortrait && isOpen ? COMPACT_ANSWER_WIDTH + (isLow ? LOW_SIDE_WIDTH : 0) : 0}
        onIntent={(intent) => {
          if (intent.kind === "hover") setHover(intent.key ? { kind: "tile", key: intent.key } : null);
          else if (intent.kind === "hold") hold(intent.key ? { kind: "tile", key: intent.key } : null);
          else if (past) return;
          else if (intent.kind === "clear") chooseRiichi(false);
          else if (intent.kind === "slide") select(intent.key);
          else choose(intent.key);
        }}
      />
      <div className="study" style={isCompact ? { "--column": `${COMPACT_ANSWER_WIDTH}px` } : undefined}>
        {canStudy && (
          <Overlay
            table={table}
            view={view}
            scene={scene}
            ranks={handRanks()}
            selected={shownSelected}
            evidence={evidence}
            from={peek ? null : (pointed?.at ?? null)}
          />
        )}
        {isOpen && (
          <Answer
            key={view.decisionId}
            state={studyState}
            chosen={chosen}
            onPoint={(refs, at) => setPointed(refs && at ? { evidence: refs, at } : null)}
            pointed={pointed?.evidence ?? null}
            onFocus={setFocusedId}
            onSettings={() => settings.current!.showModal()}
          />
        )}
        {peek && (
          <Peek
            key={peeked.map(({ id }) => id).join() || peek.kind}
            state={studyState}
            candidates={peeked}
            kind={peek.kind}
            isRight={isPeekOnRight()}
            isAnswerOpen={isOpen}
            isCompact={isCompact}
          />
        )}
        <StyleSettings dialog={settings} style={style} onChange={setStyle} />
      </div>
      {!result && (
        <Actions
          key={view.decisionId}
          legal={view.legalActions}
          isChoosingRiichi={isChoosingRiichi}
          isFuriten={Object.values(view.furiten).some(Boolean)}
          onRiichi={() => chooseRiichi(true)}
          onCancel={() => chooseRiichi(false)}
          onSubmit={submit}
          onHover={(target) => setHover(target && { kind: "actions", view, actions: target.actions, actionKind: target.kind })}
          onHold={(target) => hold(target && { kind: "actions", view, actions: target.actions, actionKind: target.kind })}
        />
      )}
      {past && (
        <nav className="actions" aria-label={say.replay}>
          <span className="actionsLead ui-panel">{replayed!.index + 1} / {replayed!.round.decisions.length}</span>
          <button className="ui-button" disabled={replayed!.index === 0} onClick={() => replayStep(-1)}>{say.previous}</button>
          <button className="ui-button" disabled={replayed!.index === replayed!.round.decisions.length - 1} onClick={() => replayStep(1)}>{say.next}</button>
          <button className="ui-button" onClick={() => replay(null)}>{say.backToResult}</button>
        </nav>
      )}
      {canStudy && isTouch && (
        <button className="answerToggle ui-button" aria-expanded={isOpen} onClick={() => openAnswer(isOpen ? null : view)}>
          {isOpen ? text.close : say.answer}
        </button>
      )}
      {canStudy && !isTouch && (
        <div className="keys ui-sub">
          <p><kbd className="ui-key">Shift</kbd> {say.peek}<br />{say.peekNote}</p>
          {(past || keys.length > 0) && <p><kbd className="ui-key">←</kbd> <kbd className="ui-key">→</kbd> {past ? say.step : say.pick}</p>}
          {!past && selected && <p><kbd className="ui-key">Enter</kbd> {say.discard}</p>}
          {(past || selected || isChoosingRiichi) && <p><kbd className="ui-key">Esc</kbd> {past ? say.backToResult : say.cancel}</p>}
          <button onPointerDown={(e) => e.preventDefault()} onClick={() => openAnswer(isOpen ? null : view)}>
            <kbd className="ui-key">Space</kbd> {isOpen ? say.closeAnswer : say.openAnswer}
          </button>
        </div>
      )}
      {isSettled && !past && isTableShown && (
        <button className="ui-button backToResult" onClick={() => setTableShown(false)}>{say.backToResult}</button>
      )}
      {isSettled && !past && !isTableShown && !isFinalShown && (
        <Result
          result={result!}
          scene={scene}
          me={view.me}
          indicators={view.doraIndicators}
          isLast={step!.kind === "end"}
          onTable={() => setTableShown(true)}
          onReplay={round.decisions.length > 0 ? () => replay({ round, index: 0 }) : null}
          onNext={goNext}
        />
      )}
      {isFinalShown && !past && step?.kind === "end" && (
        <FinalStandings
          standings={step.standings}
          deposits={step.deposits}
          me={view.me}
          rounds={rounds}
          onReplay={(round) => replay({ round, index: 0 })}
          onRestart={restart}
          onExit={onExit}
        />
      )}
    </main>
  );

  function discardedKey(action: Action) {
    if (action.type !== "discard") return null;
    return (action.tsumogiri ? drawn : hand.find(({ face }) => face === action.tile))?.key ?? null;
  }

  function isPeekOnRight() {
    const isTileOnRight = tiles.findIndex(({ key }) => key === hoveredKey) >= tiles.length / 2;
    if (!isCompact) return !isOpen && isTileOnRight;
    // 牌を押している手に隠れないよう反対側に出す。解説を開いていれば、河を隠さず解説に重ねる
    return isOpen || (hoveredKey !== null && !isTileOnRight);
  }

  function winsOf(): TableWin[] {
    if (result?.outcome.type !== "win") return [];
    return result.outcome.wins.map(({ winner, from }) => ({ side: sideOf(winner, view.me), kind: from === null ? "tsumo" : "ron" }));
  }

  function tableMarks(): TableMark[] {
    const marks: TableMark[] = [];
    const called = view.respondingTo && canStudy ? respondingKey(view, scene) : null;
    if (called) {
      const { text: label, reading } = tileText(view.respondingTo!.tile, lang);
      marks.push({ key: called, kind: "target", label, reading });
    }
    const face = tiles.find(({ key }) => key === shownSelected)?.face;
    if (shownSelected && face) {
      const { text: label, reading } = tileText(face, lang);
      // The rank badges take the same place above the hand.
      marks.push({ key: shownSelected, kind: "selected", ...(isOpen ? {} : { label, reading }) });
    }
    const steps = shownSteps();
    if (steps) marks.push(...stepMarks({ steps }, scene, text.marks));
    marks.push(...evidenceKeys(evidence, view, scene, hoveredKey ?? selected).map((key) => ({ key, kind: "evidence" }) as const));
    return marks;
  }

  /** 使う牌と切る牌を手牌の上に示す候補 */
  function shownSteps() {
    if (peek) {
      const uses = new Map(peeked.map(({ steps }) => [JSON.stringify(steps[0]), steps]));
      const [steps] = uses.values();
      if (uses.size !== 1 || !steps) return null;
      return peeked.length === 1 ? steps : ([steps[0]] satisfies [Action]);
    }
    // 手牌のどれを使うかはボタンに書いてある事実なので、解説を開かなくても示す
    if (hover?.kind === "actions" && hover.view === view && hover.actions.length === 1) return [hover.actions[0]!] satisfies [Action];
    if (!study || !isOpen || evidence.length > 0) return null;
    const id = focusedId ?? (hasRanks(study) ? study.explanation.ranking[0]?.candidateId : null);
    return study.advice.candidates.find((candidate) => candidate.id === id)?.steps ?? null;
  }

  /** 同じ牌が複数あるときは、選んでいる1枚を優先して順位を付ける */
  function handRanks() {
    if (!study || !isOpen || study.advice.kind !== "turn" || !hasRanks(study)) return [];
    const best = new Map<string, number>();
    for (const { candidateId, rank } of splitRanking(study).main) {
      const [action] = study.advice.candidates.find(({ id }) => id === candidateId)!.steps;
      if (action.type !== "discard") continue;
      const same = tiles.filter((tile) => tile.face === action.tile);
      const { key } = (same.find((tile) => tile.key === selected) ?? same.at(-1))!;
      best.set(key, Math.min(rank, best.get(key) ?? rank));
    }
    return [...best].map(([key, rank]) => ({ key, rank }));
  }
}

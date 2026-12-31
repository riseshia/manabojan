import { type Ref, useState, useEffect, useEffectEvent, useImperativeHandle, useMemo, useRef, type PointerEvent } from "react";
import { plainText } from "../explain/inline";
import type { Action, PlayerView } from "@contract";
import type { Candidate } from "../advisor/index";
import { playEffect, playVoice } from "../audio/player";
import { cuesBetween } from "../audio/tableSounds";
import { tileText } from "../explain/inline";
import { FIRST_ROUND, type MatchMode, stepAfter } from "../match/match";
import { useLang, useText } from "../i18n/LangProvider";
import type { ActionKind, TableHandle, TableMark, TableWin } from "../table/types";
import { calloutsBetween, RIICHI_HOLD_MS } from "../table3d/callouts";
import { LANDING_MS } from "../table3d/renderer";
import { Table3D } from "../table3d/Table3D";
import { useIsTouch } from "../ui/device";
import { isClickOfTouch, usePress } from "../ui/press";
import { Actions, isRiichi, KINDS, targetsOf, type Target } from "./Actions";
import { newGame } from "./game";
import { evidenceKeys, respondingKey, sideOf, stepMarks } from "./marks";
import { Overlay } from "./Overlay";
import { badgeRank, bestOf } from "./ranking";
import { Result } from "./Result";
import { openHands, sceneOf } from "./scene";
import { FinalStandings, type Round } from "./FinalStandings";
import { candidatesFor } from "./study";
import { cardCandidates, cardEvidence, type Shown, StudyCard } from "./StudyCard";
import { CROSSING_MS, LEAVE_DELAY_MS, useLinger } from "./useLinger";
import { TileFaceImage } from "./Tile";
import { tileCommand } from "./tileCommand";
import { useStudy } from "./useStudy";
import "../ui/theme.css";
import "./app.css";
import "./study.css";
import "./termNote.css";

const CPU_DELAY_MS = 550;
/** 宣言と開いた手牌を見てから精算に移るまで */
const SETTLE_DELAY_MS = 1400;

const NEW_MATCH: Round[] = [{ start: FIRST_ROUND, decisions: [] }];
const DOUBLE_TAP_MS = 400;
/** これより動いていないマウスは、前の番から手牌の上に置いたままで、牌を指しているのではない */
const REST_DISTANCE = 6;
/** 振り返りの卓は、記録したviewだけから組み直す */
const REPLAY_KEYS = Array.from({ length: 136 }, (_, i) => `replay-${i}`);

/** 解説のカードに出すもの。手牌の1枚か、ボタンの行動。重ねただけのものをEnterで実行しないよう、選んだものだけisPickedにする */
type Focus = { kind: ActionKind | null; actions: Action[]; key: string | null; isPicked?: boolean };
type Hover = { kind: "tile"; key: string } | { kind: "actions"; view: PlayerView; target: Target };

type Props = {
  mode: MatchMode;
  isRubyOn: boolean;
  onExit: () => void;
  /** 今の局面と、出ている解説を写したJSON。プレイヤーが見られる情報だけを入れる */
  snapshot: Ref<Snapshot>;
};
export type Snapshot = { read: () => string };

export function App({ mode, isRubyOn, onExit, snapshot }: Props) {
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
  /** 一度開いたら、番や局が変わっても、プレイヤーが閉じるまで開いたままにする */
  const [isAnswerOn, setAnswerOn] = useState(false);
  const [isReplayAnswerOn, setReplayAnswerOn] = useState(true);
  const [areHandsOpen, setHandsOpen] = useState(false);
  const [hover, setHover] = useState<Hover | null>(null);
  /** 解説を開いている間に見ているもの。nullなら最初の1位 */
  const [viewed, setViewed] = useState<Focus | null>(null);
  /** 矢印キーか指で選んだもの。カーソルが牌やボタンを離れてしばらくたったら、ここへ戻る */
  const [pinned, setPinned] = useState<Focus | null>(null);
  const isTouch = useIsTouch();
  const table = useRef<TableHandle>(null);
  const viewedAt = useRef(0);
  const pointer = useRef({ x: 0, y: 0 });
  const restingAt = useRef({ x: 0, y: 0 });
  const linger = useLinger();
  /** 前の番に押し始めて、自分の番になってから離したクリックを見分ける */
  const pressedView = useRef<PlayerView | null>(null);

  const { result } = game;
  const isSettled = settledGame === game;
  const round = rounds.at(-1)!;
  const nextRound = result && stepAfter(mode, round.start, result);
  const past = replayed?.round.decisions[replayed.index];
  const view = past?.view ?? game.view;
  const scene = useMemo(() => {
    if (!past) return game.scene;
    const replayScene = sceneOf(past.view, undefined, {}, { keys: REPLAY_KEYS });
    return areHandsOpen ? openHands(replayScene, past.view.me, past.hands) : replayScene;
  }, [past, game, areHandsOpen]);
  const isChoosingRiichi = past ? isRiichi(past.action) : isPickingRiichi;
  const canStudy = past !== undefined || (!result && view.decisionId !== null);
  const isOpen = canStudy && (past ? isReplayAnswerOn : isAnswerOn);
  const studyState = useStudy(canStudy ? view : null);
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

  const targets = isChoosingRiichi ? [] : targetsOf(view.legalActions);
  const available = [...discards.values(), ...targets.flatMap(({ actions }) => actions)];
  function tileFocus(key: string): Focus | null {
    const action = discards.get(key);
    return action ? { key, kind: null, actions: [action] } : null;
  }
  function focusOf({ steps: [first] }: Candidate): Focus | null {
    const isIt = (action: Action) => candidatesFor(study!, [action]).some(({ steps }) => JSON.stringify(steps[0]) === JSON.stringify(first));
    const key = [...discards].findLast(([, action]) => isIt(action))?.[0];
    if (key) return tileFocus(key);
    const target = targets.find(({ actions }) => actions.some(isIt));
    return target ? { ...target, key: null } : null;
  }

  /** リーチの牌を選ぶ途中で、リーチしない行動へ移る。途中の選択は取り消す */
  function showWithoutRiichi({ steps: [first] }: Candidate) {
    const actions = view.legalActions.filter((action) => candidatesFor(study!, [action]).some(({ steps }) => JSON.stringify(steps[0]) === JSON.stringify(first)));
    const key = first.type === "discard" && !first.riichi ? tiles.findLast(({ face }) => face === first.tile)!.key : null;
    chooseRiichi(false);
    show({ kind: isRiichi(first) ? "riichi" : kindOf(first), actions, key });
  }
  function chooseRiichi(isPicking: boolean) {
    select(null);
    setPickingRiichi(isPicking);
    setHover(null);
    show(null);
  }
  function show(next: Focus | null) {
    // 局や見ている番が変わるときも必ずここを通るので、古い解説への切り替えは残らない
    linger.cancel();
    viewedAt.current = performance.now();
    setViewed(next);
    setPinned(next?.isPicked ? next : null);
  }
  function point(target: Hover | null) {
    setHover(target);
    if (!isOpen) return;
    const next = target?.kind === "tile" ? tileFocus(target.key) : target && { ...target.target, key: null };
    if (!next) return leaveLater();
    // カードへ斜めに上がる途中で隣の牌をかすめても、読もうとした解説を替えない。牌のすき間ではhoverが空になるので、待っている間も含める
    if (viewed && (hover || linger.isWaiting()) && linger.isRising()) return linger.changeLater(() => setViewed(next), CROSSING_MS);
    linger.cancel();
    setViewed(next);
  }
  function trackPointer(event: PointerEvent) {
    pointer.current = { x: event.clientX, y: event.clientY };
    if (event.pointerType === "mouse") linger.track(event);
  }
  function leaveLater() {
    linger.changeLater(() => setViewed(pinned), LEAVE_DELAY_MS);
  }
  function toggleAnswer() {
    if (past) setReplayAnswerOn(!isOpen);
    else setAnswerOn(!isOpen);
    // 迷っている牌や切ると決めた牌があれば、1位ではなくその牌の判定から見せる
    const isPointing = Math.hypot(pointer.current.x - restingAt.current.x, pointer.current.y - restingAt.current.y) > REST_DISTANCE;
    const chosen = !isOpen && !past ? (selected ? { ...tileFocus(selected)!, isPicked: true } : isPointing ? hovered() : null) : null;
    show(chosen);
    if (isOpen && viewed?.isPicked && viewed.key && discards.has(viewed.key)) select(viewed.key);
    else select(null);
  }
  function submit(action: Action, key: string | null = null) {
    // A forced discard after riichi leaves nothing to look back on.
    if (view.legalActions.length > 1) setRounds([...rounds.slice(0, -1), { ...round, decisions: [...round.decisions, { view, action, hands: game.handsNow() }] }]);
    chooseRiichi(false);
    restingAt.current = pointer.current;
    setGame(game.play(action, key ?? undefined));
  }
  function discard(key: string) {
    const action = discards.get(key);
    if (action) submit(action, key);
  }
  function perform({ kind, actions }: Pick<Focus, "kind" | "actions">) {
    if (kind === "riichi") chooseRiichi(true);
    else submit(actions[0]!);
  }
  function replay(target: typeof replayed) {
    setHover(null);
    setReplayed(target);
    setReplayAnswerOn(true);
    show(null);
    select(null);
  }
  function replayStep(offset: number) {
    const { round, index } = replayed!;
    if (round.decisions[index + offset]) replay({ round, index: index + offset });
  }
  function goNext() {
    setTableShown(false);
    if (nextRound!.kind === "singleEnd") return restart();
    if (nextRound!.kind === "end") return setFinalShown(true);
    setRounds([...rounds, { start: nextRound!.start, decisions: [] }]);
    setGame(newGame(nextRound!.start, view.me));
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
      if (!e.repeat) toggleAnswer();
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
    } else if (e.key === "ArrowLeft" || e.key === "ArrowRight") {
      e.preventDefault();
      if (isOpen) step(e.key === "ArrowLeft" ? -1 : 1);
      else if (keys.length) select(neighbor(keys, selected, e.key === "ArrowLeft" ? -1 : 1));
    } else if (e.key === "Enter" && !(e.target instanceof Element && e.target.closest(".study button, .actions"))) {
      if (isOpen ? !viewed?.isPicked : !selected) return;
      e.preventDefault();
      if (e.repeat) return;
      if (!isOpen) discard(selected!);
      else if (viewed!.key) discard(viewed!.key);
      else perform(viewed!);
    }
  });
  // Firefox presses a focused button on keyup even when the keydown was cancelled.
  const onKeyUp = useEffectEvent((e: KeyboardEvent) => {
    if (e.key === " " && canStudy && !isElsewhere(e)) e.preventDefault();
  });
  useEffect(() => {
    // 登録は一度だけ。ほかのリスナーが同じキーを処理している間に入れ替えると、その入力を取りこぼす
    const keydown = (e: KeyboardEvent) => onKeyDown(e);
    const keyup = (e: KeyboardEvent) => onKeyUp(e);
    window.addEventListener("keydown", keydown);
    window.addEventListener("keyup", keyup);
    return () => {
      window.removeEventListener("keydown", keydown);
      window.removeEventListener("keyup", keyup);
    };
  }, []);

  /** 解説を開いている間の←→。牌がなければ、行動のボタンを渡り歩く */
  function step(offset: number) {
    const now = focus?.key ?? null;
    if (keys.length > 0) return show({ ...tileFocus(neighbor(keys, now, offset))!, isPicked: true });
    const labels = targets.map(({ actions }) => JSON.stringify(actions[0]));
    if (labels.length === 0) return;
    const next = neighbor(labels, focus && JSON.stringify(focus.actions[0]), offset);
    show({ ...targets[labels.indexOf(next)]!, key: null, isPicked: true });
  }

  function hovered(): Focus | null {
    if (hover?.kind === "actions") return hover.view === view ? { ...hover.target, key: null } : null;
    return hover && tileFocus(hover.key);
  }
  function firstShown(): Focus | null {
    if (past) return selected ? tileFocus(selected) : { kind: kindOf(past.action), actions: [past.action], key: null };
    const best = study && bestOf(study, available);
    return best && focusOf(best);
  }
  const isMain = !viewed && !past && !isChoosingRiichi;
  const focus = isOpen ? viewed ?? firstShown() : null;
  const shown = focus && study ? cardCandidates(study, candidatesFor(study, focus.actions)) : [];
  const explained: Shown | null = isMain ? { kind: "main" } : shown[0] ? { kind: "note", candidate: shown[0] } : null;
  const evidence = isOpen && study && explained ? cardEvidence(study, explained) : [];
  useImperativeHandle(snapshot, () => ({
    read() {
      const told = isOpen && study && explained ? study.guide.notes[explained.kind === "main" ? study.advice.brief.candidateId : explained.candidate.id] : undefined;
      return JSON.stringify({
        mode, lang, view, isReplay: past !== undefined,
        looking: focus && { kind: focus.kind, actions: focus.actions },
        shown: explained?.kind === "note" ? explained.candidate.id : study?.advice.brief.candidateId,
        text: told?.map(({ inlines }) => plainText(inlines, lang)),
        previous: past ? undefined : round.decisions.at(-1),
      });
    },
  }));
  const shownSelected = isOpen ? focus?.key ?? null : selected;

  return (
    <main
      className={isRubyOn ? "ui" : "ui is-ruby-off"}
      // 牌の出入りはmoveより先に、outの合図で届く。そのときに向きがわかるよう、三つとも記録する
      onPointerOutCapture={trackPointer}
      onPointerOverCapture={trackPointer}
      onPointerMoveCapture={trackPointer}
      onPointerDownCapture={() => (pressedView.current = view)}
      onClick={result && !isSettled ? () => setSettledGame(game) : undefined}
    >
      <link
        rel="icon"
        href="data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 32 32'%3E%3Crect x='4' y='1' width='24' height='30' rx='4' fill='ivory'/%3E%3Ccircle cx='16' cy='16' r='7' fill='firebrick'/%3E%3C/svg%3E"
      />
      <Table3D
        ref={table}
        scene={scene}
        marks={tableMarks()}
        selectableKeys={past && !isOpen ? [] : keys}
        wins={isSettled ? [] : winsOf()}
        onIntent={(intent) => {
          if (intent.kind === "hover") point(intent.key ? { kind: "tile", key: intent.key } : null);
          else if (intent.kind === "clear") {
            if (!past && (!isOpen || isChoosingRiichi)) chooseRiichi(false);
          } else if (intent.kind !== "click" || pressedView.current === view) {
            const pickedKey = !isOpen ? selected : viewed?.isPicked ? viewed.key : null;
            const command = tileCommand(intent, { isPast: !!past, isOpen, isTouch, shownKey: focus?.key ?? null, pickedKey });
            if (command === "discard") discard(intent.key);
            else if (command === "select") select(intent.key);
            else show({ ...tileFocus(intent.key)!, isPicked: !past && !isTouch });
          }
        }}
      />
      <div className="study">
        {canStudy && (
          <Overlay table={table} view={view} scene={scene} ranks={handRanks()} discarded={past ? selected : null} selected={tableMarks().find(({ kind }) => kind === "selected")?.key ?? null} evidence={evidence} />
        )}
        {isOpen && (
          <StudyCard
            state={studyState}
            shown={explained}
            kind={focus?.kind ?? null}
            action={focus?.actions[0] ?? null}
            onEnter={linger.cancel}
            onLeave={leaveLater}
            onPick={(candidate) => {
              const next = focusOf(candidate);
              if (next) show(next);
              else showWithoutRiichi(candidate);
            }}
          />
        )}
      </div>
      {!result && (
        <Actions
          key={view.decisionId}
          legal={view.legalActions}
          isChoosingRiichi={isChoosingRiichi}
          isFuriten={Object.values(view.furiten).some(Boolean)}
          rankOf={({ actions }) => (isOpen && study ? badgeRank(study, actions) : null)}
          isPreview={isOpen && isTouch}
          isShown={({ actions }) => isOpen && focus?.key === null && actions.includes(focus.actions[0]!)}
          onDiscard={isOpen && isTouch && focus?.key ? () => discard(focus.key!) : null}
          onChoose={(target, pressedAt) => {
            const isShown = focus?.key === null && target.actions.includes(focus.actions[0]!);
            // 続けて2回触れただけで鳴かないよう、カードに出してから少し待つ
            if (!isOpen || !isTouch || (isShown && pressedAt - viewedAt.current > DOUBLE_TAP_MS)) perform(target);
            else show({ ...target, key: null });
          }}
          onCancel={() => chooseRiichi(false)}
          onHover={(target) => point(target && { kind: "actions", view, target })}
          onHold={(target) => isOpen && show({ ...target, key: null })}
        />
      )}
      {past && areHandsOpen && (
        <ul className="openHands ui-panel">
          {(["left", "across", "right"] as const).map((side) => (
            <li key={side}><span className="ui-sub">{text.winds[scene.seats[side].wind]}</span>{scene.seats[side].hand.map(({ key, face }) => <TileFaceImage key={key} face={face!} />)}</li>
          ))}
        </ul>
      )}
      {past && (
        <nav className="actions is-replay" aria-label={say.replay}>
          <span className="actionsLead ui-panel">{replayed!.index + 1} / {replayed!.round.decisions.length}</span>
          <button className="ui-button" disabled={replayed!.index === 0} onClick={() => replayStep(-1)}>{say.previous}</button>
          <button className="ui-button" disabled={replayed!.index === replayed!.round.decisions.length - 1} onClick={() => replayStep(1)}>{say.next}</button>
          <button className="handsToggle ui-button" onClick={() => setHandsOpen(!areHandsOpen)}>{areHandsOpen ? say.hideHands : say.showHands}</button>
          <button className="ui-button" onClick={() => replay(null)}>{say.backToResult}</button>
        </nav>
      )}
      {canStudy && isTouch && (
        <AnswerToggle isOpen={isOpen} onToggle={toggleAnswer} />
      )}
      {canStudy && !isTouch && (
        <p className="keys ui-sub">
          {(past || isOpen) && <span><kbd className="ui-key">←</kbd><kbd className="ui-key">→</kbd> {past ? say.step : say.compare}</span>}
          {!past && (isOpen ? viewed?.isPicked : selected) && <span><kbd className="ui-key">Enter</kbd> {isOpen && !viewed?.key ? say.confirm : say.discard}</span>}
          {(past || isChoosingRiichi || (selected && !isOpen)) && <span><kbd className="ui-key">Esc</kbd> {past ? say.backToResult : say.cancel}</span>}
          <button onPointerDown={(e) => e.preventDefault()} onClick={toggleAnswer}>
            <kbd className="ui-key">Space</kbd> {isOpen ? text.close : say.answer}
          </button>
        </p>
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
          step={nextRound!.kind}
          onTable={() => setTableShown(true)}
          onReplay={round.decisions.length > 0 ? () => replay({ round, index: 0 }) : null}
          onNext={goNext}
          onExit={onExit}
        />
      )}
      {isFinalShown && !past && nextRound?.kind === "end" && (
        <FinalStandings
          standings={nextRound.standings}
          deposits={nextRound.deposits}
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

  function kindOf(action: Action) {
    return action.type === "discard" ? null : KINDS[action.type];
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
      // 順位の札が手牌の上の同じ場所に出る
      marks.push({ key: shownSelected, kind: "selected", ...(isOpen ? {} : { label, reading }) });
    }
    const [only] = shown;
    if (only && shown.length === 1 && focus?.key === null && isRiichi(only.steps[0])) {
      const key = tiles.findLast(({ face }) => face === (only.steps[0] as { tile: string }).tile)?.key;
      if (key) marks.push({ key, kind: "selected" });
    }
    const steps = shownSteps();
    if (steps) marks.push(...stepMarks({ steps }, scene, text.marks));
    marks.push(...evidenceKeys(evidence, view, scene, shownSelected ?? focus?.key ?? null).map((key) => ({ key, kind: "evidence" }) as const));
    return marks;
  }

  /** 使う牌と切る牌を手牌の上に示す候補 */
  function shownSteps() {
    const uses = new Map(shown.map(({ steps }) => [JSON.stringify(steps[0]), steps]));
    const [steps] = uses.values();
    if (uses.size !== 1 || !steps) {
      // 手牌のどれを使うかはボタンに書いてある事実なので、解説を開かなくても示す
      const target = focus ?? hovered();
      return target?.key === null && target.actions.length === 1 ? ([target.actions[0]!] satisfies [Action]) : null;
    }
    return shown.length === 1 ? steps : ([steps[0]] satisfies [Action]);
  }

  /** 同じ牌が複数あるときは、見ている1枚を優先して順位を付ける */
  function handRanks() {
    if (!study || !isOpen) return [];
    const faces = new Map<string, { key: string; rank: number }>();
    for (const [key, action] of discards) {
      const rank = badgeRank(study, [action]);
      const face = tiles.find((tile) => tile.key === key)!.face!;
      if (rank !== null && faces.get(face)?.key !== shownSelected) faces.set(face, { key, rank });
    }
    return [...faces.values()];
  }
}

/** 牌を横へ滑らせた直後のタップには、ブラウザーがクリックを送らないことがあるので、指を離した時点で受け取る */
function AnswerToggle({ isOpen, onToggle }: { isOpen: boolean; onToggle: () => void }) {
  const text = useText();
  const { handlers } = usePress({ onTap: onToggle });
  return (
    <button className="answerToggle ui-button" aria-expanded={isOpen} onClick={() => !isClickOfTouch() && onToggle()} {...handlers}>
      {isOpen ? text.close : text.controls.answer}
    </button>
  );
}

function neighbor<T>(items: T[], now: T | null, offset: number): T {
  const at = now === null ? -1 : items.indexOf(now);
  const start = at >= 0 ? at : offset === 1 ? -1 : 0;
  return items[(start + offset + items.length) % items.length]!;
}

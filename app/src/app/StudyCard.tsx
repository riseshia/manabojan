import { memo, type Ref, type RefObject, useEffect, useImperativeHandle, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import type { Action, TileFace } from "@contract";
import type { Candidate, TileRef } from "../advisor/index";
import { isSameKan, type GuideLine } from "../explain/index";
import { useText } from "../i18n/LangProvider";
import type { ActionKind } from "../table/types";
import { useIsCompact } from "../ui/device";
import { rich } from "../ui/ruby";
import { Basis, KanBasis } from "./Basis";
import { Inlines } from "./Inlines";
import { bestOf, rankOf } from "./ranking";
import { Scores } from "./Scores";
import { Shape } from "./Shape";
import type { Study } from "./study";
import type { StudyState } from "./useStudy";
import { TermNote, ANSWER_TOGGLES, termsIn } from "./TermNote";
import { TileFaceImage } from "./Tile";

/** カードがいま見せている解説。何も指していなければ推奨、牌や行動を指していればその候補 */
export type Shown = { kind: "main" } | { kind: "note"; candidate: Candidate };

/** 切る牌のない行動なら、この牌での放銃もない */
export const discardOf = ({ steps }: Candidate) => {
  const last = steps.at(-1);
  return last?.type === "discard" ? last : null;
};

export function cardEvidence({ guide }: Study, shown: Shown): TileRef[] {
  const lines = shown.kind === "main" ? guide.lines : guide.notes[shown.candidate.id]?.lines ?? [];
  return lines.flatMap(({ evidence }) => evidence);
}

/** 大きさの決まったカードに収まるまで、文字を詰めてふりがなを省き、次に手牌の形の名前を省く。それでも足りなければ、文を切らずにカードの中を動かす */
const FIT_STEPS = ["is-tight", "is-short", "is-scroll"];

function useFit() {
  const box = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const element = box.current!;
    const fit = () => {
      element.classList.remove(...FIT_STEPS);
      element.classList.add("is-measuring");
      for (const step of FIT_STEPS) {
        if (element.scrollHeight <= element.clientHeight + 1) break;
        element.classList.add(step);
      }
      element.classList.remove("is-measuring");
    };
    fit();
    addEventListener("resize", fit);
    // 文字の形があとから届くと、行の折り返しが変わる
    document.fonts.addEventListener("loadingdone", fit);
    return () => {
      removeEventListener("resize", fit);
      document.fonts.removeEventListener("loadingdone", fit);
    };
  });
  return box;
}

/**
 * 根拠が入りきらない番では、ほかの候補のために空けた解説の余白を根拠に回す。
 * 見えない解説と根拠も一緒に測るので、番の中で牌を移っても、回すかどうかとカード全体の高さは変わらない
 */
function useFilled(box: RefObject<HTMLElement | null>, isOn: boolean) {
  useLayoutEffect(() => {
    if (!isOn) return;
    const card = box.current!;
    const fill = () => {
      card.classList.remove("is-filled");
      const isShort = [...card.querySelectorAll(".basis")].some(({ scrollHeight, clientHeight }) => scrollHeight > clientHeight);
      card.classList.toggle("is-filled", isShort);
    };
    fill();
    addEventListener("resize", fill);
    document.fonts.addEventListener("loadingdone", fill);
    return () => {
      card.classList.remove("is-filled");
      removeEventListener("resize", fill);
      document.fonts.removeEventListener("loadingdone", fill);
    };
  });
}

/** 札と行動の名前。鳴いたあとに切る牌まで書く */
export function Name({ study, candidate }: { study: Study; candidate: Candidate }) {
  const text = useText();
  const isCompact = useIsCompact();
  const rank = rankOf(study, candidate.id);
  const badge = (isCompact ? text.answer.shortRank : text.answer.rank)(rank ?? 1);
  const [first] = candidate.steps;
  const discarded = first.type === "discard" ? first : null;
  const canRiichi = (face: TileFace) => study.advice.candidates.some(({ steps: [first] }) => first.type === "discard" && first.riichi && first.tile === face);
  return (
    <>
      {rank && <span className={`ui-badge ${rank === 1 ? "is-advice" : ""}`}>{badge}</span>}
      {discarded && <TileFaceImage face={discarded.tile} />}
      <span>
        {discarded ? text.answer.discardName(discarded.tile, discarded.riichi ? "riichi" : canRiichi(discarded.tile) ? "dama" : null)
          : <Inlines inlines={study.explanation.cards[candidate.id]!.title} />}
      </span>
    </>
  );
}

const candidateOf = ({ advice: { brief, candidates } }: Study, shown: Shown) => (shown.kind === "note" ? shown.candidate : candidates.find(({ id }) => id === brief.candidateId)!);
const isAlone = ({ steps }: Candidate) => steps.length === 1;

const Says = ({ lines }: { lines: GuideLine[] }) => lines.map(({ inlines }, i) => <span key={i}><Inlines inlines={inlines} /> </span>);

type SplitProps = { study: Study; candidate: Candidate; onPick: (candidate: Candidate) => void };

/** 推奨、高い手、アガりやすい手が別の牌になるときの、三つまでの候補 */
function Split({ study, candidate, onPick }: SplitProps) {
  return (
    <ul className="options">
      {study.guide.options.map(({ candidateId, label }) => {
        const option = study.advice.candidates.find(({ id }) => id === candidateId)!;
        return (
          <li key={candidateId}>
            <button className="option" aria-current={option === candidate} onClick={() => onPick(option)}>
              {isAlone(option) && <TileFaceImage face={discardOf(option)!.tile} />}<Inlines inlines={label} />
            </button>
          </li>
        );
      })}
    </ul>
  );
}

type AnswerProps = { study: Study; shown: Shown; isSizer?: boolean; more: ReactNode; onPick: (candidate: Candidate) => void };

/** 上は推奨とその理由で、どの牌を指しても変わらない。下は、指した牌を選ぶとどうなるか */
function Answer({ study, shown, isSizer, more, onPick }: AnswerProps) {
  const text = useText().answer;
  const isCompact = useIsCompact();
  const { guide: { lines: [head, reason], notes, options }, advice: { brief } } = study;
  const box = useFit();
  const candidate = candidateOf(study, shown);
  const { title, lines } = notes[candidate.id]!;
  const rank = rankOf(study, candidate.id);
  const badge = isCompact ? text.shortRank : text.rank;
  return (
    <div ref={box} className={`cardMain ${isSizer ? "is-sizer" : ""}`}>
      <p className="advice">
        {more}<span className="ui-badge is-advice">{badge(1)}</span><strong><Inlines inlines={head.inlines} /></strong> <Inlines inlines={reason.inlines} />
      </p>
      <Shape study={study} candidate={candidate} />
      <div className="effect">
        <Scores study={study} candidate={candidate} />
        {lines.length > 0 && <p className="effectText">
          {rank === 2 && <span className="ui-badge">{badge(2)}</span>}
          <strong className={candidate.id === brief.candidateId ? "is-best" : undefined}><Inlines inlines={title} /></strong> <Says lines={lines} />
        </p>}
      </div>
      {options.length > 0 && <Split study={study} candidate={candidate} onPick={onPick} />}
    </div>
  );
}

const KanAnswer = ({ lines: [head, ...rest], more, isSizer }: { lines: GuideLine[]; more: ReactNode; isSizer?: boolean }) => (
  <div className={`cardMain is-plain ${isSizer ? "is-sizer" : ""}`}><p className="advice">{more}{head && <strong><Inlines inlines={head.inlines} /></strong>} <Says lines={rest} /></p></div>
);

/** この番に見られるすべての解説 */
const allShown = ({ advice }: Study): Shown[] => advice.candidates.map((candidate) => ({ kind: "note", candidate }));
const ignore = () => {};

/** 牌を移るたびに高さが変わらないよう、この番のすべての解説を見えないまま重ね、いちばん高いものに合わせる。牌を移るたびに測り直さないよう、memoで描き直しを止める */
const AnswerSizers = memo(function AnswerSizers({ study }: { study: Study }) {
  const more = <MoreButton isOpen={false} onToggle={ignore} />;
  return (
    <>
      {allShown(study).map((shown, i) => <Answer key={i} study={study} shown={shown} isSizer more={more} onPick={ignore} />)}
      {study.guide.kans.map((lines, i) => <KanAnswer key={`kan-${i}`} lines={lines} more={more} isSizer />)}
    </>
  );
});

const BasisSizers = memo(function BasisSizers({ study }: { study: Study }) {
  return (
    <>
      {allShown(study).map((shown, i) => <Basis key={i} study={study} shown={candidateOf(study, shown)} isSizer />)}
      {study.advice.kans.map((kan, i) => <KanBasis key={`kan-${i}`} study={study} kan={kan} isSizer />)}
    </>
  );
});

type MoreButtonProps = { isOpen: boolean; onToggle: () => void };

function MoreButton({ isOpen, onToggle }: MoreButtonProps) {
  const text = useText().answer.basis;
  return <button className="basisToggle" aria-expanded={isOpen} onClick={onToggle}>{isOpen ? text.close : text.open}</button>;
}

/** 閉じて開いても戻す、カードの中の様子。termは開いている用語の、カードの中での順番 */
export type CardState = { isBasisOpen: boolean; scrolls: number[]; term: number };
export type CardHandle = { read: () => CardState };
const SCROLLERS = [".cardMain:not(.is-sizer)", ".basis:not(.is-sizer)"];

type Props = {
  ref: Ref<CardHandle>;
  /** この番で前に閉じたときの様子。開いた瞬間だけ使う */
  kept: CardState | null;
  state: StudyState;
  /** 解説のない行動ならnull */
  shown: Shown | null;
  /** 候補の決まらない行動 */
  kind: ActionKind | null;
  action: Action | null;
  /** マウスのカーソルの出入り */
  onEnter: () => void;
  onLeave: () => void;
  onPick: (candidate: Candidate) => void;
};

/** 手牌のすぐ上に出る、ただ一つの解説。根拠は、PCでは牌を移っても開いたまま下に付け、スマホでは画面いっぱいに出す */
export function StudyCard({ ref, kept, state, shown, kind, action, onEnter, onLeave, onPick }: Props) {
  const text = useText();
  const isCompact = useIsCompact();
  const [isBasisOpen, setBasisOpen] = useState(kept?.isBasisOpen ?? false);
  const box = useRef<HTMLElement>(null);
  useImperativeHandle(ref, () => ({
    read: () => ({
      isBasisOpen,
      scrolls: SCROLLERS.map((name) => box.current!.querySelector(name)?.scrollTop ?? 0),
      term: termsIn(box.current!).findIndex((term) => term.classList.contains("is-open")),
    }),
  }));
  useLayoutEffect(() => {
    kept?.scrolls.forEach((top, i) => box.current!.querySelector(SCROLLERS[i]!)?.scrollTo({ top }));
  }, []);
  useFilled(box, isBasisOpen && !isCompact);
  useEffect(() => {
    if (!isBasisOpen) return;
    // 手牌は、根拠を開いたまま見比べるために押すので除く。解説を閉じるボタンは、開き直したときに根拠も戻すので除く
    const close = ({ target }: PointerEvent) => target instanceof Element && !target.closest(`.card, .table3d-hand, ${ANSWER_TOGGLES}`) && setBasisOpen(false);
    // スマホの卓はclickを出さないので、押した瞬間を見る
    document.addEventListener("pointerdown", close, true);
    return () => document.removeEventListener("pointerdown", close, true);
  }, [isBasisOpen]);
  const study = state.kind === "ready" ? state.study : null;
  const kan = study && action ? study.advice.kans.findIndex((each) => isSameKan(each.action, action)) : -1;
  const more = <MoreButton isOpen={isBasisOpen} onToggle={() => setBasisOpen(!isBasisOpen)} />;
  return (
    <aside
      ref={box}
      className={`card ui-panel ${study?.advice.kind === "call" ? "is-call" : ""}`}
      aria-label={text.controls.answer}
      // Focus on a button here would make Enter press it instead of discarding the selected tile.
      onPointerDown={(event) => event.preventDefault()}
      onPointerEnter={(event) => event.pointerType === "mouse" && onEnter()}
      onPointerLeave={(event) => event.pointerType === "mouse" && onLeave()}
    >
      {study && isBasisOpen && (shown || kan >= 0) && (
        <div className="basisStage">
          {isCompact ? (
            <div className="basisBar">
              <span className="rival">{shown ? <Name study={study} candidate={candidateOf(study, shown)} /> : kind && <span>{rich(text.actions[kind])}</span>}</span>
              {more}
            </div>
          ) : <BasisSizers study={study} />}
          {shown ? <Basis study={study} shown={candidateOf(study, shown)} /> : <KanBasis study={study} kan={study.advice.kans[kan]!} />}
        </div>
      )}
      <div className="cardStage">
        {study && <AnswerSizers study={study} />}
        {study && shown ? <Answer study={study} shown={shown} more={more} onPick={onPick} />
          : study && kan >= 0 ? <KanAnswer lines={study.guide.kans[kan]!} more={more} />
          : (
            <div className="cardMain is-plain">
              {study ? <p className="advice"><strong>{kind && rich(text.actions[kind])}</strong> {text.answer.unsupported}</p>
                : <p role={state.kind === "failed" ? "alert" : "status"}>{state.kind === "failed" ? text.explainFailed : text.computing}</p>}
            </div>
          )}
      </div>
      <TermNote study={study} candidateId={shown?.kind === "note" ? shown.candidate.id : null} keptTerm={kept?.term ?? -1} />
    </aside>
  );
}

/** 当てはまる候補がいくつもあれば、最もよいものを見せる */
export function cardCandidates(study: Study, all: Candidate[]): Candidate[] {
  if (all.length < 2) return all;
  const best = bestOf(study, all.map(({ steps: [first] }) => first));
  return best ? [best] : [];
}

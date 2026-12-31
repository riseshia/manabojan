import { memo, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import type { Action, TileFace } from "@contract";
import { aimsOf, shownWin, type Candidate, type Metric, type TileRef } from "../advisor/index";
import { aimName, figure, isSameKan, type GuideLine, type Inline } from "../explain/index";
import { shantenName } from "../explain/names";
import { useText } from "../i18n/LangProvider";
import type { ActionKind } from "../table/types";
import { useIsCompact } from "../ui/device";
import { rich } from "../ui/ruby";
import { Basis, KanBasis } from "./Basis";
import { Inlines } from "./Inlines";
import { bestOf, comparedWith, rankOf } from "./ranking";
import type { Study } from "./study";
import type { StudyState } from "./useStudy";
import { TermNote } from "./TermNote";
import { TileFaceImage } from "./Tile";

/** カードがいま見せている解説。何も指していなければ推奨の本文、牌や行動を指していればその評価 */
export type Shown = { kind: "main" } | { kind: "note"; candidate: Candidate };

/** 切る牌のない行動なら、この牌での放銃もない */
export const discardOf = ({ steps }: Candidate) => {
  const last = steps.at(-1);
  return last?.type === "discard" ? last : null;
};

export function cardEvidence({ guide }: Study, shown: Shown): TileRef[] {
  const lines = shown.kind === "main" ? guide.lines : guide.notes[shown.candidate.id] ?? [];
  return lines.flatMap(({ evidence }) => evidence);
}

/** 大きさの決まったカードに収まるまで、ふりがな、2つ目からの役、表の順に省く。役の残りは根拠で読める。それでも足りなければ、文を切らずにカードの中を動かす */
const FIT_STEPS = ["is-tight", "is-short", "is-textOnly", "is-scroll"];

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
    return () => removeEventListener("resize", fit);
  });
  return box;
}

type RowsProps = { study: Study; shown: Candidate; onPick: (candidate: Candidate) => void };

/** その候補で狙える役。アガる見込みがなければ、放銃と受け入れで推奨や普通の切り方と比べる。下りる手では放銃だけを比べる */
function Figures({ study, shown, onPick }: RowsProps) {
  const text = useText();
  const { advice, explanation: { lang } } = study;
  const { isFold } = advice.brief;
  const say = (metric: Metric, value: number) => <Inlines inlines={figure(metric, value, lang)} />;
  const deals = comparedWith(study, shown).some(({ forecast }) => shownWin(forecast.dealInNow) > 0);
  if (!isFold && shownWin(shown.forecast.win) > 0) {
    const aims = aimsOf(shown).map((aim) => ({ name: <Inlines inlines={aimName(aim, advice, lang)} />, win: aim.win, points: aim.points }));
    const rows = aims.length > 0 ? aims : [{ name: text.answer.overall, win: shown.forecast.win, points: shown.forecast.points ?? 0 }];
    return (
      <table className="figures">
        <thead><tr><th scope="col">{text.answer.basis.aims}</th><th scope="col"><Inlines inlines={[{ t: "term", id: "winChance" }]} /></th><th scope="col"><Inlines inlines={[{ t: "term", id: "expectedPoints" }]} /></th></tr></thead>
        <tbody>
          {rows.map(({ name, win, points }, i) => <tr key={i} className={i > 0 ? "is-minor" : undefined}><th scope="row">{name}</th><td>{say("win", win)}</td><td>{say("points", points)}</td></tr>)}
          {deals && discardOf(shown) && <tr><th scope="row">{text.answer.basis.dealIn}</th><td>{say("dealIn", shown.forecast.dealInNow)}</td><td /></tr>}
        </tbody>
      </table>
    );
  }
  const pair = comparedWith(study, shown).slice(0, 2);
  return (
    <table className="figures">
      <thead><tr><th aria-label={text.answer.candidates} /><th scope="col">{text.answer.basis.dealIn}</th>{!isFold && <th scope="col"><Inlines inlines={[{ t: "term", id: "ukeire" }]} /></th>}</tr></thead>
      <tbody>
        {pair.map((each, i) => (
          <tr key={each.id} className={i === 0 ? "is-shown" : "is-rival"} onClick={i === 0 ? undefined : () => onPick(each)}>
            <th scope="row"><button className="rival"><Name study={study} candidate={each} isAligned={pair.some(({ id }) => rankOf(study, id))} /></button></th>
            <td>{discardOf(each) ? say("dealIn", each.forecast.dealInNow) : "–"}</td>
            {/* 遠い手ほど受け入れは多くなるので、進み具合が違えば枚数の代わりに進み具合を並べる */}
            {!isFold && <td>{pair.every(({ shanten }) => shanten === each.shanten) ? say("ukeire", each.ukeire.total) : <Inlines inlines={shantenName(each.shanten, lang)} />}</td>}
          </tr>
        ))}
      </tbody>
    </table>
  );
}

type LinesProps = { lines: GuideLine[]; more: ReactNode };

function Lines({ lines: [head, ...rest], more }: LinesProps) {
  return (
    <div className="says">
      <p className="verdict">{head && <Inlines inlines={head.inlines} />}{more}</p>
      {rest.length > 0 && <p>{rest.map(({ inlines }, i) => <span key={i}><Inlines inlines={inlines} /> </span>)}</p>}
    </div>
  );
}

type NameProps = { study: Study; candidate: Candidate; /** 鳴いたあとに切る牌まで書く */ isFull?: boolean; /** 札がなくても、並ぶ行と牌の位置をそろえる */ isAligned?: boolean };

export function Name({ study, candidate, isFull, isAligned }: NameProps) {
  const text = useText();
  const isCompact = useIsCompact();
  const rank = rankOf(study, candidate.id);
  const badge = (isCompact ? text.answer.shortRank : text.answer.rank)(rank ?? 1);
  const [first] = candidate.steps;
  const discarded = first.type === "discard" ? first : null;
  const canRiichi = (face: TileFace) => study.advice.candidates.some(({ steps: [first] }) => first.type === "discard" && first.riichi && first.tile === face);
  return (
    <>
      {(rank || isAligned) && <span className={`ui-badge ${rank === 1 ? "is-advice" : ""} ${rank ? "" : "is-blank"}`} aria-hidden={!rank}>{badge}</span>}
      {discarded && <TileFaceImage face={discarded.tile} />}
      <span>
        {discarded ? text.answer.discardName(discarded.tile, discarded.riichi ? "riichi" : canRiichi(discarded.tile) ? "dama" : null)
          : <Inlines inlines={isFull ? study.explanation.cards[candidate.id]!.title : withoutDiscard(study.explanation.cards[candidate.id]!.title)} />}
      </span>
    </>
  );
}

type SplitProps = { study: Study; onPick: (candidate: Candidate) => void };

/** 推奨、高い手、アガりやすい手が別の牌になるときの、三つまでの候補 */
function Split({ study, onPick }: SplitProps) {
  return (
    <ul className="options">
      {study.guide.options.map(({ candidateId, label, aims, overall }) => {
        const candidate = study.advice.candidates.find(({ id }) => id === candidateId)!;
        return (
          <li key={candidateId} onClick={() => onPick(candidate)}>
            <button className="rival"><Name study={study} candidate={candidate} isAligned /></button>
            <strong><Inlines inlines={label} /></strong>
            <span className="aims"><Inlines inlines={aims} /> </span>
            <span className="overall"><Inlines inlines={overall} /></span>
          </li>
        );
      })}
    </ul>
  );
}

const candidateOf = ({ advice: { brief, candidates } }: Study, shown: Shown) => (shown.kind === "note" ? shown.candidate : candidates.find(({ id }) => id === brief.candidateId)!);
const isSplit = ({ guide }: Study, shown: Shown) => shown.kind === "main" && guide.options.length > 0;

type AnswerProps = { study: Study; shown: Shown; isSizer?: boolean; more: ReactNode; onPick: (candidate: Candidate) => void };

function Answer({ study, shown, isSizer, more, onPick }: AnswerProps) {
  const { guide } = study;
  const box = useFit();
  const candidate = candidateOf(study, shown);
  const hasOptions = isSplit(study, shown);
  // 今アガる手に、確率を並べても100%にしかならない
  const hasFigures = !hasOptions && candidate.plan !== "win";
  return (
    <div ref={box} className={`cardMain ${hasOptions ? "is-split" : ""} ${hasFigures ? "" : "is-plain"} ${isSizer ? "is-sizer" : ""}`}>
      <Lines lines={shown.kind === "note" ? guide.notes[candidate.id]! : guide.lines} more={more} />
      {hasOptions && <Split study={study} onPick={onPick} />}
      {hasFigures && <Figures study={study} shown={candidate} onPick={onPick} />}
    </div>
  );
}

type AnswerBasisProps = { study: Study; shown: Shown; isSizer?: boolean };

function AnswerBasis({ study, shown, isSizer }: AnswerBasisProps) {
  return <Basis study={study} shown={candidateOf(study, shown)} reason={isSplit(study, shown) ? study.guide.reason : []} isSizer={isSizer} />;
}

/** この番に見られるすべての解説 */
const allShown = ({ advice }: Study): Shown[] => [{ kind: "main" }, ...advice.candidates.map((candidate) => ({ kind: "note", candidate }) as const)];
const ignore = () => {};

/** 牌を移るたびに高さが変わらないよう、この番のすべての解説を見えないまま重ね、いちばん高いものに合わせる。牌を移るたびに測り直さないよう、memoで描き直しを止める */
const AnswerSizers = memo(function AnswerSizers({ study }: { study: Study }) {
  const more = <MoreButton isOpen={false} onToggle={ignore} />;
  return (
    <>
      {allShown(study).map((shown, i) => <Answer key={i} study={study} shown={shown} isSizer more={more} onPick={ignore} />)}
      {study.guide.kans.map((lines, i) => <div key={`kan-${i}`} className="cardMain is-plain is-sizer"><Lines lines={lines} more={more} /></div>)}
    </>
  );
});

const BasisSizers = memo(function BasisSizers({ study }: { study: Study }) {
  return (
    <>
      {allShown(study).map((shown, i) => <AnswerBasis key={i} study={study} shown={shown} isSizer />)}
      {study.advice.kans.map((kan, i) => <KanBasis key={`kan-${i}`} study={study} kan={kan} isSizer />)}
    </>
  );
});

type MoreButtonProps = { isOpen: boolean; onToggle: () => void };

function MoreButton({ isOpen, onToggle }: MoreButtonProps) {
  const text = useText().answer.basis;
  return <button className="basisToggle" aria-expanded={isOpen} onClick={onToggle}>{isOpen ? text.close : text.open}</button>;
}

/** 鳴いたあとに切る牌は手牌の上に示しているので、狭い表では繰り返さない */
function withoutDiscard(title: Inline[]): Inline[] {
  const at = title.findIndex((inline) => inline.t === "text" && inline.s.includes("→"));
  if (at < 0) return title;
  const arrow = title[at] as { t: "text"; s: string };
  return [...title.slice(0, at), { t: "text", s: arrow.s.split("→")[0]!.trimEnd() }];
}

type Props = {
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

/** 手牌のすぐ上に出る、ただ一つの解説。根拠は、牌を移っても開いたままにする */
export function StudyCard({ state, shown, kind, action, onEnter, onLeave, onPick }: Props) {
  const text = useText();
  const [isBasisOpen, setBasisOpen] = useState(false);
  useEffect(() => {
    if (!isBasisOpen) return;
    // 手牌は、根拠を開いたまま見比べるために押すので除く
    const close = ({ target }: PointerEvent) => target instanceof Element && !target.closest(".card, .table3d-hand") && setBasisOpen(false);
    // スマホの卓はclickを出さないので、押した瞬間を見る
    document.addEventListener("pointerdown", close, true);
    return () => document.removeEventListener("pointerdown", close, true);
  }, [isBasisOpen]);
  const study = state.kind === "ready" ? state.study : null;
  const kan = study && action ? study.advice.kans.findIndex((each) => isSameKan(each.action, action)) : -1;
  const more = <MoreButton isOpen={isBasisOpen} onToggle={() => setBasisOpen(!isBasisOpen)} />;
  return (
    <aside
      className={`card ui-panel ${study?.advice.kind === "call" ? "is-call" : ""}`}
      aria-label={text.controls.answer}
      // Focus on a button here would make Enter press it instead of discarding the selected tile.
      onPointerDown={(event) => event.preventDefault()}
      onPointerEnter={(event) => event.pointerType === "mouse" && onEnter()}
      onPointerLeave={(event) => event.pointerType === "mouse" && onLeave()}
    >
      {study && isBasisOpen && (shown || kan >= 0) && (
        <div className="basisStage">
          <BasisSizers study={study} />
          {shown ? <AnswerBasis study={study} shown={shown} /> : <KanBasis study={study} kan={study.advice.kans[kan]!} />}
        </div>
      )}
      <div className="cardStage">
        {study && <AnswerSizers study={study} />}
        {study && shown ? <Answer study={study} shown={shown} more={more} onPick={onPick} />
          : study && kan >= 0 ? <div className="cardMain is-plain"><Lines lines={study.guide.kans[kan]!} more={more} /></div>
          : (
            <div className="cardMain is-plain">
              {study ? <div className="says"><h3>{kind && rich(text.actions[kind])}</h3><p>{text.answer.unsupported}</p></div>
                : <p role={state.kind === "failed" ? "alert" : "status"}>{state.kind === "failed" ? text.explainFailed : text.computing}</p>}
            </div>
          )}
      </div>
      <TermNote study={study} candidateId={shown?.kind === "note" ? shown.candidate.id : null} />
    </aside>
  );
}

/** 当てはまる候補がいくつもあれば、最もよいものを見せる */
export function cardCandidates(study: Study, all: Candidate[]): Candidate[] {
  if (all.length < 2) return all;
  const best = bestOf(study, all.map(({ steps: [first] }) => first));
  return best ? [best] : [];
}

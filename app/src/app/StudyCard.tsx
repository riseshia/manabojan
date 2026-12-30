import { useLayoutEffect, useRef } from "react";
import type { TileFace } from "@contract";
import type { Candidate, TileRef } from "../advisor/index";
import type { GuideLine, Inline } from "../explain/index";
import { useText } from "../i18n/LangProvider";
import type { ActionKind } from "../table/types";
import { useIsCompact } from "../ui/device";
import { rich } from "../ui/ruby";
import { Inlines } from "./Inlines";
import { bestOf, columnsOf, rankOf, rivalOf, topIds, valueOf, yakuOf, type Column } from "./ranking";
import type { Study } from "./study";
import type { StudyState } from "./useStudy";
import { TileFaceImage } from "./Tile";

/** カードがいま見せている解説。何も指していなければ推奨の本文、牌や行動を指していればその評価 */
export type Shown = { kind: "main" } | { kind: "note"; candidate: Candidate };

const linesOf = ({ guide }: Study, shown: Shown): GuideLine[] =>
  shown.kind === "main" ? [...guide.lines, ...guide.options.flatMap(({ gain, cost }) => [gain, cost])] : guide.notes[shown.candidate.id]?.lines ?? [];

export function cardEvidence(study: Study, shown: Shown): TileRef[] {
  return linesOf(study, shown).flatMap(({ evidence }) => evidence);
}

/** 大きさの決まったカードに収まるまで、ふりがな、表の順に省く。文は途中で切らない */
const FIT_STEPS = ["is-tight", "is-textOnly"];

function useFit() {
  const box = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const element = box.current!;
    const fit = () => {
      element.classList.remove(...FIT_STEPS);
      for (const step of FIT_STEPS) {
        if (element.scrollHeight <= element.clientHeight + 1) return;
        element.classList.add(step);
      }
    };
    fit();
    addEventListener("resize", fit);
    return () => removeEventListener("resize", fit);
  });
  return box;
}

function ColumnHead({ study, column }: { study: Study; column: Column }) {
  const { columns } = useText().answer;
  if (column === "count" || column === "wait" || column === "shanten" || column === "safety") return columns[column];
  const lines = Object.values(study.explanation.cards).flatMap(({ forecast }) => forecast);
  return <Inlines inlines={lines.find(({ id }) => id === column)!.label} />;
}

function Value({ study, candidate, column }: { study: Study; candidate: Candidate; column: Column }) {
  const value = <Inlines inlines={valueOf(study, candidate, column)} />;
  const han = column === "points" && valueOf(study, candidate, "han");
  if (!han || han.length === 0) return value;
  return (
    <>
      {value}
      {/* 翻数を先に置き、入りきらない役は折り返して隠す */}
      <small className="winShape"><span><Inlines inlines={han} /></span><span><Inlines inlines={yakuOf(study, candidate)} /></span></small>
    </>
  );
}

type VersusProps = { study: Study; candidate: Candidate; rival: Candidate; onRival: (candidate: Candidate) => void };

/** 見ている候補と、文が比べている相手を上下に並べる */
function Versus({ study, candidate, rival, onRival }: VersusProps) {
  const text = useText();
  const pair = [candidate, rival];
  const columns = columnsOf(study, pair);
  return (
    <table className={`versus ${columns.includes("shanten") ? "is-shanten" : ""}`}>
      <colgroup>
        <col />
        {columns.map((column) => <col key={column} className={`is-${column}`} />)}
      </colgroup>
      <thead>
        <tr>
          <th aria-label={text.answer.candidates} />
          {columns.map((column) => <th key={column} scope="col"><ColumnHead study={study} column={column} /></th>)}
        </tr>
      </thead>
      <tbody>
        {pair.map((each) => {
          const name = <Name study={study} candidate={each} />;
          return (
            <tr
              key={each === candidate ? "shown" : "rival"}
              className={each === candidate ? "is-shown" : "is-rival"}
              onClick={each === candidate ? undefined : () => onRival(each)}
            >
              <th scope="row">{each === candidate ? <h3>{name}</h3> : <button className="rival">{name}</button>}</th>
              {columns.map((column) => <td key={column}><Value study={study} candidate={each} column={column} /></td>)}
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}

function Lines({ lines: [head, ...rest], label }: { lines: GuideLine[]; label: string | null }) {
  return (
    <div className="says">
      <p className="verdict">{label && <small className="ui-badge">{label}</small>}{head && <Inlines inlines={head.inlines} />}</p>
      {rest.length > 0 && <p>{rest.map(({ inlines }, i) => <span key={i}><Inlines inlines={inlines} /> </span>)}</p>}
    </div>
  );
}

type NameProps = { study: Study; candidate: Candidate };

function Name({ study, candidate }: NameProps) {
  const text = useText();
  const isCompact = useIsCompact();
  const rank = rankOf(study, candidate.id);
  const [first] = candidate.steps;
  const discarded = first.type === "discard" ? first : null;
  const canRiichi = (face: TileFace) => study.advice.candidates.some(({ steps: [first] }) => first.type === "discard" && first.riichi && first.tile === face);
  return (
    <>
      {rank && <span className={`ui-badge ${rank === 1 ? "is-advice" : ""}`}>{(isCompact ? text.answer.shortRank : text.answer.rank)(rank)}</span>}
      {discarded && <TileFaceImage face={discarded.tile} />}
      <span>
        {discarded ? text.answer.discardName(discarded.tile, discarded.riichi ? "riichi" : canRiichi(discarded.tile) ? "dama" : null)
          : <Inlines inlines={withoutDiscard(study.explanation.cards[candidate.id]!.title)} />}
      </span>
    </>
  );
}

type AnswerProps = { study: Study; shown: Shown; onPick: (candidate: Candidate) => void };

/** 好みで分かれるときの、性格の違う二つの選択肢 */
function Split({ study, onPick }: Omit<AnswerProps, "shown">) {
  return (
    <ul className="options">
      {study.guide.options.map(({ candidateId, label, gain, cost }) => {
        const candidate = study.advice.candidates.find(({ id }) => id === candidateId)!;
        return (
          <li key={candidateId} onClick={() => onPick(candidate)}>
            <button className="rival"><Name study={study} candidate={candidate} /></button>
            <strong>{label}</strong>
            <span className="gain"><Inlines inlines={gain.inlines} /> </span>
            <span className="cost"><Inlines inlines={cost.inlines} /></span>
          </li>
        );
      })}
    </ul>
  );
}

function Answer({ study, shown, onPick }: AnswerProps) {
  const { guide } = study;
  const box = useFit();
  const candidate = shown.kind === "note" ? shown.candidate : study.advice.candidates.find(({ id }) => id === topIds(study)[0])!;
  const rival = rivalOf(study, candidate.id);
  const isSplit = shown.kind === "main" && guide.kind === "split";
  const hasTable = rival !== null && !(shown.kind === "main" && guide.kind !== "clear") && columnsOf(study, [candidate, rival]).length > 0;
  const note = shown.kind === "note" ? guide.notes[candidate.id] : null;
  return (
    <div ref={box} className={`cardMain ${isSplit ? "is-split" : ""} ${hasTable ? "" : "is-plain"}`}>
      <Lines lines={note ? note.lines : guide.lines} label={note?.label ?? null} />
      {isSplit && <Split study={study} onPick={onPick} />}
      {hasTable && <Versus study={study} candidate={candidate} rival={rival} onRival={onPick} />}
    </div>
  );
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
  onPick: (candidate: Candidate) => void;
};

/** 手牌のすぐ上に出る、ただ一つの解説 */
export function StudyCard({ state, shown, kind, onPick }: Props) {
  const text = useText();
  const study = state.kind === "ready" ? state.study : null;
  return (
    <aside
      className={`card ui-panel ${study?.advice.kind === "call" ? "is-call" : ""}`}
      aria-label={text.controls.answer}
      // Focus on a button here would make Enter press it instead of discarding the selected tile.
      onPointerDown={(event) => event.preventDefault()}
    >
      {study && shown ? <Answer study={study} shown={shown} onPick={onPick} /> : (
        <div className="cardMain is-plain">
          {study ? <div className="says"><h3>{kind && rich(text.actions[kind])}</h3><p>{text.answer.unsupported}</p></div>
            : <p role={state.kind === "failed" ? "alert" : "status"}>{state.kind === "failed" ? text.explainFailed : text.computing}</p>}
        </div>
      )}
    </aside>
  );
}

/** 当てはまる候補がいくつもあれば、最もよいものを見せる */
export function cardCandidates(study: Study, all: Candidate[]): Candidate[] {
  if (all.length < 2) return all;
  const best = bestOf(study, all.map(({ steps: [first] }) => first));
  return best ? [best] : [];
}

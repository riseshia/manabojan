import { useLayoutEffect, useRef } from "react";
import type { TileFace } from "@contract";
import type { Candidate, TileRef } from "../advisor/index";
import type { Inline, Sentence } from "../explain/index";
import { useText } from "../i18n/LangProvider";
import type { ActionKind } from "../table/types";
import { useIsCompact } from "../ui/device";
import { rich } from "../ui/ruby";
import { KINDS } from "./Actions";
import { Inlines } from "./Inlines";
import { bestOf, columnsOf, comparedLines, contrastOf, differingFirst, differs, valueOf, yakuOf, type Column } from "./ranking";
import type { Study } from "./study";
import type { StudyState } from "./useStudy";
import { TileFaceImage } from "./Tile";

const MAX_LINES = 2;


/** カードがいま見せている文の根拠 */
export function cardEvidence(study: Study, candidates: Candidate[]): TileRef[] {
  const [only] = candidates;
  if (!only) return [];
  const contrast = contrastOf(study, only.id);
  const { merits, demerits } = study.explanation.cards[only.id]!;
  const lines = [merits, demerits].flatMap((each) => differingFirst(study, each, contrast).slice(0, MAX_LINES));
  return [...(contrast?.sentence ? [contrast.sentence] : []), ...lines].flatMap(({ evidence }) => evidence);
}

type LinesProps = { kind: "pro" | "con"; sentences: Sentence[]; empty: string };

/** カードの大きさを変えずに、入りきる文だけを見せる。どの文も入らないときだけ、途中で切る */
function Lines({ kind, sentences, empty }: LinesProps) {
  const text = useText();
  const list = useRef<HTMLUListElement>(null);
  useLayoutEffect(() => {
    const items = [...list.current!.children] as HTMLElement[];
    const bottom = list.current!.getBoundingClientRect().top + list.current!.clientHeight + 2;
    for (const item of items) {
      item.hidden = true;
      item.classList.remove("is-cut");
    }
    for (const item of items) {
      item.hidden = false;
      item.hidden = item.getBoundingClientRect().bottom > bottom;
    }
    if (items.every(({ hidden }) => hidden)) {
      items[0]!.hidden = false;
      items[0]!.classList.add("is-cut");
    }
  });
  return (
    <section className={`lines is-${kind}`}>
      <h4 aria-label={kind === "pro" ? text.merits : text.demerits}>{kind === "pro" ? "＋" : "−"}</h4>
      <ul ref={list}>
        {sentences.slice(0, MAX_LINES).map((sentence, i) => <li key={i}><Inlines inlines={sentence.inlines} /></li>)}
        {sentences.length === 0 && <li className="is-empty">{empty}</li>}
      </ul>
    </section>
  );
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

type VersusProps = { study: Study; candidate: Candidate; rival: Candidate | null; onRival: (candidate: Candidate) => void };

/** 見ている候補と迷う相手を上下に並べる。二つのカードを行き来して覚えなくても比べられる */
function Versus({ study, candidate, rival, onRival }: VersusProps) {
  const text = useText();
  const isCompact = useIsCompact();
  const pair = rival ? [candidate, rival] : [candidate];
  const columns = columnsOf(study, pair);
  const lines = comparedLines(study);
  const canRiichi = (face: TileFace) => study.advice.candidates.some(({ steps: [first] }) => first.type === "discard" && first.riichi && first.tile === face);
  const isSame = (column: Column) => !differs(study, pair, column);
  return (
    <table className={`versus ${columns.includes("shanten") ? "is-shanten" : ""}`}>
      <colgroup>
        <col />
        {columns.map((column, i) => <col key={i} className={`is-${column}`} />)}
      </colgroup>
      <thead>
        <tr>
          <th aria-label={text.answer.candidates} />
          {columns.map((column, i) => <th key={i} scope="col"><ColumnHead study={study} column={column} /></th>)}
        </tr>
      </thead>
      <tbody>
        {pair.map((each) => {
          const rank = lines.find(({ candidateId }) => candidateId === each.id)?.rank;
          const [first] = each.steps;
          const discarded = first.type === "discard" ? first : null;
          const name = (
            <>
              {rank && <span className={`ui-badge ${rank === 1 ? "is-advice" : ""}`}>{(isCompact ? text.answer.shortRank : text.answer.rank)(rank)}</span>}
              {discarded && <TileFaceImage face={discarded.tile} />}
              <span>
                {discarded ? text.answer.discardName(discarded.tile, discarded.riichi ? "riichi" : canRiichi(discarded.tile) ? "dama" : null)
                  : <Inlines inlines={withoutDiscard(study.explanation.cards[each.id]!.title)} />}
              </span>
            </>
          );
          return (
            <tr
              key={each === candidate ? "shown" : "rival"}
              className={each === candidate ? "is-shown" : "is-rival"}
              onClick={each === candidate ? undefined : () => onRival(each)}
            >
              <th scope="row">{each === candidate ? <h3>{name}</h3> : <button className="rival">{name}</button>}</th>
              {columns.map((column, i) => (
                <td key={i} className={rival && isSame(column) ? "is-same" : undefined}><Value study={study} candidate={each} column={column} /></td>
              ))}
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}

type AnswerProps = { study: Study; candidate: Candidate; onRival: (candidate: Candidate) => void };

function Answer({ study, candidate, onRival }: AnswerProps) {
  const text = useText();
  const { advice, explanation } = study;
  const { merits, demerits } = explanation.cards[candidate.id]!;
  const contrast = contrastOf(study, candidate.id);
  /** 鳴いたあとの打牌まで繰り返すと、続く文が目に入らない */
  const rivalTitle = ({ id, steps: [first] }: Candidate) =>
    first.type === "discard" || first.type === "pass" ? <Inlines inlines={explanation.cards[id]!.title} /> : rich(text.actions[KINDS[first.type]]);
  const rival = contrast && advice.candidates.find(({ id }) => id === contrast.rivalId)!;
  return (
    <>
      <Versus study={study} candidate={candidate} rival={rival} onRival={onRival} />
      {contrast && rival && (
        <p className="contrast">
          <span className={contrast.sentence?.code === "CALL_NO_YAKU" ? "noYaku" : undefined}>
            {contrast.isAboutRival && <small>{rivalTitle(rival)}{text.answer.rivalSuffix}</small>}
            {contrast.sentence ? <Inlines inlines={contrast.sentence.inlines} /> : text.answer.noDifference}
          </span>
        </p>
      )}
      <Lines kind="pro" sentences={differingFirst(study, merits, contrast)} empty={text.answer.noLines} />
      <Lines kind="con" sentences={differingFirst(study, demerits, contrast)} empty={text.answer.noLines} />
    </>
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
  candidates: Candidate[];
  /** 候補の決まらない行動 */
  kind: ActionKind | null;
  onRival: (candidate: Candidate) => void;
};

/** 手牌のすぐ上に出る、ただ一つの解説。一度に一つの牌か行動だけを見せる */
export function StudyCard({ state, candidates, kind, onRival }: Props) {
  const text = useText();
  const [only] = candidates;
  const study = state.kind === "ready" ? state.study : null;
  return (
    <aside
      className={`card ui-panel ${study?.advice.kind === "call" ? "is-call" : ""}`}
      aria-label={text.controls.answer}
      // Focus on a button here would make Enter press it instead of discarding the selected tile.
      onPointerDown={(event) => event.preventDefault()}
    >
      <div className="cardMain">
        {state.kind === "computing" ? <p className="contrast" role="status">{text.computing}</p>
          : !study ? <p className="contrast" role="alert">{text.explainFailed}</p>
          : !only ? (
            <>
              <header>
                <h3>{kind && rich(text.actions[kind])}</h3>
              </header>
              <p className="contrast">{text.answer.unsupported}</p>
            </>
          )
          : <Answer study={study} candidate={only} onRival={onRival} />}
      </div>
    </aside>
  );
}

/** 当てはまる候補がいくつもあれば、最もよいものを見せる */
export function cardCandidates(study: Study, all: Candidate[]): Candidate[] {
  if (all.length < 2) return all;
  const best = bestOf(study, all.map(({ steps: [first] }) => first));
  return best ? [best] : [];
}

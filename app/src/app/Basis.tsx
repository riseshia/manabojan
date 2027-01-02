import { Fragment, type ReactNode } from "react";
import type { PlayerIndex } from "@contract";
import { aimsOf, isFar, rangeOf, shownWin, type Candidate, type Kan, type Metric } from "../advisor/index";
import { aimName, figure, type Inline } from "../explain/index";
import { shapeName, shantenName } from "../explain/names";
import { useLang, useText } from "../i18n/LangProvider";
import { useIsCompact } from "../ui/device";
import { Inlines } from "./Inlines";
import { comparedWith } from "./ranking";
import { Hill, topOf } from "./Scores";
import { discardOf, Name } from "./StudyCard";
import { RiichiRead } from "./RiichiRead";
import { opponentName, type Study } from "./study";
import { faceOf, TileFaceImage } from "./Tile";

type Progress = Pick<Candidate, "shanten" | "ukeire">;
type Column = { key: string; name: ReactNode };
type Row = { label: ReactNode; cells: ReactNode[] };

const points = (value: number): Inline => ({ t: "num", value, unit: "点" });

/** notesは、数えたものの注と、推定したものの注 */
type TableProps = { columns: Column[]; counted: Row[]; estimated: Row[]; notes: [counted: string, estimated: string]; /** 受け入れの牌が多い */ isLong: boolean };

/** スマホの表。候補を列にして、上から順に読む */
function Table({ columns, counted, estimated, notes }: TableProps) {
  const text = useText().answer.basis;
  const separator = { ja: "", ko: " " }[useLang()];
  const groups = [{ title: text.estimated, rows: estimated }, { title: text.counted, rows: counted }].filter(({ rows }) => rows.length > 0);
  return (
    <>
      <table>
        <thead><tr><td />{columns.map(({ key, name }) => <th key={key} scope="col"><span className="rival">{name}</span></th>)}</tr></thead>
        {groups.map(({ title, rows }) => (
          <tbody key={title}>
            <tr className="basisGroup"><th colSpan={columns.length + 1} scope="rowgroup">{title}</th></tr>
            {rows.map(({ label, cells }, i) => <tr key={i}><th scope="row">{label}</th>{cells.map((cell, j) => <td key={j}>{cell}</td>)}</tr>)}
          </tbody>
        ))}
      </table>
      <p className="basisFoot">{notes.join(separator)}</p>
    </>
  );
}

/** 受け入れがこれより多い種類なら、候補の名前の右には一列で入らない */
const MAX_KINDS_BESIDE = 14;

/**
 * PCの表。解説の下は低いが幅はあるので、候補を行にする。上の段が推定した数、下の段が数えたもの。
 * 受け入れの牌が多いときは、下の段を名前の下から始めて、幅いっぱいに並べる
 */
function WideTable({ columns, counted, estimated, notes: [countedNote, estimatedNote], isLong }: TableProps) {
  const text = useText().answer.basis;
  const width = Math.max(1, estimated.length);
  return (
    <>
      <table className="is-wide">
        <thead>
          {estimated.length > 0 && <tr><th>{text.estimated}</th>{estimated.map(({ label }, i) => <th key={i} scope="col">{label}</th>)}</tr>}
          <tr><th colSpan={width + 1}>{text.counted}<span className="basisFoot">{countedNote}</span></th></tr>
        </thead>
        {columns.map(({ key, name }, i) => (
          <tbody key={key}>
            <tr><th rowSpan={isLong ? 1 : 2} scope="rowgroup"><span className="rival">{name}</span></th>{estimated.map(({ cells }, j) => <td key={j}>{cells[i]}</td>)}</tr>
            <tr><td className="basisCounted" colSpan={isLong ? width + 1 : width}>{counted.map(({ label, cells }, j) => <span key={j}><small>{label}</small>{cells[i]}</span>)}</td></tr>
          </tbody>
        ))}
      </table>
      <p className="basisFoot">{estimatedNote}</p>
    </>
  );
}

/** テンパイまでの枚数と、受け入れる牌の一枚ずつの残り */
function useProgressRows(study: Study) {
  const text = useText().answer.basis;
  const { lang } = study.explanation;
  return (list: Progress[]): Row[] => [
    { label: text.toTenpai, cells: list.map(({ shanten }) => (shanten < 0 ? "–" : <Inlines inlines={shanten === 0 ? shantenName(0, lang) : [{ t: "num", value: shanten, unit: "枚" }]} />)) },
    {
      label: list.every(({ shanten }) => shanten <= 0) ? text.waits : <Inlines inlines={[{ t: "term", id: "ukeire" }]} />,
      cells: list.map(({ shanten, ukeire: { tiles, total } }) => (shanten < 0 ? "–" : (
        <>
          <span className="basisTotal"><Inlines inlines={[{ t: "num", value: total, unit: "枚" }]} /></span>{" "}
          <span className="basisTiles">{tiles.map(({ kind, count }) => <span key={kind}><TileFaceImage face={faceOf(kind)} />{count}</span>)}</span>
        </>
      ))),
    },
  ];
}

type BasisProps = { study: Study; shown: Candidate; /** 高さを決めるためだけに、見えないまま重ねる */ isSizer?: boolean };

/** 推奨のもとになった材料。見えている牌から数えた事実と、推定した値を分け、見ている候補と比べる候補を並べる */
export function Basis({ study, shown, isSizer }: BasisProps) {
  const { basis: text, rough, pointRange } = useText().answer;
  const progressRows = useProgressRows(study);
  const { advice, explanation: { lang } } = study;
  const list = comparedWith(study, shown);
  // 比べる相手がなければ、ほかの牌の危険にも触れない
  const threats = [...new Set((list.length > 1 ? advice.candidates : list).flatMap(({ danger }) => danger.map(({ player }) => player)))];
  const hasWin = list.some(({ forecast }) => shownWin(forecast.win) > 0);
  const say = (metric: Metric, value: number) => <Inlines inlines={figure(metric, value, lang)} />;
  const row = (label: ReactNode, cell: (each: Candidate) => ReactNode): Row => ({ label, cells: list.map(cell) });

  function ron(each: Candidate): ReactNode {
    const { shanten, ukeire, value: { min, max, riichi, noYaku }, waits, isFuriten } = each;
    if (shanten !== 0 || ukeire.total === 0) return "–";
    if (noYaku === "all" || max === 0) return text.noYaku;
    if (isFuriten) return text.furiten;
    const wins = waits.flatMap(({ ron }) => (ron.ok && ron.yakuman === 0 ? [ron] : []));
    const same = wins.length > 0 && wins.every(({ han, fu }) => han === wins[0]!.han && fu === wins[0]!.fu) ? wins[0]! : null;
    return (
      <>
        <Inlines inlines={min === max ? [points(min)] : [points(min), { t: "text", s: { ja: "〜", ko: "~" }[lang] }, points(max)]} />
        {" "}{same && <small><Inlines inlines={[{ t: "num", value: same.han, unit: "翻" }, { t: "text", s: " " }, { t: "num", value: same.fu, unit: "符" }]} /></small>}
        {" "}{riichi && !discardOf(each)?.riichi && <small>{text.ifRiichi}</small>}
      </>
    );
  }

  function danger({ danger, steps }: Candidate, player: PlayerIndex): ReactNode {
    const found = danger.find((each) => each.player === player);
    if (!found || steps.at(-1)!.type !== "discard") return "–";
    if (found.label === "genbutsu") return text.safe;
    const open = found.shapes.filter(({ combinations }) => combinations > 0);
    const forms = open.flatMap(({ shape, combinations }, i): Inline[] => [
      ...(i > 0 ? [{ t: "text", s: { ja: "、", ko: ", " }[lang] } as const] : []), shapeName(shape), { t: "text", s: " " }, { t: "num", value: combinations, unit: "通り" }]);
    return forms.length > 0 ? <Inlines inlines={forms} /> : text.noShape;
  }

  function aims(each: Candidate): ReactNode {
    const rows = aimsOf(each);
    if (rows.length === 0) return each.forecast.aims.length === 0 || isFar(each) ? text.undecided : "–";
    return rows.map((aim, i) => (
      <span className="basisAim" key={i}><Inlines inlines={aimName(aim, advice, lang)} /> {say("win", aim.win)}{{ ja: "、", ko: ", " }[lang]}{say("points", aim.points)}</span>
    ));
  }

  /** アガりに向かう候補だけが、分布を持つ */
  const spreadOf = ({ plan, forecast: { spread, win } }: Candidate) => (plan === "fold" || shownWin(win) === 0 ? null : spread);
  const top = topOf(list.flatMap((each) => spreadOf(each) ?? []));

  function expected(each: Candidate): ReactNode {
    const { points, win } = each.forecast;
    const spread = spreadOf(each);
    return (
      <>
        {say("points", shownWin(win) > 0 ? points ?? 0 : 0)}
        {spread && (
          <span className="basisSpread">
            <Hill spread={spread} top={top} points={points ?? undefined} />
            {/* 狭い列では、数の途中ではなく「〜」のあとで折り返す */}
            <small className="basisRange">{pointRange(...rangeOf(spread)).split(/(?<=[〜~])/).map((part) => <Fragment key={part}><span>{part}</span><wbr /></Fragment>)}</small>
            {spread.isRough && <small className="isRough">{rough}</small>}
          </span>
        )}
      </>
    );
  }

  const counted = [
    ...progressRows(list).slice(0, advice.brief.isFold ? 1 : undefined), // 役も待ちも決まっていない手の点数は見積もりなので、数えた事実のほうには出さない
    ...(hasWin && list.some(({ shanten }) => shanten === 0) ? [row(text.ronPoints, ron)] : []),
    // リーチした人に当たる形は、上のスジの一覧が言う
    ...threats.filter((player) => advice.riichiReads.every((read) => read.player !== player)).map((player) => row(text.threat(opponentName(study, player)), (each) => danger(each, player))),
  ];
  const Sheet = useIsCompact() ? Table : WideTable;
  const columns = list.map((each) => ({ key: each.id, name: <Name study={study} candidate={each} /> }));
  const estimated = [
    // 高さが足りない番でも読めるよう、いちばん見たい三つを先に置く
    ...(hasWin ? [
      row(<Inlines inlines={[{ t: "term", id: "winChance" }]} />, ({ forecast }) => say("win", forecast.win)),
      row(<Inlines inlines={[{ t: "term", id: "expectedPoints" }]} />, expected),
    ] : []),
    ...(list.some(discardOf) ? [row(text.dealIn, (each) => (discardOf(each) ? say("dealIn", each.forecast.dealInNow) : "–"))] : []),
    ...(hasWin ? [row(text.aims, aims)] : []),
    row(text.top, ({ forecast }) => say("top", forecast.top)),
  ];
  return (
    <section className={isSizer ? "basis is-sizer" : "basis"} aria-label={text.title}>
      <RiichiRead study={study} shown={shown} />
      <Sheet
        columns={columns} counted={counted} estimated={estimated} isLong={list.some(({ ukeire }) => ukeire.tiles.length > MAX_KINDS_BESIDE)}
        notes={[text.footTiles(advice.wallCount), [...(threats.length > 0 ? [text.footShapes] : []), text.footEstimated].join({ ja: "", ko: " " }[lang])]}
      />
    </section>
  );
}

/** カンは推定をしないので、数えた事実だけを前後で並べる */
export function KanBasis({ study, kan, isSizer }: { study: Study; kan: Kan; isSizer?: boolean }) {
  const text = useText().answer.basis;
  const progressRows = useProgressRows(study);
  const Sheet = useIsCompact() ? Table : WideTable;
  return (
    <section className={isSizer ? "basis is-sizer" : "basis"} aria-label={text.title}>
      <Sheet columns={[{ key: "before", name: text.beforeKan }, { key: "after", name: text.afterKan }]} counted={progressRows([kan.before, kan.after])} estimated={[]} isLong={false} notes={[text.footTiles(study.advice.wallCount), ""]} />
    </section>
  );
}

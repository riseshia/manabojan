import { Fragment, useState, type PointerEvent } from "react";
import type { PlayerIndex } from "@contract";
import type { Candidate, ReasonCode, SafetyLabel, TileRef } from "../advisor/index";
import { type ForecastLine, type RankedLine, type Sentence, type TermId } from "../explain/index";
import { seatName } from "../explain/names";
import { ForecastHeads, FullForecast, MainForecast, isUnderStep, Risk, RiskOverview } from "./Forecast";
import { Inlines, PointedContext, SentenceText, type PointAt } from "./Inlines";
import { useText } from "../i18n/LangProvider";
import { useIsTouch } from "../ui/device";
import { rich } from "../ui/ruby";
import type { Study } from "./study";
import type { StudyState } from "./useStudy";
import { TileFaceImage } from "./Tile";

const MAIN_RANKS = 3;
const MAX_MAIN_ROWS = 5;

const SAFETY_TERMS: Record<SafetyLabel, TermId> = {
  genbutsu: "genbutsu", suji: "suji", kabe: "kabe", katasuji: "katasuji", musuji: "musuji", honor: "jihai",
};

/** 見出しの理由がすでに伝えている数値は、その横で繰り返さない */
const UKEIRE_CODES: readonly ReasonCode[] = ["UKEIRE", "UKEIRE_LESS", "UKEIRE_MORE"];
const SAFETY_CODES: readonly ReasonCode[] = ["GENBUTSU", "SUJI", "KABE", "KATASUJI", "MUSUJI", "HONOR_DANGER"];

/** 推奨を出せない局面では、数値だけを参考として見せ、順位は付けない */
export const hasRanks = ({ explanation }: Pick<Study, "explanation">) => explanation.recommended.length > 0;

/** リーチを受けて守る局面。アガリ率では候補を比べられないので、切る牌の危険度を見せる */
export function isDefense({ advice, explanation }: Study): boolean {
  if (!hasRanks({ explanation }) || !advice.candidates.some(({ danger }) => danger.length > 0)) return false;
  const top = advice.candidates.find(({ id }) => id === explanation.ranking[0]!.candidateId)!;
  return top.plan === "fold" || advice.candidates.every(({ forecast }) => isUnderStep(forecast.win));
}

/** 同じ順位の打牌を1行にまとめる */
export function groupByRank(lines: RankedLine[]): RankedLine[][] {
  return [...new Set(lines.map(({ rank }) => rank))].map((rank) => lines.filter((line) => line.rank === rank));
}

/** 1〜3位と、それ以外。鳴くかどうかの判断では、行動ごとに最もよいものだけを先に見せる */
export function splitRanking(study: Study): { main: RankedLine[]; rest: RankedLine[] } {
  const { advice, explanation } = study;
  const isGrouped = advice.kind === "turn" && isDefense(study);
  const isMain = (line: RankedLine) => (advice.kind === "call" ? line.isBestOfAction : line.rank <= MAIN_RANKS);
  const main = explanation.ranking.filter(isMain).slice(0, isGrouped ? undefined : MAX_MAIN_ROWS);
  const rest = explanation.ranking.filter((line) => !main.includes(line));
  if (!hasRanks({ explanation })) {
    const orderOf = ({ candidateId }: RankedLine) => advice.candidates.findIndex(({ id }) => id === candidateId);
    main.sort((a, b) => orderOf(a) - orderOf(b));
  }
  if (advice.kind === "turn") return { main, rest };
  // The engine ranks every discard after a call, so the actions themselves need their own numbering.
  const ranks = [...new Set(main.map(({ rank }) => rank))].sort((a, b) => a - b);
  return { main: main.map((line) => ({ ...line, rank: ranks.indexOf(line.rank) + 1 })), rest };
}

/** 自分の選択。鳴きは牌を切る前の選択なので、同じ鳴き方の候補がすべて入る */
export type Chosen = { ids: Candidate["id"][]; label: string };

type Props = {
  state: StudyState;
  chosen: Chosen | null;
  onPoint: PointAt;
  /** 根拠の牌を光らせている文 */
  pointed: TileRef[] | null;
  onFocus: (id: Candidate["id"] | null) => void;
  onSettings: () => void;
};

export function Answer({ state, chosen, onPoint, pointed, onFocus, onSettings }: Props) {
  const text = useText();
  return (
    <aside
      className="answer ui-panel"
      aria-label={text.answer.title}
      // Focus on a button here would make Enter press it instead of discarding the selected tile.
      onPointerDown={(e) => e.preventDefault()}
    >
      <div className="answerBody" onScroll={() => onPoint(null)}>
        {state.kind === "computing" ? <p role="status">{text.computing}</p>
          : state.kind === "failed" ? <p role="alert">{text.explainFailed}</p>
          : <PointedContext value={pointed}><Ready study={state.study} chosen={chosen} onPoint={onPoint} onFocus={onFocus} /></PointedContext>}
        <button className="settingsButton ui-button" onClick={onSettings}>{text.settings.title}</button>
      </div>
    </aside>
  );
}

function Ready({ study, chosen, onPoint, onFocus }: Pick<Props, "chosen" | "onPoint" | "onFocus"> & { study: Study }) {
  const text = useText();
  const { answer: say } = text;
  const { advice, explanation } = study;
  const { forecast, discardVerdict, planVerdict, goal, summary, ranking, cards, notices } = explanation;
  const [opened, setOpened] = useState<string | null>(null);
  const isTouch = useIsTouch();
  const { main, rest } = splitRanking(study);
  const isMine = ({ candidateId }: RankedLine) => chosen?.ids.includes(candidateId) ?? false;
  const all = [...main, ...rest];
  const mine = all.find(isMine);
  const isCall = advice.kind === "call";
  const isAgreed = mine?.rank === 1 && hasRanks(study);
  const isRisk = isDefense(study);
  const isCompared = mine !== undefined && !isAgreed && hasRanks(study);
  const isNoticeFirst = !hasRanks(study) || advice.standardTop !== null;
  const conditions = ranking.flatMap((line) => cards[line.candidateId]!.conditions.map((condition) => ({ line, condition })));

  function toggle(id: string) {
    const next = opened === id ? null : id;
    setOpened(next);
    // マウスなら行に重ねただけで牌を示す。指では、開いた行の牌を示す
    if (isTouch) onFocus(next);
  }
  const rowOf = (lines: RankedLine[], badge: string | null) => {
    const [line] = lines;
    const id = line!.candidateId;
    return (
      <Row
        key={id}
        lines={lines}
        badge={badge}
        study={study}
        isMine={lines.some(isMine)}
        isRisk={isRisk}
        base={line === main[0] || (isCompared && line !== mine) ? null : forecast}
        isOpen={opened === id}
        onToggle={() => toggle(id)}
        onPoint={onPoint}
        onFocus={onFocus}
      />
    );
  };
  const rowsOf = (lines: RankedLine[]) => (isRisk && !isCall ? groupByRank(lines) : lines.map((line) => [line]));
  const columns = isRisk ? "columns is-risk" : "columns";
  const badgeOf = ({ rank }: RankedLine) => (hasRanks(study) ? say.rank(rank) : say.reference);
  const noticeList = notices.length > 0 && (
    <div className="notices">
      {notices.map((notice, i) => <p key={i} className="ui-sub"><SentenceText sentence={notice} /></p>)}
    </div>
  );

  return (
    <>
      <p className="verdict"><span><Inlines inlines={discardVerdict} /></span>{planVerdict && <span><Inlines inlines={planVerdict} /></span>}{advice.isProvisional && hasRanks(study) && <span>{say.provisional}</span>}</p>
      {isNoticeFirst && noticeList}
      <section>
        {isRisk && !chosen && <RiskOverview lines={forecast} />}
        {forecast.length > 0 && (
          <div className={`${columns} ui-sub`}>
            <span>
              <small className="basis">{text.estimated}</small> {say.cpuOnly}
            </span>
            <ForecastHeads isRisk={isRisk} />
          </div>
        )}
        {(chosen || (forecast.length > 0 && !isRisk)) && (
          <div className={`${columns} now`}>
            {chosen ? (
              <span>
                <span className="ui-badge is-pick">{say.chosen}</span>
                <strong>{mine && !isCall ? <Inlines inlines={mine.title} /> : rich(chosen.label)}</strong>
                {mine && hasRanks(study) && !isCall && <span className="ui-sub"> {say.rank(mine.rank)}</span>}
              </span>
            ) : <span>{say.now}</span>}
            {isRisk && mine && <Risk candidates={[candidateOf(advice, mine)]} />}
            {!isRisk && (mine || !chosen) && <MainForecast lines={mine ? cards[mine.candidateId]!.forecast : forecast} base={isCompared ? forecast : null} />}
          </div>
        )}
        <ol className="ranking">
          {rowsOf(main).map((lines) => rowOf(lines, badgeOf(lines[0]!)))}
          {mine && !main.includes(mine) && rowOf([mine], isCall ? null : badgeOf(mine))}
        </ol>
      </section>
      {!isNoticeFirst && noticeList}
      <p className="ui-sub"><SentenceText sentence={goal} hasLabel /></p>
      <details>
        <summary>{say.details}</summary>
        {summary.map((sentence, i) => <p key={i}><SentenceText sentence={sentence} onPoint={onPoint} hasLabel /></p>)}
      </details>
      {conditions.length > 0 && (
        <details>
          <summary>{say.conditions}</summary>
          {conditions.map(({ line, condition }, i) => (
            <p key={i}><SentenceText sentence={condition} hasLabel /><br />→ <Inlines inlines={line.title} /></p>
          ))}
        </details>
      )}
      {rest.length > 0 && (
        <details>
          <summary>{isCall ? say.otherDiscards : hasRanks(study) ? say.otherRanks : say.otherCandidates}</summary>
          <ol className="ranking">{rowsOf(rest.filter((line) => line !== mine)).map((lines) => rowOf(lines, isCall ? null : badgeOf(lines[0]!)))}</ol>
        </details>
      )}
      {advice.unrated.length > 0 && <p className="ui-sub">{rich(say.unrated)}</p>}
    </>
  );
}

const candidateOf = (advice: Study["advice"], line: RankedLine) => advice.candidates.find(({ id }) => id === line.candidateId)!;

type RowProps = Pick<Props, "onPoint" | "onFocus"> & {
  /** 2つ以上なら、同じ順位の打牌をまとめた行 */
  lines: RankedLine[];
  badge: string | null;
  study: Study;
  isMine: boolean;
  isRisk: boolean;
  base: ForecastLine[] | null;
  isOpen: boolean;
  onToggle: () => void;
};
function Row({ lines, badge, study, isMine, isRisk, base, isOpen, onToggle, onPoint, onFocus }: RowProps) {
  const text = useText();
  const { advice, explanation } = study;
  const [line] = lines;
  const candidates = lines.map((each) => candidateOf(advice, each));
  const isGroup = lines.length > 1;
  const isTop = badge !== null && line!.rank === 1 && hasRanks({ explanation });
  const focusOn = ({ candidateId }: RankedLine) => ({
    onPointerEnter: (event: PointerEvent) => event.pointerType === "mouse" && onFocus(candidateId),
    onPointerLeave: (event: PointerEvent) => event.pointerType === "mouse" && onFocus(null),
  });
  return (
    <li className={isMine ? "ui-inset is-mine" : "ui-inset"} {...(isGroup ? {} : focusOn(line!))}>
      <button className={isRisk ? "row columns is-risk" : "row columns"} aria-expanded={isOpen} onClick={onToggle}>
        <span className="rowHead">
          {badge && <span className={`ui-badge ${isTop ? "is-advice" : ""}`}>{badge}</span>}
          {isGroup ? <GroupTitle candidates={candidates} /> : <Title line={line!} candidate={candidates[0]!} />}
        </span>
        {isRisk ? <Risk candidates={candidates} /> : <MainForecast lines={explanation.cards[line!.candidateId]!.forecast} base={base} />}
      </button>
      {isGroup
        ? <p className="headline"><SafetySummary candidates={candidates} dealer={advice.dealer} /><small className="basis">{text.calculated}</small></p>
        : <Headline line={line!} study={study} isRisk={isRisk} onPoint={onPoint} />}
      {isOpen && lines.map((each, i) => (
        <div key={each.candidateId} className="card" {...(isGroup ? focusOn(each) : {})}>
          {isGroup && (
            <>
              <Title line={each} candidate={candidates[i]!} />
              <Headline line={each} study={study} isRisk={isRisk} onPoint={onPoint} />
            </>
          )}
          <Card card={explanation.cards[each.candidateId]!} base={base} onPoint={onPoint} />
        </div>
      ))}
    </li>
  );
}

function Title({ line, candidate: { steps: [first] } }: { line: RankedLine; candidate: Candidate }) {
  return <strong>{first.type === "discard" && <TileFaceImage face={first.tile} />}<Inlines inlines={line.title} /></strong>;
}

function GroupTitle({ candidates }: { candidates: Candidate[] }) {
  const text = useText();
  const faces = candidates.flatMap(({ steps: [first] }) => (first.type === "discard" ? [first] : []));
  return (
    <strong>
      {faces.map(({ tile, riichi }, i) => (
        <Fragment key={i}>{i > 0 && text.listDot}<Inlines inlines={[{ t: "tile", face: tile }]} />{riichi && text.answer.riichiSuffix}<wbr /></Fragment>
      ))}
    </strong>
  );
}

type HeadlineProps = Pick<Props, "onPoint"> & { line: RankedLine; study: Study; isRisk: boolean };
function Headline({ line, study: { advice, hints }, isRisk, onPoint }: HeadlineProps) {
  const text = useText();
  const candidate = candidateOf(advice, line);
  const { headline } = line;
  const isAbout = (codes: readonly ReasonCode[]) => headline.code !== null && codes.includes(headline.code);
  return (
    <p className="headline">
      <span className={hints[line.candidateId]!.noYaku ? "noYaku" : undefined}><SentenceText sentence={headline} onPoint={onPoint} hasLabel /></span>
      {!isRisk && candidate.plan !== "win" && !isAbout(UKEIRE_CODES) && (
        <span className="ui-sub">{candidate.shanten === 0 ? text.waits : text.ukeire}{text.wordGap}{text.tileCount(candidate.ukeire.total)}</span>
      )}
      {(candidate.danger.length > 1 || !isAbout(SAFETY_CODES)) && <SafetySummary candidates={[candidate]} dealer={advice.dealer} />}
    </p>
  );
}

/** リーチした人ごとの安全度。同じ順位でも根拠は違うことがあるので、種類ごとに並べる */
function SafetySummary({ candidates, dealer }: { candidates: Candidate[]; dealer: PlayerIndex }) {
  const text = useText();
  const [first] = candidates;
  return first!.danger.map(({ player }) => {
    const dangers = candidates.flatMap(({ danger }) => danger.filter((each) => each.player === player));
    return (
      <span key={player} className="ui-sub">
        {first!.danger.length > 1 && <><Inlines inlines={[seatName(player, dealer)]} />{text.answer.againstSuffix}</>}
        {[...new Set(dangers.map(({ label }) => label))].map((label, i) => {
          const counts = dangers.filter((each) => each.label === label).map(({ combinations }) => combinations);
          const [min, max] = [Math.min(...counts), Math.max(...counts)];
          return (
            <Fragment key={label}>
              {i > 0 && text.listComma}
              <Inlines inlines={[{ t: "term", id: SAFETY_TERMS[label] }]} />
              {label !== "genbutsu" && text.answer.combinations(min, max)}
            </Fragment>
          );
        })}
      </span>
    );
  });
}

type CardProps = Pick<Props, "onPoint"> & { card: Study["explanation"]["cards"][string]; base: ForecastLine[] | null };
function Card({ card, base, onPoint }: CardProps) {
  const text = useText();
  return (
    <>
      <CardLines title={text.merits} sentences={card.merits} onPoint={onPoint} />
      <CardLines title={text.demerits} sentences={card.demerits} onPoint={onPoint} />
      <FullForecast lines={card.forecast} base={base} />
      <CardLines title={text.safety} sentences={card.safety} onPoint={onPoint} />
    </>
  );
}

function CardLines({ title, sentences, onPoint }: { title: string; sentences: Sentence[]; onPoint: PointAt }) {
  if (sentences.length === 0) return null;
  return (
    <section>
      <h4 className="ui-sub">{title}</h4>
      <ul>{sentences.map((sentence, i) => <li key={i}><SentenceText sentence={sentence} onPoint={onPoint} hasLabel /></li>)}</ul>
    </section>
  );
}

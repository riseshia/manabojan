import { useState } from "react";
import type { Candidate, SafetyLabel } from "../advisor/index";
import { type RankedLine, type Sentence, type TermId } from "../explain/index";
import { seatName } from "../explain/names";
import { Inlines, SentenceText, type PointAt } from "./Inlines";
import type { Study } from "./study";
import type { StudyState } from "./useStudy";
import { TileFaceImage, term } from "./Tile";

const MAIN_RANKS = 3;
const MAX_MAIN_ROWS = 5;

const SAFETY_TERMS: Record<SafetyLabel, TermId> = {
  genbutsu: "genbutsu", suji: "suji", kabe: "kabe", katasuji: "katasuji", musuji: "musuji", honor: "jihai",
};

/** 推奨を出せない局面では、数値だけを参考として見せ、順位は付けない */
export const hasRanks = ({ explanation }: Pick<Study, "explanation">) => explanation.recommended.length > 0;

/** 1〜3位と、それ以外。鳴くかどうかの判断では、行動ごとに最もよいものだけを先に見せる */
export function splitRanking({ advice, explanation }: Study): { main: RankedLine[]; rest: RankedLine[] } {
  const isMain = (line: RankedLine) => (advice.kind === "call" ? line.isBestOfAction : line.rank <= MAIN_RANKS);
  const main = explanation.ranking.filter(isMain).slice(0, MAX_MAIN_ROWS);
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
  onFocus: (id: Candidate["id"] | null) => void;
  onSettings: () => void;
};

export function Answer({ state, chosen, onPoint, onFocus, onSettings }: Props) {
  return (
    <aside
      className="answer ui-panel"
      aria-label="解説"
      // Focus on a button here would make Enter press it instead of discarding the selected tile.
      onPointerDown={(e) => e.preventDefault()}
    >
      <div className="answerBody" onScroll={() => onPoint(null)}>
        {state.kind === "computing" ? <p role="status">計算中</p>
          : state.kind === "failed" ? <p role="alert">解説を計算できませんでした。</p>
          : <Ready study={state.study} chosen={chosen} onPoint={onPoint} onFocus={onFocus} />}
        <button className="settingsButton ui-button" onClick={onSettings}>打ち方の設定</button>
      </div>
    </aside>
  );
}

function Ready({ study, chosen, onPoint, onFocus }: Pick<Props, "chosen" | "onPoint" | "onFocus"> & { study: Study }) {
  const { advice, explanation } = study;
  const { recommended, discardVerdict, planVerdict, goal, summary, ranking, cards, notices } = explanation;
  const [opened, setOpened] = useState<string | null>(null);
  const { main, rest } = splitRanking(study);
  const isMine = ({ candidateId }: RankedLine) => chosen?.ids.includes(candidateId) ?? false;
  const all = [...main, ...rest];
  const mine = all.find(isMine);
  const isCall = advice.kind === "call";
  const hasThreat = advice.candidates.some(({ danger }) => danger.length === 1);
  const isAgreed = mine?.rank === 1 && hasRanks(study);
  const isNoticeFirst = !hasRanks(study) || advice.standardTop !== null;
  const conditions = ranking.flatMap((line) => cards[line.candidateId]!.conditions.map((condition) => ({ line, condition })));

  const rowOf = (line: RankedLine, badge: string | null) => (
    <Row
      key={line.candidateId}
      line={line}
      badge={badge}
      hasThreat={hasThreat}
      study={study}
      isMine={isMine(line)}
      isOpen={opened === line.candidateId}
      onToggle={() => setOpened(opened === line.candidateId ? null : line.candidateId)}
      onPoint={onPoint}
      onFocus={onFocus}
    />
  );
  const badgeOf = ({ rank }: RankedLine) => (hasRanks(study) ? `推奨${rank}位` : "参考");
  const noticeList = notices.length > 0 && (
    <div className="notices">
      {notices.map((notice, i) => <p key={i} className="ui-sub"><SentenceText sentence={notice} /></p>)}
    </div>
  );

  return (
    <>
      <dl className="versus">
        {recommended.length === 1 && (
          <div>
            <dt className="ui-sub">{isCall ? "推奨" : "推奨打牌"}</dt>
            <dd>{recommended.map((title, i) => <span key={i}><Inlines inlines={title} /></span>)}</dd>
          </div>
        )}
        {chosen && (
          <div>
            <dt className="ui-sub">あなたの選択</dt>
            <dd>
              {mine && advice.kind === "turn" ? <Inlines inlines={mine.title} /> : chosen.label}
              {isAgreed && <span className="ui-badge is-pick">一致</span>}
              {mine && !isAgreed && !isCall && hasRanks(study) && <span className="ui-badge">{mine.rank}位</span>}
            </dd>
          </div>
        )}
      </dl>
      <p className="verdict"><span><Inlines inlines={discardVerdict} /></span>{planVerdict && <span><Inlines inlines={planVerdict} /></span>}</p>
      {isNoticeFirst && noticeList}
      <section>
        <div className={hasThreat ? "columns has-threat ui-sub" : "columns ui-sub"}>
          <span>{advice.isProvisional && hasRanks(study) && <>順位は暫定<small className="basis">推定</small></>}</span>
          <span>受け入れ</span>
          {hasThreat && <span>安全度</span>}
        </div>
        <ol className="ranking">
          {main.map((line) => rowOf(line, badgeOf(line)))}
          {mine && !main.includes(mine) && rowOf(mine, isCall ? null : badgeOf(mine))}
        </ol>
      </section>
      <p className="ui-sub"><SentenceText sentence={goal} hasLabel /></p>
      <details>
        <summary>くわしい理由</summary>
        {summary.map((sentence, i) => <p key={i}><SentenceText sentence={sentence} onPoint={onPoint} hasLabel /></p>)}
      </details>
      {conditions.length > 0 && (
        <details>
          <summary>推奨が変わる条件</summary>
          {conditions.map(({ line, condition }, i) => (
            <p key={i}><SentenceText sentence={condition} hasLabel /><br />→ <Inlines inlines={line.title} /></p>
          ))}
        </details>
      )}
      {rest.length > 0 && (
        <details>
          <summary>{isCall ? "鳴いたあとのほかの切り方" : hasRanks(study) ? "ほかの順位" : "ほかの候補"}</summary>
          <ol className="ranking">{rest.filter((line) => line !== mine).map((line) => rowOf(line, isCall ? null : badgeOf(line)))}</ol>
        </details>
      )}
      {!isNoticeFirst && noticeList}
      {advice.unrated.length > 0 && <p className="ui-sub">カンと{term("九種九牌", "キュウシュキュウハイ")}は、まだ順位に入っていません。</p>}
    </>
  );
}

type RowProps = Pick<Props, "onPoint" | "onFocus"> & {
  line: RankedLine;
  badge: string | null;
  hasThreat: boolean;
  study: Study;
  isMine: boolean;
  isOpen: boolean;
  onToggle: () => void;
};
function Row({ line, badge, hasThreat, study: { advice, explanation, hints }, isMine, isOpen, onToggle, onPoint, onFocus }: RowProps) {
  const candidate = advice.candidates.find(({ id }) => id === line.candidateId)!;
  const card = explanation.cards[line.candidateId]!;
  const [first] = candidate.steps;
  const isTop = badge !== null && line.rank === 1 && hasRanks({ explanation });
  return (
    <li
      className={isMine ? "ui-inset is-mine" : "ui-inset"}
      onPointerEnter={() => onFocus(line.candidateId)}
      onPointerLeave={() => onFocus(null)}
    >
      <button className={hasThreat ? "row has-threat" : "row"} aria-expanded={isOpen} onClick={onToggle}>
        <span className="rowHead">
          {badge && <span className={`ui-badge ${isTop ? "is-advice" : ""}`}>{badge}</span>}
          <strong>{first.type === "discard" && <TileFaceImage face={first.tile} />}<Inlines inlines={line.title} /></strong>
        </span>
        {candidate.plan !== "win" && (
          <span className="ui-sub">{candidate.shanten === 0 && "待ち"}<b className="ui-digits">{candidate.ukeire.total}</b>枚</span>
        )}
        {candidate.danger.length > 0 && (
          <span className={candidate.danger.length > 1 ? "safeties ui-sub" : "ui-sub"}>
            {candidate.danger.map(({ player, label, combinations }) => (
              <span key={player} className="safety">
                {candidate.danger.length > 1 && <Inlines inlines={[seatName(player, advice.dealer)]} />}
                <Inlines inlines={[{ t: "term", id: SAFETY_TERMS[label] }]} />
                {label !== "genbutsu" && <span><b className="ui-digits">{combinations}</b>通り</span>}
              </span>
            ))}
          </span>
        )}
      </button>
      <p className={hints[line.candidateId]!.noYaku ? "headline noYaku" : "headline"}>
        <SentenceText sentence={line.headline} onPoint={onPoint} hasLabel />
      </p>
      {isOpen && (
        <div className="card">
          <CardLines title="メリット" sentences={card.merits} onPoint={onPoint} />
          <CardLines title="デメリット" sentences={card.demerits} onPoint={onPoint} />
          <CardLines title="安全度" sentences={card.safety} onPoint={onPoint} />
        </div>
      )}
    </li>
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

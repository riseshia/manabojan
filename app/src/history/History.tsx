import { useState } from "react";
import type { Opened } from "../app/App";
import { openGame } from "../app/game";
import { drawSummary } from "../app/Result";
import { namesFrom } from "../cpu/characters";
import { useLang, useText } from "../i18n/LangProvider";
import type { MatchMode } from "../match/match";
import { standingsOf } from "../match/match";
import { rich } from "../ui/ruby";
import { decisionsOf, restoreMatch, type RestoredMatch, type RestoredRound, type SavedMatch } from "./record";
import "../ui/theme.css";
import "./history.css";

type Props = {
  matches: SavedMatch[];
  isRubyOn: boolean;
  /** 選んだ対局。nullなら一覧 */
  startedAt: number | null;
  onMatch: (startedAt: number) => void;
  onReplay: (mode: MatchMode, opened: Opened) => void;
  onBack: () => void;
};

export function History({ matches, isRubyOn, startedAt, onMatch, onReplay, onBack }: Props) {
  const text = useText();
  const { history: say } = text;
  const [restored] = useState(() => matches.map(restoreMatch).filter((match) => match !== null));
  const chosen = restored.find((match) => match.startedAt === startedAt);
  return (
    <main className={isRubyOn ? "lobby ui" : "lobby ui is-ruby-off"}>
      <div className="lobbyFelt"><section className="historyPanel ui-panel" aria-label={say.title}>
        {chosen ? (
          <Rounds match={chosen} onReplay={onReplay} />
        ) : (
          <>
            <h1 className="ui-title">{say.title}</h1>
            {restored.length === 0 && <p>{say.empty}</p>}
            <ol className="historyList">
              {restored.map((match) => (
                <li key={match.startedAt}>
                  <button className="historyRow ui-inset" onClick={() => onMatch(match.startedAt)}><MatchHead match={match} /></button>
                </li>
              ))}
            </ol>
          </>
        )}
        <div className="historyFoot"><button className="ui-button" onClick={onBack}>{say.back}</button></div>
      </section></div>
    </main>
  );
}

function MatchHead({ match: { startedAt, mode, me, rounds, step } }: { match: RestoredMatch }) {
  const lang = useLang();
  const text = useText();
  const { result, start } = rounds.at(-1)!;
  // 最後の順位の点数には、残った供託が入る
  const standings = step.kind === "end" ? step.standings : standingsOf(result.scores);
  const place = standings.findIndex(({ player }) => player === me);
  return (
    <>
      <span className="ui-sub">{new Intl.DateTimeFormat(lang, { dateStyle: "medium", timeStyle: "short" }).format(startedAt)}</span>
      <span className="historyMode">{rich(text.menu.modes[mode])}{step.kind === "next" && <span className="ui-badge">{text.history.unfinished}</span>}</span>
      {/* 一局戦には順位がないので、精算の窓と同じく増減だけを見せる */}
      <span className="historyScore">
        {mode === "east" && <b>{text.standings.place(place + 1)}</b>}
        {mode === "east" ? <span><b className="ui-digits">{text.amount(standings[place]!.score)}</b>{text.pointUnit}</span> : <Delta points={result.scores[me] - start.scores[me]} />}
      </span>
    </>
  );
}

function Rounds({ match, onReplay }: { match: RestoredMatch; onReplay: Props["onReplay"] }) {
  const lang = useLang();
  const text = useText();
  const { me, mode, rounds, opponents } = match;
  const seated = [text.me, ...namesFrom(opponents, me, lang)];
  const names = [0, 1, 2, 3].map((player) => seated[(player - me + 4) % 4]!);
  function open(restored: RestoredRound) {
    const round = decisionsOf(me, restored);
    onReplay(mode, { game: openGame(restored.state, me, opponents), round, saved: restored.saved, replayed: { round, index: 0 } });
  }
  return (
    <>
      <header className="historyHead"><MatchHead match={match} /></header>
      <h2 className="ui-sub">{text.history.chooseRound}</h2>
      <ol className="historyList">
        {rounds.map((round) => {
          const { start, result } = round;
          return (
            <li key={`${start.roundWind}-${start.roundNumber}-${start.honba}`}>
              <button className="historyRow is-round ui-inset" disabled={decisionsOf(me, round).decisions.length === 0} onClick={() => open(round)}>
                <b>{text.round(start.roundWind, start.roundNumber)}{start.honba > 0 && <span className="ui-sub"> {start.honba}{rich(text.result.honba)}</span>}</b>
                <span className="historyOutcome">{outcomeLines(round, names, text).map((line) => <span key={line}>{rich(line)}</span>)}</span>
                <span className="historyDeltas">
                  {[0, 1, 2, 3].map((offset) => {
                    const player = (me + offset) % 4;
                    return <span key={offset}><span className="ui-sub">{names[player]}</span><Delta points={result.deltas[player]!} /></span>;
                  })}
                </span>
              </button>
            </li>
          );
        })}
      </ol>
    </>
  );
}

function outcomeLines({ result: { outcome } }: RestoredRound, names: string[], text: ReturnType<typeof useText>): string[] {
  if (outcome.type !== "win") return [`${text.result.draw}${text.listDot}${drawSummary(outcome, names, text.result)}`];
  return outcome.wins.map(({ winner, from }) => (from === null ? text.history.tsumo(names[winner]!) : text.history.ron(names[winner]!, names[from]!)));
}

function Delta({ points }: { points: number }) {
  const text = useText();
  return <b className={points < 0 ? "ui-digits is-minus" : "ui-digits"}>{points > 0 && "+"}{text.amount(points)}</b>;
}

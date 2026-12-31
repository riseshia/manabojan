import type { Action, PlayerIndex, PlayerView } from "@contract";
import type { RoundStart, Standing } from "../match/match";
import { useText } from "../i18n/LangProvider";
import type { Hands } from "./scene";
import { rich } from "../ui/ruby";

/** 終わった自分の決定。解説はviewだけから作り、handsは振り返りで相手の手を開くときにだけ使う */
type Decision = { view: PlayerView; action: Action; hands: Hands };
export type Round = { start: RoundStart; decisions: Decision[] };

type Props = {
  standings: Standing[];
  /** 1着の点数に加えた、場に残っていた供託 */
  deposits: number;
  me: PlayerIndex;
  /** 自分、下家、対面、上家の順 */
  names: string[];
  rounds: Round[];
  onReplay: (round: Round) => void;
  onRestart: () => void;
  onExit: () => void;
};

export function FinalStandings({ standings, deposits, me, names, rounds, onReplay, onRestart, onExit }: Props) {
  const text = useText();
  const { standings: say } = text;
  return (
    <div className="result-scrim ui-scrim ui">
      <section className="standings ui-panel" aria-label={say.title}>
        <h2 className="ui-title">{say.title}</h2>
        <ol>
          {standings.map(({ player, score }, i) => (
            <li key={player} className={player === me ? "ui-inset is-me" : "ui-inset"}>
              <strong className="ui-title">{say.place(i + 1)}</strong>
              <span className="ui-title">{names[(player - me + 4) % 4]}</span>
              <span><b className="ui-digits">{text.amount(score)}</b>{text.pointUnit}</span>
            </li>
          ))}
        </ol>
        {deposits > 0 && <p className="ui-sub">{rich(say.deposits(deposits))}</p>}
        <div>
          <h3 className="ui-sub">{say.chooseRound}</h3>
          <div className="standings-rounds">
            {rounds.map((round, i) => (
              <button key={i} className="ui-button" disabled={round.decisions.length === 0} onClick={() => onReplay(round)}>
                {text.round(round.start.roundWind, round.start.roundNumber)}
                {round.start.honba > 0 && <span>{round.start.honba}{rich(text.result.honba)}</span>}
              </button>
            ))}
          </div>
        </div>
        <div className="result-foot">
          <button className="ui-button" onClick={onExit}>{say.toTitle}</button>
          <button className="ui-button is-main" onClick={onRestart}>{say.again}</button>
        </div>
      </section>
    </div>
  );
}

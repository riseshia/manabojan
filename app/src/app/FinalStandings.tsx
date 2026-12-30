import type { Action, PlayerIndex, PlayerView } from "@contract";
import type { RoundStart, Standing } from "../match/match";
import { roundName } from "./scene";
import { term } from "./Tile";

/** 終わった自分の決定。振り返りでも、そのとき見えていたものだけを使う */
type Decision = { view: PlayerView; action: Action };
export type Round = { start: RoundStart; decisions: Decision[] };

type Props = {
  standings: Standing[];
  /** 1着の点数に加えた、場に残っていた供託 */
  deposits: number;
  me: PlayerIndex;
  rounds: Round[];
  onReplay: (round: Round) => void;
  onRestart: () => void;
  onExit: () => void;
};

export function FinalStandings({ standings, deposits, me, rounds, onReplay, onRestart, onExit }: Props) {
  return (
    <div className="result-scrim ui-scrim ui">
      <section className="standings ui-panel" aria-label="最終順位">
        <h2 className="ui-title">最終順位</h2>
        <ol>
          {standings.map(({ player, score }, i) => (
            <li key={player} className={player === me ? "ui-inset is-me" : "ui-inset"}>
              <strong className="ui-title">{i + 1}着</strong>
              <span className="ui-title">{player === me ? "あなた" : `CPU ${(player - me + 4) % 4}`}</span>
              <span><b className="ui-digits">{score}</b>点</span>
            </li>
          ))}
        </ol>
        {deposits > 0 && <p className="ui-sub">1着の点数は、残った{term("供託", "キョウタク")}{deposits}点を含みます。</p>}
        <div>
          <h3 className="ui-sub">局を選んで振り返る</h3>
          <div className="standings-rounds">
            {rounds.map((round, i) => (
              <button key={i} className="ui-button" disabled={round.decisions.length === 0} onClick={() => onReplay(round)}>
                {roundName(round.start)}
                {round.start.honba > 0 && <span>{round.start.honba}{term("本場", "ホンバ")}</span>}
              </button>
            ))}
          </div>
        </div>
        <div className="result-foot">
          <button className="ui-button" onClick={onExit}>タイトルへ</button>
          <button className="ui-button is-main" onClick={onRestart}>もう一度対局する</button>
        </div>
      </section>
    </div>
  );
}

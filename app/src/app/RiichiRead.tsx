import { useState } from "react";
import type { PlayerIndex } from "@contract";
import type { Candidate } from "../advisor/index";
import { isOpen, type Line, type RiichiRead as Read } from "../advisor/ryanmen";
import { kindOf } from "../advisor/tiles";
import { riichiReadLines } from "../explain/riichiRead";
import { useText } from "../i18n/LangProvider";
import { Inlines } from "./Inlines";
import { discardOf } from "./StudyCard";
import { opponentName, type Study } from "./study";
import { faceOf, TileFaceImage } from "./Tile";

const SUITS = [0, 1, 2] as const;
const LINES_BY_SUIT = 6;

type Props = { study: Study; shown: Candidate };

/** リーチした人に残っている両面と、消えた両面の理由。見ている牌が残った両面に当たれば、それを目立たせる */
export function RiichiRead({ study, shown }: Props) {
  const text = useText().answer.read;
  const { riichiReads, brief } = study.advice;
  const [picked, setPicked] = useState<PlayerIndex | null>(null);
  const risk = brief.effects[shown.id]?.risk;
  // 解説が先に名前を出す人から見せる
  const told = risk?.code === "THREAT" ? risk.worst ?? risk.hits[0]!.player : null;
  const readOf = (player: PlayerIndex | null) => riichiReads.find((each) => each.player === player);
  const read: Read | undefined = readOf(picked) ?? readOf(told) ?? riichiReads[0];
  if (!read) return null;
  const { player, lines } = read;
  const name = opponentName(study, player);
  const tile = discardOf(shown)?.tile;

  function lineItem(line: Line) {
    const label = line.waits.map((kind) => (kind % 9) + 1).join("");
    const [block] = line.blocks;
    if (isOpen(line)) return <li key={label} className={`is-open ${tile && line.waits.includes(kindOf(tile)) ? "is-hit" : ""}`}><b>{label}</b></li>;
    return <li key={label}><span>{label}</span><span aria-hidden="true">←</span><TileFaceImage face={faceOf(block!.kind)} /><small>{text.by[block!.by]}</small></li>;
  }

  return (
    <div className="riichiRead">
      <div className="readHead">
        <b>{text.title(name)}</b>
        {riichiReads.length > 1 && riichiReads.map((each) => (
          <button key={each.player} className="option" aria-current={each.player === player} onClick={() => setPicked(each.player)}>{opponentName(study, each.player)}</button>
        ))}
      </div>
      <div className="readLines">
        {SUITS.map((suit) => (
          <div key={suit} className="readSuit">
            <span>{text.suits[suit]}</span>
            <ul>{lines.slice(suit * LINES_BY_SUIT, (suit + 1) * LINES_BY_SUIT).map(lineItem)}</ul>
          </div>
        ))}
        <p className="basisFoot">{text.legend(name, lines.some(({ blocks }) => blocks[0]?.by === "gone"))}</p>
      </div>
      <div className="readTexts">
        {riichiReadLines(shown, player, name, study.explanation.lang).map((inlines, i) => <p key={i}><Inlines inlines={inlines} /></p>)}
      </div>
    </div>
  );
}

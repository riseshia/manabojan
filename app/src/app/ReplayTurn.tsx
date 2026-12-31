import type { Action, PlayerView } from "@contract";
import { useText } from "../i18n/LangProvider";
import { rich } from "../ui/ruby";
import { combination, KINDS, targetsOf, type Target } from "./Actions";
import { sideOf } from "./marks";
import { SIDES } from "./scene";
import { TileFaceImage, TileName } from "./Tile";

/** 牌を切るほかにできた行動。リーチは切り方の一つとして除く */
export const choicesOf = (legal: Action[]) => targetsOf(legal).filter(({ kind }) => kind !== "pass" && kind !== "riichi");

type Props = {
  view: PlayerView;
  /** 実際に選んだ行動 */
  action: Action;
  isShown: (target: Target) => boolean;
  onHover: (target: Target | null) => void;
  onPick: (target: Target) => void;
};

/** 振り返りで、だれのどの牌に何ができる番だったかと、自分の選択。答えではないので、解説を閉じていても出す */
export function ReplayTurn({ view, action, isShown, onHover, onPick }: Props) {
  const text = useText();
  const choices = choicesOf(view.legalActions);
  if (choices.length === 0) return null;
  const { respondingTo } = view;
  const kinds = [...new Set(choices.map(({ kind }) => kind))];
  /** 使う牌の絵。ポンとミンカンは、使い方が一つなら書くまでもない */
  const facesOf = (action: Action) => {
    if (action.type === "pon" && choices.filter(({ kind }) => kind === "pon").length === 1) return [];
    return combination(action);
  };
  const chosenFaces = facesOf(action);
  return (
    <section className={`replayTurn ui-panel ${respondingTo ? "" : "is-own"} ${choices.length > 2 ? "is-dense" : ""}`} aria-label={text.replayTurn.label}>
      <p className="replayTurnOf">
        {respondingTo ? <><span>{text.replayTurn.from(`CPU ${SIDES.indexOf(sideOf(respondingTo.from, view.me))}`)}</span><TileFaceImage face={respondingTo.tile} /><span className="replayTurnName"><TileName face={respondingTo.tile} /></span></> : text.replayTurn.own}
      </p>
      <p className="replayTurnCan">
        {kinds.map((kind) => (
          <span key={kind}>
            {choices.filter((target) => target.kind === kind).map((target, i) => {
              const faces = facesOf(target.actions[0]!);
              return (
                <button
                  key={i}
                  aria-label={faces.length > 0 ? text.useName(kind, faces) : undefined}
                  aria-current={isShown(target)}
                  onPointerEnter={(event) => event.pointerType === "mouse" && onHover(target)}
                  onPointerLeave={(event) => event.pointerType === "mouse" && onHover(null)}
                  onClick={() => onPick(target)}
                >
                  {i === 0 && rich(text.actions[kind])}{faces.length > 0 && <span className="replayTurnUse">{faces.map((face, j) => <TileFaceImage key={j} face={face} />)}</span>}
                </button>
              );
            })}
          </span>
        ))}
        {choices.length <= 2 && <span>{text.replayTurn.can}</span>}
      </p>
      <p className="replayTurnMine">
        <span>{text.replayTurn.mine}</span>
        <strong>{action.type === "discard" ? text.discard(action.tile, action.riichi) : rich(text.actions[KINDS[action.type]])}{chosenFaces.length > 0 && <span className="replayTurnUse">{chosenFaces.map((face, i) => <TileFaceImage key={i} face={face} />)}</span>}</strong>
      </p>
    </section>
  );
}

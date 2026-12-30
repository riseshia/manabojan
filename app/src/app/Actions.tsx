import type { Action } from "@contract";
import { TileFaceImage, term, faceOf, tileName } from "./Tile";

export const LABELS = {
  ron: "ロン",
  tsumo: "ツモ",
  pon: "ポン",
  chi: "チー",
  ankan: "カン",
  kakan: "カン",
  minkan: "カン",
  kyuushu: "九種九牌",
  pass: "スルー",
};

export const isRiichi = (action: Action) => action.type === "discard" && action.riichi;

export function actionLabel(action: Action) {
  if (action.type !== "discard") return LABELS[action.type];
  return tileName(action.tile)[0] + "切り" + (action.riichi ? "リーチ" : "");
}

function combination(action: Action) {
  switch (action.type) {
    case "pon":
    case "chi":
      return action.use;
    case "ankan":
      return [faceOf(action.kind)];
    case "kakan":
      return [action.tile];
    default:
      return [];
  }
}

type Props = {
  legal: Action[];
  mode: string | null;
  isFuriten: boolean;
  onMode: (mode: string) => void;
  onCancel: () => void;
  onSubmit: (action: Action) => void;
  onHover: (hover: { label: string; actions: Action[] } | null) => void;
};

export function Actions({ legal, mode, isFuriten, onMode, onCancel, onSubmit, onHover }: Props) {
  const groups = new Map<string, Action[]>();
  for (const action of legal) {
    if (action.type === "discard" || action.type === "pass") continue;
    const label = LABELS[action.type];
    groups.set(label, [...(groups.get(label) ?? []), action]);
  }
  const riichi = legal.filter(isRiichi);
  const pass = legal.find(({ type }) => type === "pass");
  const hover = (label: string, actions: Action[]) => ({
    onPointerEnter: () => onHover({ label, actions }),
    onPointerLeave: () => onHover(null),
  });
  const hai = term("牌", "ハイ");

  return (
    <div className="actions">
      {isFuriten && <strong className="ui-badge is-alert">フリテン</strong>}
      {mode ? (
        <>
          <span className="actionsLead ui-panel">
            {mode === "リーチ" ? <>どの{hai}を切りますか</> : <>どの{hai}で{mode}しますか</>}
          </span>
          {mode !== "リーチ" && groups.get(mode)?.map((action) => {
            const faces = combination(action);
            return (
              <button
                key={faces.join()}
                className="ui-button is-large is-main"
                aria-label={faces.map((face) => tileName(face)[0]).join("と")}
                onClick={() => onSubmit(action)}
                {...hover(mode, [action])}
              >
                {faces.map((face, i) => <TileFaceImage key={i} face={face} />)}
              </button>
            );
          })}
          <button className="ui-button is-large" onClick={onCancel}>キャンセル</button>
        </>
      ) : (
        <>
          {riichi.length > 0 && (
            <button className="ui-button is-large is-main" onClick={() => onMode("リーチ")} {...hover("リーチ", riichi)}>リーチ</button>
          )}
          {[...groups].map(([label, actions]) => (
            <button
              key={label}
              className="ui-button is-large is-main"
              onClick={() => (actions.length === 1 ? onSubmit(actions[0]!) : onMode(label))}
              {...hover(label, actions)}
            >
              {label === "九種九牌" ? term(label, "キュウシュキュウハイ") : label}
            </button>
          ))}
          {pass && (
            <button className="ui-button is-large" onClick={() => onSubmit(pass)} {...hover("スルー", [pass])}>スルー</button>
          )}
        </>
      )}
    </div>
  );
}

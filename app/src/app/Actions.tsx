import { useState, type ReactNode } from "react";
import type { Action } from "@contract";
import { isClickOfTouch, usePress } from "../ui/press";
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

type Target = { label: string; actions: Action[] };

type ActionButtonProps = {
  className: string;
  name?: string;
  target: Target | null;
  onPress: () => void;
  onHover: (target: Target | null) => void;
  onHold: (target: Target | null) => void;
  children: ReactNode;
};

/** 牌や卓を押そうとした指の下に、ちょうどボタンが出てくることがある。出る前に動き始めた指では押させない */
const GUARD_MS = 350;

function ActionButton({ className, name, target, onPress, onHover, onHold, children }: ActionButtonProps) {
  const [shownAt] = useState(() => performance.now());
  const { handlers } = usePress({
    onTap: (_, pressedAt) => pressedAt - shownAt > GUARD_MS && onPress(),
    onHold: () => onHold(target),
    onHoldEnd: () => onHold(null),
  });
  return (
    <button
      className={className}
      aria-label={name}
      onClick={() => !isClickOfTouch() && onPress()}
      onPointerEnter={(event) => event.pointerType === "mouse" && onHover(target)}
      onPointerLeave={(event) => event.pointerType === "mouse" && onHover(null)}
      {...handlers}
    >
      {children}
    </button>
  );
}

type Props = {
  legal: Action[];
  mode: string | null;
  isFuriten: boolean;
  onMode: (mode: string) => void;
  onCancel: () => void;
  onSubmit: (action: Action) => void;
  onHover: (target: Target | null) => void;
  /** 指で長押ししている間 */
  onHold: (target: Target | null) => void;
};

export function Actions({ legal, mode, isFuriten, onMode, onCancel, onSubmit, onHover, onHold }: Props) {
  const groups = new Map<string, Action[]>();
  for (const action of legal) {
    if (action.type === "discard" || action.type === "pass") continue;
    const label = LABELS[action.type];
    groups.set(label, [...(groups.get(label) ?? []), action]);
  }
  const riichi = legal.filter(isRiichi);
  const pass = legal.find(({ type }) => type === "pass");
  const peek = (label: string, actions: Action[]) => ({ target: { label, actions }, onHover, onHold });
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
              <ActionButton
                key={faces.join()}
                className="ui-button is-large is-main"
                name={faces.map((face) => tileName(face)[0]).join("と")}
                onPress={() => onSubmit(action)}
                {...peek(mode, [action])}
              >
                {faces.map((face, i) => <TileFaceImage key={i} face={face} />)}
              </ActionButton>
            );
          })}
          <ActionButton className="ui-button is-large" target={null} onPress={onCancel} onHover={onHover} onHold={onHold}>キャンセル</ActionButton>
        </>
      ) : (
        <>
          {riichi.length > 0 && (
            <ActionButton className="ui-button is-large is-main" onPress={() => onMode("リーチ")} {...peek("リーチ", riichi)}>リーチ</ActionButton>
          )}
          {[...groups].map(([label, actions]) => (
            <ActionButton
              key={label}
              className="ui-button is-large is-main"
              onPress={() => (actions.length === 1 ? onSubmit(actions[0]!) : onMode(label))}
              {...peek(label, actions)}
            >
              {label === "九種九牌" ? term(label, "キュウシュキュウハイ") : label}
            </ActionButton>
          ))}
          {pass && (
            <ActionButton className="ui-button is-large" onPress={() => onSubmit(pass)} {...peek("スルー", [pass])}>スルー</ActionButton>
          )}
        </>
      )}
    </div>
  );
}

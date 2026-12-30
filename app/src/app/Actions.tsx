import { useState, type ReactNode } from "react";
import type { Action } from "@contract";
import { useText, type Text } from "../i18n/LangProvider";
import type { ActionKind } from "../table/types";
import { isClickOfTouch, usePress } from "../ui/press";
import { rich } from "../ui/ruby";
import { TileFaceImage, faceOf } from "./Tile";

const KINDS: Record<Exclude<Action["type"], "discard">, ActionKind> = {
  ron: "ron", tsumo: "tsumo", pon: "pon", chi: "chi", ankan: "kan", kakan: "kan", minkan: "kan", kyuushu: "kyuushu", pass: "pass",
};

export const isRiichi = (action: Action) => action.type === "discard" && action.riichi;

export function actionLabel(action: Action, text: Text) {
  return action.type === "discard" ? text.discard(action.tile, action.riichi) : text.actions[KINDS[action.type]];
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

type Target = { kind: ActionKind; actions: Action[] };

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
  mode: ActionKind | null;
  isFuriten: boolean;
  onMode: (mode: ActionKind) => void;
  onCancel: () => void;
  onSubmit: (action: Action) => void;
  onHover: (target: Target | null) => void;
  /** 指で長押ししている間 */
  onHold: (target: Target | null) => void;
};

export function Actions({ legal, mode, isFuriten, onMode, onCancel, onSubmit, onHover, onHold }: Props) {
  const text = useText();
  const groups = new Map<ActionKind, Action[]>();
  for (const action of legal) {
    if (action.type === "discard" || action.type === "pass") continue;
    const kind = KINDS[action.type];
    groups.set(kind, [...(groups.get(kind) ?? []), action]);
  }
  const riichi = legal.filter(isRiichi);
  const pass = legal.find(({ type }) => type === "pass");
  const peek = (kind: ActionKind, actions: Action[]) => ({ target: { kind, actions }, onHover, onHold });

  return (
    <div className="actions">
      {isFuriten && <strong className="ui-badge is-alert">{text.furiten}</strong>}
      {mode ? (
        <>
          <span className="actionsLead ui-panel">
            {rich(mode === "riichi" ? text.askDiscard : text.askUse(mode))}
          </span>
          {mode !== "riichi" && groups.get(mode)?.map((action) => {
            const faces = combination(action);
            return (
              <ActionButton
                key={faces.join()}
                className="ui-button is-large is-main"
                name={text.tilesName(faces)}
                onPress={() => onSubmit(action)}
                {...peek(mode, [action])}
              >
                {faces.map((face, i) => <TileFaceImage key={i} face={face} />)}
              </ActionButton>
            );
          })}
          <ActionButton className="ui-button is-large" target={null} onPress={onCancel} onHover={onHover} onHold={onHold}>{text.cancel}</ActionButton>
        </>
      ) : (
        <>
          {riichi.length > 0 && (
            <ActionButton className="ui-button is-large is-main" onPress={() => onMode("riichi")} {...peek("riichi", riichi)}>{text.actions.riichi}</ActionButton>
          )}
          {[...groups].map(([kind, actions]) => (
            <ActionButton
              key={kind}
              className="ui-button is-large is-main"
              onPress={() => (actions.length === 1 ? onSubmit(actions[0]!) : onMode(kind))}
              {...peek(kind, actions)}
            >
              {rich(text.actions[kind])}
            </ActionButton>
          ))}
          {pass && (
            <ActionButton className="ui-button is-large" onPress={() => onSubmit(pass)} {...peek("pass", [pass])}>{text.actions.pass}</ActionButton>
          )}
        </>
      )}
    </div>
  );
}

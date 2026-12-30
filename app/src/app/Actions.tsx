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

/** 牌や卓を押そうとした指の下に、ちょうどボタンが出てくることがある。カンのあとに次のカンが同じ場所に出ることもあるので、2度押しの間隔より長く待つ */
const GUARD_MS = 500;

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
      // 前のボタンへのダブルクリックは、入れ替わって出たボタンにも届く
      onClick={({ detail }) => detail < 2 && !isClickOfTouch() && onPress()}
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
  isChoosingRiichi: boolean;
  isFuriten: boolean;
  onRiichi: () => void;
  onCancel: () => void;
  onSubmit: (action: Action) => void;
  onHover: (target: Target | null) => void;
  /** 指で長押ししている間 */
  onHold: (target: Target | null) => void;
};

export function Actions({ legal, isChoosingRiichi, isFuriten, onRiichi, onCancel, onSubmit, onHover, onHold }: Props) {
  const text = useText();
  const groups = new Map<ActionKind, Action[]>();
  for (const action of legal) {
    if (action.type === "discard" || action.type === "pass") continue;
    const kind = KINDS[action.type];
    groups.set(kind, [...(groups.get(kind) ?? []), action]);
  }
  const riichi = legal.filter(isRiichi);
  const hasUses = [...groups.values()].some((actions) => actions.length > 1);
  const count = Number(riichi.length > 0) + legal.filter(({ type }) => type !== "discard").length;
  // スマホの配置だけに効く。組み合わせのボタンは幅を取るので段に分け、五つからは行動の名前を省く
  const layout = isChoosingRiichi ? "" : count > 4 ? "is-grid is-dense" : count > 3 || (hasUses && count > 2) ? "is-grid" : "";
  const pass = legal.find(({ type }) => type === "pass");
  const peek = (kind: ActionKind, actions: Action[]) => ({ target: { kind, actions }, onHover, onHold });

  return (
    <div className={`actions ${layout}`}>
      {isFuriten && <strong className="ui-badge is-alert">{text.furiten}</strong>}
      {isChoosingRiichi ? (
        <>
          <span className="actionsLead ui-panel">{rich(text.askDiscard)}</span>
          <ActionButton className="ui-button is-large" target={null} onPress={onCancel} onHover={onHover} onHold={onHold}>{text.cancel}</ActionButton>
        </>
      ) : (
        <>
          {riichi.length > 0 && (
            <ActionButton className="ui-button is-large is-main" onPress={onRiichi} {...peek("riichi", riichi)}>{text.actions.riichi}</ActionButton>
          )}
          {[...groups].flatMap(([kind, actions]) => actions.map((action) => {
            // 鳴き方が分かれるなら、最初から組み合わせごとに出す。押してから選ばせると、選べることが押すまで分からない
            const faces = actions.length > 1 ? combination(action) : [];
            const isUse = faces.length > 0;
            return (
              <ActionButton
                key={kind + faces.join()}
                className={`ui-button is-large is-main ${isUse ? "is-use" : ""}`}
                name={isUse ? text.useName(kind, faces) : undefined}
                onPress={() => onSubmit(action)}
                {...peek(kind, [action])}
              >
                {isUse ? <span className="useLabel">{text.actions[kind]}</span> : rich(text.actions[kind])}
                {faces.map((face, i) => <TileFaceImage key={i} face={face} />)}
              </ActionButton>
            );
          }))}
          {pass && (
            <ActionButton className="ui-button is-large" onPress={() => onSubmit(pass)} {...peek("pass", [pass])}>{text.actions.pass}</ActionButton>
          )}
        </>
      )}
    </div>
  );
}

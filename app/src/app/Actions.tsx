import { useState, type ReactNode } from "react";
import type { Action } from "@contract";
import { useText } from "../i18n/LangProvider";
import type { ActionKind } from "../table/types";
import { useIsCompact } from "../ui/device";
import { isClickOfTouch, usePress } from "../ui/press";
import { rich } from "../ui/ruby";
import { TileFaceImage, faceOf } from "./Tile";

export const KINDS: Record<Exclude<Action["type"], "discard">, ActionKind> = {
  ron: "ron", tsumo: "tsumo", pon: "pon", chi: "chi", ankan: "kan", kakan: "kan", minkan: "kan", kyuushu: "kyuushu", pass: "pass",
};

export const isRiichi = (action: Action) => action.type === "discard" && action.riichi;

export function combination(action: Action) {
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

export type Target = { kind: ActionKind; actions: Action[] };

/** ボタン一つで表す行動。鳴き方が分かれるなら、最初から組み合わせごとに分ける。押してから選ばせると、選べることが押すまで分からない */
export function targetsOf(legal: Action[]): Target[] {
  const groups = new Map<ActionKind, Target[]>();
  const add = (target: Target) => groups.set(target.kind, [...(groups.get(target.kind) ?? []), target]);
  const riichi = legal.filter(isRiichi);
  if (riichi.length > 0) add({ kind: "riichi", actions: riichi });
  for (const action of legal) {
    if (action.type !== "discard" && action.type !== "pass") add({ kind: KINDS[action.type], actions: [action] });
  }
  const pass = legal.find(({ type }) => type === "pass");
  if (pass) add({ kind: "pass", actions: [pass] });
  return [...groups.values()].flat();
}

type ActionButtonProps = {
  className: string;
  name?: string;
  rank?: number | null;
  isShown?: boolean;
  onPress: (pressedAt: number) => void;
  onHover?: (isOver: boolean) => void;
  onHold?: () => void;
  children: ReactNode;
};

/** 牌や卓を押そうとした指の下に、ちょうどボタンが出てくることがある。カンのあとに次のカンが同じ場所に出ることもあるので、2度押しの間隔より長く待つ */
const GUARD_MS = 500;

function ActionButton({ className, name, rank, isShown, onPress, onHover, onHold, children }: ActionButtonProps) {
  const text = useText();
  const isCompact = useIsCompact();
  const [shownAt] = useState(() => performance.now());
  const { handlers } = usePress({
    onTap: (_, pressedAt) => pressedAt - shownAt > GUARD_MS && onPress(pressedAt),
    onHold,
  });
  return (
    <button
      className={className}
      aria-label={name}
      aria-current={isShown}
      // 前のボタンへのダブルクリックは、入れ替わって出たボタンにも届く
      onClick={({ detail, timeStamp }) => detail < 2 && !isClickOfTouch() && onPress(timeStamp)}
      onPointerEnter={(event) => event.pointerType === "mouse" && onHover?.(true)}
      onPointerLeave={(event) => event.pointerType === "mouse" && onHover?.(false)}
      {...handlers}
    >
      {rank != null && <span className={`actionRank ui-badge ${rank === 1 ? "is-advice" : ""}`}>{(isCompact ? text.answer.shortRank : text.answer.rank)(rank)}</span>}
      {children}
    </button>
  );
}

type Props = {
  legal: Action[];
  isChoosingRiichi: boolean;
  isFuriten: boolean;
  /** 解説を開いている間の順位 */
  rankOf: (target: Target) => number | null;
  /** 指で解説を見ている間は、カードに出ている行動だけを実行できる。ほかは押すとカードに出る。実行できるものだけを象牙色にする */
  isPreview: boolean;
  /** 解説のカードに出ている行動か */
  isShown: (target: Target) => boolean;
  /** カードに出ている牌を切る */
  onDiscard: (() => void) | null;
  onChoose: (target: Target, pressedAt: number) => void;
  onCancel: () => void;
  onHover: (target: Target | null) => void;
  /** 指で長く押してから離した。迷いながら触れていることがあるので、実行しない */
  onHold: (target: Target) => void;
};

export function Actions({ legal, isChoosingRiichi, isFuriten, rankOf, isPreview, isShown, onDiscard, onChoose, onCancel, onHover, onHold }: Props) {
  const text = useText();
  const targets = isChoosingRiichi ? [] : targetsOf(legal);
  const isOneOfUses = ({ kind }: Target) => targets.filter((target) => target.kind === kind).length > 1;
  // スマホの配置だけに効く。組み合わせのボタンは幅を取るので段に分け、五つからは行動の名前を省く
  const layout = targets.length > 4 ? "is-grid is-dense" : targets.length > 3 || (targets.length > 2 && targets.some(isOneOfUses)) ? "is-grid" : "";
  return (
    <div className={`actions ${layout}`}>
      {isFuriten && <strong className="ui-badge is-alert">{text.furiten}</strong>}
      {isChoosingRiichi && (
        <>
          <span className="actionsLead ui-panel">{rich(text.askDiscard)}</span>
          <ActionButton key="cancel" className="ui-button is-large" onPress={onCancel}>{text.cancel}</ActionButton>
        </>
      )}
      {targets.map((target) => {
        const { kind, actions } = target;
        const faces = isOneOfUses(target) ? combination(actions[0]!) : [];
        const isUse = faces.length > 0;
        return (
          <ActionButton
            key={kind + faces.join()}
            className={`ui-button is-large ${(isPreview ? isShown(target) : kind !== "pass") ? "is-main" : ""} ${isUse ? "is-use" : ""}`}
            name={isUse ? text.useName(kind, faces) : undefined}
            rank={rankOf(target)}
            isShown={isShown(target)}
            onPress={(pressedAt) => onChoose(target, pressedAt)}
            onHover={(isOver) => onHover(isOver ? target : null)}
            onHold={() => onHold(target)}
          >
            {isUse ? <span className="useLabel">{text.actions[kind]}</span> : rich(text.actions[kind])}
            {faces.map((face, i) => <TileFaceImage key={i} face={face} />)}
          </ActionButton>
        );
      })}
      {/* 「リーチ」と同じ場所に出るので、作り直して押し始めの待ち時間を数え直す */}
      {onDiscard && <ActionButton key={`discard-${isChoosingRiichi}`} className="ui-button is-large is-main" onPress={onDiscard}>{text.controls.discard}</ActionButton>}
    </div>
  );
}

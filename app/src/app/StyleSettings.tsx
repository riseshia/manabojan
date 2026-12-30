import { useState, type ReactNode, type RefObject } from "react";
import type { Level } from "@contract";
import { NORMAL_STYLE, type Style } from "../advisor/index";
import { term } from "./Tile";

const STORAGE_KEY = "majang.style";
const LEVELS: { level: Level; label: string }[] = [
  { level: "low", label: "弱い" },
  { level: "mid", label: "普通" },
  { level: "high", label: "強い" },
];
const AXES: { axis: keyof Style; label: ReactNode }[] = [
  { axis: "firstPlaceDrive", label: "トップを狙う" },
  { axis: "bigLossAversion", label: <>大きな{term("放銃", "ホウジュウ")}を避ける</> },
];

const isLevel = (value: unknown): value is Level => LEVELS.some(({ level }) => level === value);

function savedStyle(): Style {
  const [firstPlaceDrive, bigLossAversion] = (localStorage.getItem(STORAGE_KEY) ?? "").split(",");
  return isLevel(firstPlaceDrive) && isLevel(bigLossAversion) ? { firstPlaceDrive, bigLossAversion } : NORMAL_STYLE;
}

export function useStyle() {
  const [style, setStyle] = useState(savedStyle);
  function change(next: Style) {
    localStorage.setItem(STORAGE_KEY, `${next.firstPlaceDrive},${next.bigLossAversion}`);
    setStyle(next);
  }
  return [style, change] as const;
}

/** 閉じると開いたボタンに焦点が戻り、EnterやSpaceでまた押されてしまう */
function releaseFocus() {
  if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
}

type Props = { dialog: RefObject<HTMLDialogElement | null>; style: Style; onChange: (style: Style) => void };
export function StyleSettings({ dialog, style, onChange }: Props) {
  return (
    <dialog ref={dialog} className="styleSettings ui ui-panel" aria-label="打ち方の設定" onClose={releaseFocus}>
      <h2 className="ui-title">打ち方の設定</h2>
      {AXES.map(({ axis, label }) => (
        <fieldset key={axis}>
          <legend>{label}</legend>
          {LEVELS.map(({ level, label: name }) => (
            <label key={level} className="ui-inset">
              <input type="radio" name={axis} checked={style[axis] === level} onChange={() => onChange({ ...style, [axis]: level })} />
              {name}
            </label>
          ))}
        </fieldset>
      ))}
      <p className="ui-sub">変わるのは推奨の順位だけです。枚数や点数などの計算値は変わりません。</p>
      <button className="ui-button is-main" onClick={() => dialog.current!.close()}>閉じる</button>
    </dialog>
  );
}

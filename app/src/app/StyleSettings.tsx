import { useState, type RefObject } from "react";
import type { Level } from "@contract";
import { NORMAL_STYLE, type Style } from "../advisor/index";
import { useText } from "../i18n/LangProvider";
import { rich } from "../ui/ruby";

const STORAGE_KEY = "majang.style";
const LEVELS: readonly Level[] = ["low", "mid", "high"];
const AXES: readonly (keyof Style)[] = ["firstPlaceDrive", "bigLossAversion"];

const isLevel = (value: unknown): value is Level => LEVELS.some((level) => level === value);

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
  const { settings, close } = useText();
  return (
    <dialog ref={dialog} className="styleSettings ui ui-panel" aria-label={settings.title} onClose={releaseFocus}>
      <h2 className="ui-title">{settings.title}</h2>
      {AXES.map((axis) => (
        <fieldset key={axis}>
          <legend>{rich(settings.axes[axis])}</legend>
          {LEVELS.map((level) => (
            <label key={level} className="ui-inset">
              <input type="radio" name={axis} checked={style[axis] === level} onChange={() => onChange({ ...style, [axis]: level })} />
              {settings.levels[level]}
            </label>
          ))}
        </fieldset>
      ))}
      <p className="ui-sub">{settings.note}</p>
      <button className="ui-button is-main" onClick={() => dialog.current!.close()}>{close}</button>
    </dialog>
  );
}

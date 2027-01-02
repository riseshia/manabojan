import { useText } from "../i18n/LangProvider";

type QuitProps = { /** 履歴から開いた */ isOpened: boolean; isUnfinished: boolean; onQuit: () => void };

/** メニューから対局の画面を出るボタン。続きを打てなくなるときだけ、そう断る */
export function QuitButton({ isOpened, isUnfinished, onQuit }: QuitProps) {
  const { menu, history, standings } = useText();
  return (
    <>
      <button className="ui-button" onClick={onQuit}>{isOpened ? history.toRounds : isUnfinished ? menu.quit : standings.toTitle}</button>
      {isUnfinished && <p className="ui-sub">{menu.quitNote}</p>}
    </>
  );
}

import { createContext, useContext, useLayoutEffect, useMemo, useState, type ReactNode } from "react";
import { DEFAULT_LANG, LANGS, type Lang } from "./lang";
import { readSaved, writeSaved } from "../ui/storage";
import { ja } from "./text/ja";
import { ko } from "./text/ko";

const STORAGE_KEY = "majang.lang";

export type Text = typeof ja;
export const TEXTS: Record<Lang, Text> = { ja, ko };

const LangContext = createContext<{ lang: Lang; setLang: (lang: Lang) => void }>({ lang: DEFAULT_LANG, setLang: () => {} });

const savedLang = (): Lang => LANGS.find((lang) => lang === readSaved(STORAGE_KEY)) ?? DEFAULT_LANG;

/** initialは、保存した言語の代わりに使う */
export function LangProvider({ initial, children }: { initial?: Lang; children: ReactNode }) {
  const [lang, setLang] = useState(initial ?? savedLang);
  useLayoutEffect(() => {
    document.documentElement.lang = lang;
  }, [lang]);
  const value = useMemo(() => ({
    lang,
    setLang(next: Lang) {
      writeSaved(STORAGE_KEY, next);
      setLang(next);
    },
  }), [lang]);
  return <LangContext value={value}>{children}</LangContext>;
}

export const useLang = () => useContext(LangContext).lang;
export const useText = () => TEXTS[useLang()];

const LANG_NAMES: Record<Lang, string> = { ja: "日本語", ko: "한국어" };

export function LangPicker() {
  const { lang, setLang } = useContext(LangContext);
  return (
    <div className="langPicker" role="group" aria-label={TEXTS[lang].menu.language}>
      {LANGS.map((each) => (
        <button
          key={each}
          className="ui-button"
          lang={each}
          aria-pressed={each === lang}
          // 焦点が残ると、タイトルのEnterが対局開始ではなくこのボタンに効く
          onPointerDown={(event) => event.preventDefault()}
          onClick={() => setLang(each)}
        >
          {LANG_NAMES[each]}
        </button>
      ))}
    </div>
  );
}

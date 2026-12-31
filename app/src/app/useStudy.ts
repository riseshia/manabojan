import { useEffect, useRef, useState } from "react";
import type { PlayerView } from "@contract";
import type { Opponents } from "../cpu/characters";
import type { Lang } from "../i18n/lang";
import { useLang } from "../i18n/LangProvider";
import type { Studies, Study, StudyRequest, StudyResponse } from "./study";

export type StudyState = { kind: "computing" } | { kind: "failed" } | { kind: "ready"; study: Study };

type Answered = { view: PlayerView; studies: Studies | null };

/** 番が移ると、次の計算が届くまで前の番の答えが残っている。別の番の答えは見せない */
export function stateOf(answer: Answered | null, view: PlayerView | null, lang: Lang): StudyState {
  if (!answer || answer.view !== view) return { kind: "computing" };
  return answer.studies ? { kind: "ready", study: answer.studies[lang] } : { kind: "failed" };
}

/** viewは自分が決める番だけ渡す。渡した時点で計算を始める */
export function useStudy(view: PlayerView | null, seated: Opponents | undefined): StudyState {
  const lang = useLang();
  const worker = useRef<Worker>(null);
  const lastDecision = useRef(0);
  const [answer, setAnswer] = useState<Answered | null>(null);

  useEffect(() => {
    const created = new Worker(new URL("./study.worker.ts", import.meta.url), { type: "module" });
    worker.current = created;
    return () => created.terminate();
  }, []);

  useEffect(() => {
    if (!view) return;
    const target = worker.current!;
    // view.decisionIdは局ごとに振り直されるので、前の局から遅れて届いた答えと区別できない
    const decision = ++lastDecision.current;
    function receive({ data }: MessageEvent<StudyResponse>) {
      if (data.decision === decision) setAnswer({ view: view!, studies: data.studies });
    }
    function fail() {
      setAnswer({ view: view!, studies: null });
    }
    target.addEventListener("message", receive);
    target.addEventListener("error", fail);
    target.postMessage({ view, seated, decision } satisfies StudyRequest);
    return () => {
      target.removeEventListener("message", receive);
      target.removeEventListener("error", fail);
    };
  }, [view, seated]);

  return stateOf(answer, view, lang);
}

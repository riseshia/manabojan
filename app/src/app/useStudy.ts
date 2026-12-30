import { useEffect, useRef, useState } from "react";
import type { PlayerView } from "@contract";
import type { Style } from "../advisor/index";
import { useLang } from "../i18n/LangProvider";
import type { Studies, Study, StudyRequest, StudyResponse } from "./study";

export type StudyState = { kind: "computing" } | { kind: "failed" } | { kind: "ready"; study: Study };

/** viewは自分が決める番だけ渡す。渡した時点で計算を始める */
export function useStudy(view: PlayerView | null, style: Style): StudyState {
  const lang = useLang();
  const worker = useRef<Worker>(null);
  const lastDecision = useRef(0);
  const [answer, setAnswer] = useState<{ view: PlayerView; style: Style; studies: Studies | null } | null>(null);

  useEffect(() => {
    const created = new Worker(new URL("./study.worker.ts", import.meta.url), { type: "module" });
    worker.current = created;
    return () => created.terminate();
  }, []);

  useEffect(() => {
    if (!view) return;
    const target = worker.current!;
    // view.decisionId starts over in each round, so it cannot tell a late answer from the previous round apart.
    const decision = ++lastDecision.current;
    function receive({ data }: MessageEvent<StudyResponse>) {
      if (data.decision === decision) setAnswer({ view: view!, style, studies: data.studies });
    }
    function fail() {
      setAnswer({ view: view!, style, studies: null });
    }
    target.addEventListener("message", receive);
    target.addEventListener("error", fail);
    target.postMessage({ view, style, decision } satisfies StudyRequest);
    return () => {
      target.removeEventListener("message", receive);
      target.removeEventListener("error", fail);
    };
  }, [view, style]);

  if (!answer || answer.view !== view || answer.style !== style) return { kind: "computing" };
  return answer.studies ? { kind: "ready", study: answer.studies[lang] } : { kind: "failed" };
}

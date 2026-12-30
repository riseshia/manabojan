import { useEffect, useRef, useState } from "react";
import type { PlayerView } from "@contract";
import { useLang } from "../i18n/LangProvider";
import type { Studies, Study, StudyRequest, StudyResponse } from "./study";

export type StudyState = { kind: "computing" } | { kind: "failed" } | { kind: "ready"; study: Study };

/** viewは自分が決める番だけ渡す。渡した時点で計算を始める */
export function useStudy(view: PlayerView | null): StudyState {
  const lang = useLang();
  const worker = useRef<Worker>(null);
  const lastDecision = useRef(0);
  const [answer, setAnswer] = useState<{ view: PlayerView; studies: Studies | null } | null>(null);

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
      if (data.decision === decision) setAnswer({ view: view!, studies: data.studies });
    }
    function fail() {
      setAnswer({ view: view!, studies: null });
    }
    target.addEventListener("message", receive);
    target.addEventListener("error", fail);
    target.postMessage({ view, decision } satisfies StudyRequest);
    return () => {
      target.removeEventListener("message", receive);
      target.removeEventListener("error", fail);
    };
  }, [view]);

  if (!answer || answer.view !== view) return { kind: "computing" };
  return answer.studies ? { kind: "ready", study: answer.studies[lang] } : { kind: "failed" };
}

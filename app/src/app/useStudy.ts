import { useEffect, useRef, useState } from "react";
import type { PlayerView } from "@contract";
import type { Opponents } from "../cpu/characters";
import type { Lang } from "../i18n/lang";
import type { MatchMode } from "../match/match";
import { useLang } from "../i18n/LangProvider";
import type { Studies, Study, StudyRequest, StudyResponse } from "./study";

export type StudyState = { kind: "computing" } | { kind: "failed" } | { kind: "ready"; study: Study };

/** 計算は途中で止められないので、終わるまで次を渡さず、待つ間に過ぎた番は捨てる */
export function createQueue(post: (request: StudyRequest) => void) {
  let isBusy = false;
  let waiting: StudyRequest | null = null;
  return {
    send(request: StudyRequest) {
      if (isBusy) waiting = request;
      else post(request);
      isBusy = true;
    },
    /** 番が過ぎた、まだ渡していない依頼を捨てる */
    drop(decision: number) {
      if (waiting?.decision === decision) waiting = null;
    },
    /** 一つの計算が終わった */
    next() {
      isBusy = waiting !== null;
      if (waiting) post(waiting);
      waiting = null;
    },
  };
}

type Answered = { view: PlayerView; studies: Studies | null };

/** 番が移ると、次の計算が届くまで前の番の答えが残っている。別の番の答えは見せない */
export function stateOf(answer: Answered | null, view: PlayerView | null, lang: Lang): StudyState {
  if (!answer || answer.view !== view) return { kind: "computing" };
  return answer.studies ? { kind: "ready", study: answer.studies[lang] } : { kind: "failed" };
}

/** viewは自分が決める番だけ渡す。渡した時点で計算を始める */
export function useStudy(view: PlayerView | null, seated: Opponents | undefined, mode: MatchMode): StudyState {
  const lang = useLang();
  const worker = useRef<Worker>(null);
  const queue = useRef<ReturnType<typeof createQueue>>(null);
  const lastDecision = useRef(0);
  const [answer, setAnswer] = useState<Answered | null>(null);

  useEffect(() => {
    const created = new Worker(new URL("./study.worker.ts", import.meta.url), { type: "module" });
    worker.current = created;
    const requests = createQueue((request) => created.postMessage(request));
    queue.current = requests;
    created.addEventListener("message", requests.next);
    created.addEventListener("error", requests.next);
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
    const requests = queue.current!;
    requests.send({ view, seated, mode, decision });
    return () => {
      requests.drop(decision);
      target.removeEventListener("message", receive);
      target.removeEventListener("error", fail);
    };
  }, [view, seated, mode]);

  return stateOf(answer, view, lang);
}

import { useEffect, useRef, useState } from "react";
import { core } from "@core";
import type { Action } from "@contract";
import type { CpuRequest, CpuResponse, CpuTurn } from "./cpu.worker";

type Answered = { asked: CpuTurn[]; answers: Action[] };

/** 渡した時点で考え始める。一手に数百ミリ秒かかることがあるので、画面とは別のスレッドで計算する */
export function useCpu(asked: CpuTurn[]): Action[] | null {
  const worker = useRef<Worker>(null);
  const lastId = useRef(0);
  const [answered, setAnswered] = useState<Answered | null>(null);

  useEffect(() => {
    const created = new Worker(new URL("./cpu.worker.ts", import.meta.url), { type: "module" });
    worker.current = created;
    return () => created.terminate();
  }, []);

  useEffect(() => {
    if (asked.length === 0) return;
    const target = worker.current!;
    const id = ++lastId.current;
    function receive({ data }: MessageEvent<CpuResponse>) {
      if (data.id === id) setAnswered({ asked, answers: data.answers });
    }
    /** 答えが来ないと対局が止まるので、その一手だけ単純なCPUに任せる */
    function fail() {
      setAnswered({ asked, answers: asked.map(({ view }) => core.simpleCpu(view)) });
    }
    target.addEventListener("message", receive);
    target.addEventListener("error", fail);
    target.postMessage({ id, asked } satisfies CpuRequest);
    return () => {
      target.removeEventListener("message", receive);
      target.removeEventListener("error", fail);
    };
  }, [asked]);

  return answered?.asked === asked ? answered.answers : null;
}

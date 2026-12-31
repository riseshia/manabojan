import type { Action, PlayerView } from "@contract";
import { CHARACTERS, type CharacterId, TASTES } from "./characters";
import { SKILLS, decide } from "./rules";

export type CpuTurn = { character: CharacterId; view: PlayerView; /** 一局のあいだ変わらない、その人の見落としの種 */ seed: number };
export type CpuRequest = { id: number; asked: CpuTurn[] };
export type CpuResponse = { id: number; answers: Action[] };

function answer({ character, view, seed }: CpuTurn): Action {
  const { taste, skill } = CHARACTERS[character];
  return decide(view, { taste: TASTES[taste], skill: SKILLS[skill], seed });
}

self.onmessage = ({ data: { id, asked } }: MessageEvent<CpuRequest>) => {
  self.postMessage({ id, answers: asked.map(answer) } satisfies CpuResponse);
};

import { core } from "@core";
import { NORMAL_STYLE } from "../advisor/index";
import { studiesOf, type StudyRequest, type StudyResponse } from "./study";

self.onmessage = ({ data: { view, style, decision } }: MessageEvent<StudyRequest>) => {
  let studies: StudyResponse["studies"] = null;
  try {
    studies = studiesOf(view, style);
  } catch (error) {
    console.error(error);
  }
  self.postMessage({ decision, studies } satisfies StudyResponse);
};

/** 初回だけ遅いので、最初の決定が届く前に適当な配牌で一度動かしておく */
function warmUp() {
  const wall = Array.from({ length: 136 }, (_, i) => {
    const kind = (i * 7) % 34;
    return String((kind % 9) + 1) + "mpsz"[Math.floor(kind / 9)]!;
  });
  const { state } = core.createRound({
    wall: wall.map((face, i) => (/^5[mps]$/.test(face) && i < 34 ? "0" + face[1]! : face)),
    roundWind: 0, roundNumber: 1, honba: 0, deposits: 0, scores: [25000, 25000, 25000, 25000],
  });
  studiesOf(core.viewFor(state, core.pendingDecisions(state)[0]!.player), NORMAL_STYLE);
}
warmUp();

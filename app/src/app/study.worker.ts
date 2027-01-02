import { core } from "@core";
import { studiesOf, type StudyRequest, type StudyResponse } from "./study";

self.onmessage = ({ data: { view, seated, mode, decision } }: MessageEvent<StudyRequest>) => {
  let studies: StudyResponse["studies"] = null;
  try {
    studies = studiesOf(view, seated, mode);
  } catch (error) {
    console.error(error);
  }
  self.postMessage({ decision, studies } satisfies StudyResponse);
};

const WARM_ACTIONS = 25;
/** 初回だけ遅いので、最初の決定が届く前に適当な配牌で一度動かしておく */
function warmUp() {
  const wall = Array.from({ length: 136 }, (_, i) => {
    const kind = (i * 7) % 34;
    return String((kind % 9) + 1) + "mpsz"[Math.floor(kind / 9)]!;
  });
  let { state } = core.createRound({
    wall: wall.map((face, i) => (/^5[mps]$/.test(face) && i < 34 ? "0" + face[1]! : face)),
    roundWind: 0, roundNumber: 1, honba: 0, deposits: 0, scores: [25000, 25000, 25000, 25000],
  });
  studiesOf(core.viewFor(state, core.pendingDecisions(state)[0]!.player));
  // 鳴ける番とリーチを受けた番は、配牌では通らない計算をする。両方がそろう番まで進めて、もう一度動かす
  for (let left = WARM_ACTIONS; left > 0 && !core.resultOf(state); left--) {
    const { player } = core.pendingDecisions(state)[0]!;
    state = core.applyAction(state, player, core.simpleCpu(core.viewFor(state, player))).state;
  }
  if (!core.resultOf(state)) studiesOf(core.viewFor(state, core.pendingDecisions(state)[0]!.player));
}
warmUp();

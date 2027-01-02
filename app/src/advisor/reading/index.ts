import type { PlayerView } from "@contract";
import { QUIET, THREAT } from "./model";
import { type Option, optionsOf, play, solvedGain } from "./options";
import type { PlayoutResult } from "./playout";

/** 候補の先を打ち進めたときの平均。この局だけを見て、着順は見ない */
export type Outcome = {
  /** この局の収支。点数 */
  gain: number;
  win: number;
  /** アガったときの点数 */
  points: number;
  /** 出たアガリの点と割合。裏ドラや赤の分はならしてあり、先を見積もりで済ませたアガリは入らない */
  scores: PlayoutResult["points"];
  /** 今切る一枚も含めて、この局で放銃する確率 */
  dealIn: number;
  /** 一度でもテンパイする割合 */
  tenpai: number;
  /** 途中でオリる割合 */
  fold: number;
  /** アガリの半分より多くが、見積もりの学んでいない手から出ていれば、点は信用しない */
  hasPoints: boolean;
};
export type Reading = Outcome & {
  option: Option;
  /** 候補どうしを比べるための収支。1位が最も大きい */
  value: number;
  walls: number;
};
/** 時間でなく数で止めるので、同じ局面にはいつも同じ答えを出す */
const SEED = 202;
/** 解いた値の良いfinalists個をchooseの山で比べて1位を決め、ほかの候補の予測はvalueの山で出す */
const WALLS = { choose: 2000, finalists: 3, value: 300 };
const outcomeOf = ({ gain, win, meanPoints, points, dealIn, tenpai, fold, unlearned }: PlayoutResult): Outcome => ({ gain, win, points: meanPoints, scores: points, dealIn, tenpai, fold, hasPoints: unlearned <= 0.5 });

/**
 * 良い順。山の少ない候補の収支は揺れが大きいので、そのまま並べず、解いた値の差で比べる。
 * isEvenなら、どの候補も同じ数の山で読む。収支のほかの物差しで選ぶときは、解いた値で候補を絞れない
 */
export function readOptions(view: PlayerView, isEven = false): Reading[] {
  const solved = optionsOf(view).map((option) => ({ option, value: solvedGain(option) })).sort((a, b) => b.value - a.value);
  const read = ({ option }: { option: Option }, walls: number) => ({ option, walls, ...outcomeOf(play(option, walls, SEED)) });
  const finalCount = isEven ? solved.length : WALLS.finalists;
  const finalists = solved.slice(0, finalCount).map((each) => read(each, WALLS.choose)).map((each) => ({ ...each, value: each.gain }))
    .sort((a, b) => b.gain - a.gain);
  const [top, last] = [finalists[0]!, finalists.at(-1)!];
  return [...finalists, ...solved.slice(finalCount).map((each) =>
    ({ ...read(each, WALLS.value), value: Math.min(last.value, top.value - (solved[0]!.value - each.value)) }))];
}

/** テンパイする打牌で、今リーチするほうを選ぶか */
export function isRiichiBest({ option: { group: { graph, policy, model }, root } }: Reading): boolean {
  return policy.isRiichi[policy.at(graph.rootIds[root]!, model.draws, model.isThreatened ? THREAT : QUIET)] === 1;
}

/** 同じ牌を切って、リーチするかどうかだけを逆にしたとき */
export const readOtherwise = (reading: Reading): Outcome =>
  outcomeOf(play(reading.option, reading.walls, SEED, isRiichiBest(reading) ? "never" : "now"));

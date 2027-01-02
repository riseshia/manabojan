import { Fragment } from "react";
import type { TileFace } from "@contract";
import { rangeOf, shownWin, type Candidate, type Spread, type Threat } from "../advisor/index";
import { sujiOf } from "../advisor/ryanmen";
import { useText } from "../i18n/LangProvider";
import { opponentName, type Study } from "./study";
import { faceOf, TileFaceImage } from "./Tile";

/** 横軸は点数の対数で、どの牌でも同じ。1,000点から三倍満まで、2倍ごとに同じ幅を取る */
const [MIN_POINTS, DOUBLINGS] = [1000, 5];
const MANGAN = 8000;
const [WIDTH, HEIGHT] = [96, 26];
/** 山のすその広さ。点数は飛び飛びなので、隣の点とつながって見える幅にならす */
const SMOOTH = 0.38;
const STEPS = 48;
/** 一つの点に集まる山だけが高くなりすぎないよう、広い山の高さもこの値までは見せる */
const FULL_HEIGHT = 0.6;

/** 当たる形の絵に並べる牌の数。これより多いと一行に入らない */
const MAX_HIT_TILES = 8;

const doublingsOf = (points: number) => Math.min(DOUBLINGS, Math.max(0, Math.log2(points / MIN_POINTS)));
const xOf = (doublings: number) => ((doublings + SMOOTH) / (DOUBLINGS + SMOOTH * 2)) * WIDTH;

function heightsOf({ scores }: Spread): number[] {
  return Array.from({ length: STEPS + 1 }, (_, i) => {
    const at = (i / STEPS) * (DOUBLINGS + SMOOTH * 2) - SMOOTH;
    return scores.reduce((sum, [points, share]) => sum + (share * Math.exp(-(((at - doublingsOf(points)) / SMOOTH) ** 2) / 2)) / (SMOOTH * Math.sqrt(2 * Math.PI)), 0);
  });
}

/** 横に並べる山の、そろえた縦の尺 */
export const topOf = (spreads: Spread[]) => Math.max(FULL_HEIGHT, ...spreads.flatMap(heightsOf));

/** アガったときの点の分布。underは、重ねて比べる推奨の分布。pointsは、山の上に印を付ける期待点数 */
export function Hill({ spread, under = null, top = topOf(under ? [spread, under] : [spread]), points }: { spread: Spread; under?: Spread | null; top?: number; points?: number }) {
  const [own, other] = [heightsOf(spread), under && heightsOf(under)];
  const pathOf = (heights: number[]) => `M0 ${HEIGHT}${heights.map((height, i) => `L${((i / STEPS) * WIDTH).toFixed(1)} ${(HEIGHT - (height / top) * (HEIGHT - 2)).toFixed(1)}`).join("")}L${WIDTH} ${HEIGHT}`;
  const mangan = xOf(doublingsOf(MANGAN));
  return (
    <svg className={`hill ${spread.isRough ? "is-rough" : ""}`} viewBox={`0 0 ${WIDTH} ${HEIGHT}`} aria-hidden>
      {other && <path className="hillUnder" d={pathOf(other)} />}
      <path className="hillOwn" d={pathOf(own)} />
      <path className="hillMangan" d={`M${mangan} 0V${HEIGHT}`} />
      {points !== undefined && <path className="hillPoints" d={`M${xOf(doublingsOf(points)).toFixed(1)} 0l-3.5 -5h7z`} />}
      <path className="hillBase" d={`M0 ${HEIGHT}H${WIDTH}`} />
    </svg>
  );
}

/** 一行に収めた、アガったときの点の範囲と分布。アガりに向かわない候補では、代わりに当たる形を見せる */
export function Scores({ study, candidate }: { study: Study; candidate: Candidate }) {
  const text = useText().answer;
  const { brief, candidates } = study.advice;
  const { risk } = brief.effects[candidate.id]!;
  const { spread, win } = candidate.forecast;
  // 両面に当たるなら、文と同じく、相手の二枚ではなく待ちのスジで見せる
  const isSuji = risk?.code === "THREAT" && risk.hits.every(({ holds }) => holds.length > 0);
  if (candidate.plan === "fold") return risk && <p className="scores"><span className="scoresName">{isSuji ? text.danger.suji : text.danger.hits}</span>{hits()}</p>;
  if (!spread || shownWin(win) === 0) return null;
  const best = candidates.find(({ id }) => id === brief.candidateId)!;
  const [low, high] = rangeOf(spread);
  // 数え方の違う分布を重ねると、手の差ではなく数え方の差が見える
  const under = candidate !== best && best.forecast.spread?.isRough === spread.isRough ? best.forecast.spread : null;
  return (
    <p className="scores">
      <span className="scoresName">{text.scores}</span>
      {spread.isRough && <small>{text.rough}</small>}
      <strong>{text.pointRange(low, high)}</strong>
      <Hill spread={spread} under={under} />
    </p>
  );

  function hits() {
    if (risk!.code === "SAFE") return <strong>{text.danger.noHit}</strong>;
    const told = risk!.hits.map((hit) => ({ player: hit.player, forms: formsOf(hit) }));
    // 全員分が一行に入らなければ、文と同じく、いちばん危ない人の形を見せる
    const shown = told.flatMap(({ forms }) => forms.flat()).length <= MAX_HIT_TILES ? told : told.filter(({ player }) => player === (risk!.worst ?? told[0]!.player));
    return (
      <span className="hits">
        {shown.map(({ player, forms }) => (
          <Fragment key={player}>
            {told.length > 1 && <small>{opponentName(study, player)}</small>}
            {forms.map((faces, i) => <span key={i}>{faces.map((face, j) => <TileFaceImage key={j} face={face} />)}</span>)}
          </Fragment>
        ))}
      </span>
    );
  }

  function formsOf({ holds, shapes, tile }: Threat): TileFace[][] {
    return holds.length > 0 ? holds.map((hold) => (isSuji ? sujiOf(hold) : hold).map(faceOf))
      // 相手が持つのは、自分の赤い牌ではなく、同じ種類の牌
      : shapes.map(({ shape, holds }) => (shape === "shanpon" || shape === "tanki" ? Array.from({ length: shape === "shanpon" ? 2 : 1 }, () => plain(tile)) : holds.map(faceOf)));
  }
}

const plain = (face: TileFace): TileFace => (face.startsWith("0") ? `5${face[1]}` : face) as TileFace;

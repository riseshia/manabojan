import type { ReactNode } from "react";
import type { TileFace, TileKind } from "@contract";
import type { Block, Candidate } from "../advisor/index";
import { kindOf } from "../advisor/tiles";
import { useText } from "../i18n/LangProvider";
import type { Study } from "./study";
import { discardOf } from "./StudyCard";
import { faceOf, TileFaceImage } from "./Tile";

type Group = { name: ReactNode; tiles: { face: TileFace | null; isMissing?: boolean }[] };
type Props = { study: Study; candidate: Candidate };

/** 一枚で当たる確率がこれより低ければ、少し危険と呼ぶ */
const SOME_DANGER = 0.05;
/** 当たる形が残る牌は、確率がどれだけ低くても安全の組に入れない */
const LEAST_DANGER = 1e-6;

/** 手牌を組ごとに分けた、一つの絵。推奨の牌と指した牌だけに印を付け、どの牌を指しても分け方は変えない */
export function Shape({ study, candidate }: Props) {
  const text = useText().answer;
  const { advice: { brief, candidates } } = study;
  const best = candidates.find(({ id }) => id === brief.candidateId)!;
  const groups = (brief.isFold ? dangerGroups() : null) ?? shapeGroups();
  if (!groups) return null;
  const size = groups.reduce((sum, { tiles }) => sum + tiles.length, 0);
  const [bestAt, shownAt] = [placeOf(best), placeOf(candidate)];
  return (
    <div className="shape" role="img" aria-label={brief.isFold ? text.danger.label : text.shape.label} style={{ "--tiles": size, "--gaps": groups.length - 1 } as React.CSSProperties}>
      {groups.map(({ name, tiles }, i) => (
        <div key={i} className="shapeGroup">
          <div>
            {tiles.map(({ face, isMissing }, j) => {
              const at = `${i}-${j}`;
              return (
                <span key={j} className={["shapeTile", isMissing && "is-missing", at === bestAt && "is-best", at === shownAt && at !== bestAt && "is-shown"].filter(Boolean).join(" ")}>
                  {face && <TileFaceImage face={face} />}
                </span>
              );
            })}
          </div>
          <small>{name}</small>
        </div>
      ))}
    </div>
  );

  /** 切る牌のある所。余る牌、手牌の右の順に探す */
  function placeOf(each: Candidate): string | null {
    const face = discardOf(each)?.tile;
    if (!face || !groups) return null;
    for (let i = groups.length - 1; i >= 0; i--) {
      const j = groups[i]!.tiles.findLastIndex((tile) => tile.face === face && !tile.isMissing);
      if (j >= 0) return `${i}-${j}`;
    }
    return null;
  }

  function shapeGroups(): Group[] | null {
    if (!brief.division) return null;
    const { blocks, left } = brief.division;
    const isTenpai = best.shanten === 0;
    return [
      ...blocks.map((block) => ({ name: nameOf(block, isTenpai), tiles: tilesOf(block) })),
      ...(left.length > 0 ? [{ name: text.shape.left, tiles: left.map((face) => ({ face })) }] : []),
    ];
  }

  function nameOf({ role, needs, missing }: Block, isTenpai: boolean): ReactNode {
    if (missing === 0) return role === "set" ? text.shape.set : text.shape.head;
    // 待ちの牌は薄い絵と文で見えるので、名前は形だけにする
    if (isTenpai) return text.shape.waits;
    return missing === 1 && needs.length <= 2 ? text.shape.needs(shortNames(needs)) : role === "set" ? text.shape.set : text.shape.head;
  }

  /** 文と同じく、リーチした人や鳴きの多い人に当たらない牌は安全とする。ほかの人のダマの見積もりは、見える根拠がないので混ぜない */
  function dangerGroups(): Group[] | null {
    const rated = candidates.flatMap((each) => (each.steps.length === 1 && discardOf(each) ? [{ face: discardOf(each)!.tile, rate: brief.effects[each.id]!.risk?.code === "THREAT" ? Math.max(LEAST_DANGER, each.forecast.dealInNow) : 0 }] : []));
    const listOf = (name: string, isIn: (rate: number) => boolean): Group[] => {
      const faces = [...new Set(rated.filter(({ rate }) => isIn(rate)).map(({ face }) => face))].sort((a, b) => kindOf(a) - kindOf(b));
      return faces.length > 0 ? [{ name, tiles: faces.map((face) => ({ face })) }] : [];
    };
    const { safe, some, high } = text.danger;
    return rated.length === 0 ? null : [
      ...listOf(safe, (rate) => rate === 0), ...listOf(some, (rate) => rate > 0 && rate < SOME_DANGER), ...listOf(high, (rate) => rate >= SOME_DANGER),
    ];
  }

  /** 「2·5」「4·7萬」。字牌は牌の名前 */
  function shortNames(kinds: TileKind[]): string {
    return kinds.every((kind) => kind < 27) ? kinds.map((kind) => (kind % 9) + 1).join(text.shape.and) : kinds.map((kind) => text.shape.honors[kind - 27]).join(text.shape.and);
  }
}

/** 足りない牌を、入る場所に薄く描く。まだ一枚しかない組は、何が入るか決まらないので空けておく */
function tilesOf({ held, needs, missing }: Block): Group["tiles"] {
  const own = held.map((face) => ({ face }));
  if (missing === 0) return own;
  if (missing > 1) return [...own, ...Array.from({ length: missing }, () => ({ face: null, isMissing: true }))];
  const missed = needs.map((kind) => ({ face: faceOf(kind), isMissing: true }));
  return [...own, ...missed].sort((a, b) => kindOf(a.face) - kindOf(b.face));
}

import { useEffect, useLayoutEffect, useState, type RefObject } from "react";
import type { PlayerView } from "@contract";
import type { ScreenBox, TableHandle, TableScene } from "../table/types";
import { absentTiles, evidenceKeys, sideOf } from "./marks";
import type { TileRef } from "../advisor/index";
import { useIsCompact, useIsPortrait, uiUnit } from "../ui/device";
import { useText } from "../i18n/LangProvider";
import { faceOf, TileName } from "./Tile";

const COMPACT_BADGE_HEIGHT = 16;
const PORTRAIT_BADGE_GAP = 1;

type Drawn = {
  badges: { left: number; top: number; rank: number }[];
  lines: string[];
  absent: { box: ScreenBox; kinds: number[] }[];
};

function unionOf(boxes: ScreenBox[]): ScreenBox {
  const left = Math.min(...boxes.map((box) => box.left));
  const top = Math.min(...boxes.map((box) => box.top));
  return {
    left,
    top,
    width: Math.max(...boxes.map((box) => box.left + box.width)) - left,
    height: Math.max(...boxes.map((box) => box.top + box.height)) - top,
  };
}

/** 指している文から、近いほうの縁まで引く */
function lineTo(from: DOMRect, to: ScreenBox): string {
  const y = from.top + from.height / 2;
  const right = to.left + to.width;
  const isLeftOfText = right < from.left;
  const endX = isLeftOfText ? right : to.left + to.width / 2;
  const endY = isLeftOfText ? to.top + to.height / 2 : from.top < to.top ? to.top : to.top + to.height;
  return `M${from.left - 4} ${y}H${from.left - 16}L${endX} ${endY}`;
}

type Props = {
  table: RefObject<TableHandle | null>;
  view: PlayerView;
  scene: TableScene;
  /** 手牌のkeyと推奨順位 */
  ranks: { key: string; rank: number }[];
  selected: string | null;
  evidence: TileRef[];
  /** 指している文の位置。なければ線を引かない */
  from: DOMRect | null;
};

export function Overlay({ table, view, scene, ranks, selected, evidence, from }: Props) {
  const [drawn, setDrawn] = useState<Drawn>({ badges: [], lines: [], absent: [] });
  const [resized, setResized] = useState(0);
  const text = useText();
  const isCompact = useIsCompact();
  const isPortrait = useIsPortrait();

  useEffect(() => {
    // The table measures itself with a ResizeObserver, which runs after this event.
    let timer = 0;
    const measureLater = () => {
      clearTimeout(timer);
      timer = window.setTimeout(() => setResized((count) => count + 1), 100);
    };
    window.addEventListener("resize", measureLater);
    return () => {
      clearTimeout(timer);
      window.removeEventListener("resize", measureLater);
    };
  }, []);

  const signature = JSON.stringify([ranks, selected, evidence, from]);
  useLayoutEffect(() => {
    const boxOf = (key: string) => table.current?.boxOf(key) ?? null;
    // 縦の画面では、持ち上がった牌の場所がそのまま返ってくる
    const lift = isPortrait ? 0 : 22 * uiUnit(innerWidth, innerHeight) - 4;
    // スマホでは手牌のすぐ上に解説の窓があるので、牌の上の縁に重ねる
    // 縦の画面の手牌は小さく、重ねると数字が隠れるので、列の上に出す
    const gap = isPortrait ? PORTRAIT_BADGE_GAP : isCompact ? -COMPACT_BADGE_HEIGHT : 4;
    const badges = ranks.flatMap(({ key, rank }) => {
      const box = boxOf(key);
      return box ? [{ left: box.left + box.width / 2, top: box.top - (isPortrait && key === selected ? -COMPACT_BADGE_HEIGHT : gap) - (key === selected ? lift : 0), rank }] : [];
    });
    const absent = [0, 1, 2, 3].flatMap((player) => {
      const kinds = absentTiles(evidence).filter((tile) => tile.player === player).map(({ kind }) => kind);
      if (kinds.length === 0) return [];
      const river = scene.seats[sideOf(player as PlayerView["me"], view.me)].river.flatMap(({ key }) => boxOf(key) ?? []);
      return river.length ? [{ box: unionOf(river), kinds }] : [];
    });
    const targets = [
      ...evidenceKeys(evidence, view, scene, selected).flatMap((key) => boxOf(key) ?? []),
      ...absent.map(({ box }) => box),
    ];
    setDrawn({ badges, absent, lines: from ? targets.map((box) => lineTo(from, box)) : [] });
  }, [table, view, scene, signature, resized, isCompact, isPortrait]);

  return (
    <div className="overlay">
      <svg aria-hidden="true">{drawn.lines.map((d, i) => <path key={i} d={d} />)}</svg>
      {drawn.absent.map(({ box, kinds }, i) => (
        <div key={i} className="absent" style={box}>
          <span className="ui-badge is-advice">
            {kinds.map((kind, j) => <span key={j}>{j > 0 && text.listDot}<TileName face={faceOf(kind)} /></span>)}{text.overlay.absentSuffix}
          </span>
        </div>
      ))}
      {drawn.badges.map(({ left, top, rank }) => (
        <span key={left} className={`rank ui-badge ${rank === 1 ? "is-advice" : ""}`} style={{ left, top }}>{!isCompact && text.overlay.recommended}<b>{isCompact ? text.overlay.shortRank(rank) : text.answer.rank(rank)}</b></span>
      ))}
    </div>
  );
}

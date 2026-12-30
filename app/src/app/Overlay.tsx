import { useEffect, useLayoutEffect, useState, type RefObject } from "react";
import type { PlayerView } from "@contract";
import type { ScreenBox, TableHandle, TableScene } from "../table/types";
import { absentTiles, sideOf } from "./marks";
import type { TileRef } from "../advisor/index";
import { useIsCompact, useIsPortrait, uiUnit } from "../ui/device";
import { useText } from "../i18n/LangProvider";
import { faceOf, TileName } from "./Tile";

const COMPACT_BADGE_HEIGHT = 16;
const PORTRAIT_BADGE_GAP = 1;

type Drawn = {
  badges: { left: number; top: number; rank: number }[];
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

type Props = {
  table: RefObject<TableHandle | null>;
  view: PlayerView;
  scene: TableScene;
  /** 手牌のkeyと推奨順位 */
  ranks: { key: string; rank: number }[];
  selected: string | null;
  evidence: TileRef[];
};

export function Overlay({ table, view, scene, ranks, selected, evidence }: Props) {
  const [drawn, setDrawn] = useState<Drawn>({ badges: [], absent: [] });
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

  const signature = JSON.stringify([ranks, selected, evidence]);
  useLayoutEffect(() => {
    const boxOf = (key: string) => table.current?.boxOf(key) ?? null;
    const unit = uiUnit(innerWidth, innerHeight);
    /** 牌の上の縁から札の下の縁まで。カードが手牌のすぐ上にあるので、牌の図柄のない縁に重ねる */
    const offsetOf = (key: string) => {
      // 縦の画面の手牌は小さく、重ねると数字が隠れるので、列の上に出す
      if (isPortrait) return key === selected ? COMPACT_BADGE_HEIGHT : -PORTRAIT_BADGE_GAP;
      if (isCompact) return COMPACT_BADGE_HEIGHT;
      return 2 * unit;
    };
    const badges = ranks.flatMap(({ key, rank }) => {
      const box = boxOf(key);
      return box ? [{ left: box.left + box.width / 2, top: box.top + offsetOf(key), rank }] : [];
    });
    const absent = [0, 1, 2, 3].flatMap((player) => {
      const kinds = absentTiles(evidence).filter((tile) => tile.player === player).map(({ kind }) => kind);
      if (kinds.length === 0) return [];
      const river = scene.seats[sideOf(player as PlayerView["me"], view.me)].river.flatMap(({ key }) => boxOf(key) ?? []);
      return river.length ? [{ box: unionOf(river), kinds }] : [];
    });
    setDrawn({ badges, absent });
  }, [table, view, scene, signature, resized, isCompact, isPortrait]);

  return (
    <div className="overlay">
      {drawn.absent.map(({ box, kinds }, i) => (
        <div key={i} className="absent" style={box}>
          <span className="ui-badge is-advice">
            {kinds.map((kind, j) => <span key={j}>{j > 0 && text.listDot}<TileName face={faceOf(kind)} /></span>)}{text.answer.absentSuffix}
          </span>
        </div>
      ))}
      {drawn.badges.map(({ left, top, rank }) => (
        <span key={left} className={`rank ui-badge ${rank === 1 ? "is-advice" : ""}`} style={{ left, top }}><b>{(isCompact ? text.answer.shortRank : text.answer.rank)(rank)}</b></span>
      ))}
    </div>
  );
}

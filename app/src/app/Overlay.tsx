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
/** 縦の画面の右端の牌に付いても、札を画面の外へ出さない */
const DISCARDED_HALF_WIDTH = 24;

type Drawn = {
  badges: { left: number; top: number; rank: number }[];
  absent: { box: ScreenBox; kinds: number[] }[];
  discarded: { left: number; top: number } | null;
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
  /** 振り返りで、実際に切った牌 */
  discarded: string | null;
  evidence: TileRef[];
};

export function Overlay({ table, view, scene, ranks, selected, discarded, evidence }: Props) {
  const [drawn, setDrawn] = useState<Drawn>({ badges: [], absent: [], discarded: null });
  const [resized, setResized] = useState(0);
  const text = useText();
  const isCompact = useIsCompact();
  const isPortrait = useIsPortrait();

  useEffect(() => {
    // 卓の大きさはResizeObserverで決まり、このイベントのあとに更新される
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

  const signature = JSON.stringify([ranks, selected, discarded, evidence]);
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
      // 横に持ったスマホでは札の場所が重なる。見ている牌の順位はカードにもある
      if (!box || (isCompact && !isPortrait && key === selected && key === discarded)) return [];
      // 横の画面で選んだ牌は、数字が見えるよう、持ち上がって空いた下の端に付ける。上の端はボタンの下に入ることがある
      const top = isCompact && !isPortrait && key === selected ? box.top + box.height : box.top + offsetOf(key);
      return [{ left: box.left + box.width / 2, top, rank }];
    });
    const absent = [0, 1, 2, 3].flatMap((player) => {
      const kinds = absentTiles(evidence).filter((tile) => tile.player === player).map(({ kind }) => kind);
      if (kinds.length === 0) return [];
      const river = scene.seats[sideOf(player as PlayerView["me"], view.me)].river.flatMap(({ key }) => boxOf(key) ?? []);
      return river.length ? [{ box: unionOf(river), kinds }] : [];
    });
    const box = discarded ? boxOf(discarded) : null;
    // 縦の画面では牌の下に余白がないので、順位の札のさらに上に出す
    const bottom = box && (isPortrait ? box.top - (discarded === selected ? 0 : COMPACT_BADGE_HEIGHT + 2 * PORTRAIT_BADGE_GAP) : box.top + box.height + (isCompact ? 0 : 8 * unit));
    const half = isPortrait ? DISCARDED_HALF_WIDTH : 0;
    setDrawn({ badges, absent, discarded: box && { left: Math.min(box.left + box.width / 2, innerWidth - half), top: bottom! } });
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
      {drawn.discarded && <span className="discarded ui-badge" style={drawn.discarded}>{text.marks.discarded}</span>}
      {drawn.badges.map(({ left, top, rank }) => (
        <span key={left} className={`rank ui-badge ${rank === 1 ? "is-advice" : ""}`} style={{ left, top }}><b>{(isCompact ? text.answer.shortRank : text.answer.rank)(rank)}</b></span>
      ))}
    </div>
  );
}

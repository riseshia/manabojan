import type { TileFace } from "@contract";
import { forwardRef, type PointerEvent, useEffect, useImperativeHandle, useMemo, useRef, useState } from "react";
import type { ScreenBox, Side, TableHandle, TableMark, TableProps } from "../table/types.ts";
import { tileText } from "../explain/inline.ts";
import { useLang, useText } from "../i18n/LangProvider.tsx";
import { useIsCompact, useIsPortrait, uiUnit } from "../ui/device.ts";
import { isClickOfTouch, usePress } from "../ui/press.ts";
import { rich, term } from "../ui/ruby.tsx";
import { type Camera, createCamera, createCompactStage, createPortraitStage, type Insets, PORTRAIT_ROWS, project, projectTile, type Stage } from "./camera.ts";
import { drawCenterPanel, panelSignature } from "./centerPanel.ts";
import { doraIndicators, layoutTable, type Placement, SIDES, type TableStyle } from "./layout.ts";
import { add, type Pose, type Vec3 } from "./math.ts";
import { createRenderer, type Glow, type Renderer, type RenderTile } from "./renderer.ts";
import "../ui/theme.css";
import "./table3d.css";
import { type Callout, calloutsBetween, RIICHI_HOLD_MS } from "./callouts.ts";
import { loadTileImages, tileImageUrl } from "./tileImages.ts";

type Status = "loading" | "ready" | "noWebgl" | "noImages";

const MAX_PIXELS = 2560 * 1440;
// 河の牌が小さいスマホは細かく写したいが、画素の密度をそのまま使うと描画の負担が大きい
const COMPACT_MAX_RATIO = 2.5;
const RESTORE_WAIT_MS = 2000;
// 端末を左右逆に持ち替えると、大きさは同じままノッチの側だけが変わる
const TURN_SETTLE_MS = 300;
const NO_INSETS: Insets = { left: 0, right: 0, top: 0, bottom: 0 };
const INITIAL_SIZE = { width: 1280, height: 720, ratio: 1, insets: NO_INSETS };
const LIFT = { selected: 0.4, hovered: 0.16 };
const HOVER_STRENGTH = 0.4;
// 自分の手牌の図柄の上辺へ向かう向き
const LIFT_DIRECTION: Vec3 = [0, 0.75, -0.66];

const CYAN: Vec3 = [0.55, 0.92, 1];
const GOLD: Vec3 = [1, 0.76, 0.2];
const GLOW: Record<TableMark["kind"], Vec3> = {
  selected: CYAN,
  use: CYAN,
  evidence: GOLD,
  discard: GOLD,
  target: [1, 0.97, 0.88],
};

const DIM = { tsumogiri: 0.2, behindEvidence: 0.42, unselectable: 0.6 };

/** 左右の名札は手牌の中央の真横、自分と対面は手牌の並び始めの隣。卓の中心に対して点対称になる */
const PLATE_ANCHOR: Record<Side, Vec3> = {
  me: [-10.95, 0, 10.7],
  right: [12.88, 0, 0],
  across: [7.2, 0, -11.95],
  left: [-12.88, 0, 0],
};
/** 宣言の札を出す点。河の3段目の外側で、宣言牌と副露した牌を隠さない */
const CALLOUT_ANCHOR: Record<Side, Vec3> = { me: [0, 0, 6.8], right: [7.3, 0, 0], across: [0, 0, -8], left: [-7.3, 0, 0] };
const CALLOUT_MS = 1400;
/** 画面の端で切れないための、宣言の札の幅の半分 */
const CALLOUT_REACH = 70;

/** スマホの名札。左右は卓の横、対面はその手牌の隣に寄せ、画面の端で止める */
const COMPACT_PLATE = { width: 108, height: 44, margin: 6 };
const COMPACT_PLATE_ANCHOR: Record<"side" | "across", Vec3> = { side: [9.5, 0, 0], across: [5.1, 0, -8.6] };

function compactPlateAt(side: Side, { table, handTop }: Stage, insets: Insets, coveredRight: number): { x: number; y: number } {
  const { width, height, margin } = COMPACT_PLATE;
  const [anchorX, y, z] = COMPACT_PLATE_ANCHOR.side;
  const left = project(table, [-anchorX, y, z]);
  const right = project(table, [anchorX, y, z]);
  const leftEdge = Math.max(left.x - margin, insets.left + margin + width);
  if (side === "left") return { x: leftEdge, y: left.y };
  // 卓に寄せると、上家の副露に重なる
  if (side === "me") return { x: insets.left + margin + width, y: handTop - margin };
  if (side === "right") return { x: Math.min(right.x + margin, table.width - insets.right - margin - width), y: right.y };
  const across = project(table, COMPACT_PLATE_ANCHOR.across).x;
  return { x: Math.min(across, table.width - insets.right - coveredRight - margin - width), y: insets.top + margin + height / 2 };
}

/** 縦の画面では、相手3人の名札を卓の奥に座っている順に、自分の名札をボタンの行の左に置く */
function portraitPlateAt(side: Side, { table, bandTop }: Stage, insets: Insets): { x: number; y: number } {
  const { width, height, margin } = COMPACT_PLATE;
  const y = insets.top + PORTRAIT_ROWS.status + height / 2;
  if (side === "me") return { x: insets.left + margin, y: bandTop + PORTRAIT_ROWS.band - height / 2 };
  if (side === "left") return { x: insets.left + margin, y };
  return { x: side === "right" ? table.width - insets.right - margin - width : (table.width - width) / 2, y };
}

const RAISED_SCALE = 1.5;

/** 細い手牌は指に隠れるので、選んだ牌を大きくして手牌の列の上へ出す。両端の牌は画面からはみ出さないよう内へ寄せる */
function raisedPose({ position: [x, y, z], rotation, scale }: Pose, { lean, handStart }: TableStyle["myRow"]): Pose {
  const reach = -handStart - (scale * RAISED_SCALE) / 2;
  const [up, out] = [scale * 1.15, scale * 0.8];
  return {
    position: [Math.min(reach, Math.max(-reach, x)), y + up * Math.cos(lean) + out * Math.sin(lean), z - up * Math.sin(lean) + out * Math.cos(lean)],
    rotation,
    scale: scale * RAISED_SCALE,
  };
}

const contains = ({ left, top, width, height }: ScreenBox, x: number, y: number) => x >= left && x <= left + width && y >= top && y <= top + height;

function toRenderTile(
  placement: Placement,
  { marks, selectableKeys, hoveredKey, hasEvidence }: Pick<TableProps, "marks" | "selectableKeys"> & { hoveredKey: string | null; hasEvidence: boolean },
): RenderTile {
  const { key, face, zone, side } = placement;
  const own = marks.filter((mark) => mark.key === key);
  const isMyHand = zone === "hand" && side === "me";
  const isSelected = own.some((mark) => mark.kind === "selected");
  const isHovered = isMyHand && hoveredKey === key && selectableKeys.includes(key);
  const lift = !isMyHand ? 0 : isSelected ? LIFT.selected : isHovered ? LIFT.hovered : 0;
  const [x, y, z] = LIFT_DIRECTION;
  // リーチ宣言中のように選べる牌が限られるときは、選べない牌を沈める
  const isUnselectable = isMyHand && selectableKeys.length > 0 && !selectableKeys.includes(key);
  const isBehindEvidence = zone === "river" && hasEvidence && own.length === 0;
  const glow: Glow | null = own[0]
    ? { color: GLOW[isSelected ? "selected" : own[0].kind], strength: 1 }
    : isHovered ? { color: CYAN, strength: HOVER_STRENGTH } : null;
  return {
    key,
    face,
    pose: lift === 0 ? placement.pose : { ...placement.pose, position: add(placement.pose.position, [x * lift, y * lift, z * lift]) },
    dim: isBehindEvidence ? DIM.behindEvidence : isUnselectable ? DIM.unselectable : placement.isTsumogiri ? DIM.tsumogiri : 0,
    isFloating: placement.isFloating,
    glow,
  };
}

export const Table3D = forwardRef<TableHandle, TableProps>(function Table3D({ scene, marks, selectableKeys, onIntent, wins, coveredRight = 0, coveredBottom = 0 }, ref) {
  const lang = useLang();
  const text = useText();
  const tileName = (face: TileFace) => tileText(face, lang).text;
  const nameOf = (side: Side) => (side === "me" ? text.me : `CPU ${SIDES.indexOf(side)}`);
  const rootRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [renderer, setRenderer] = useState<Renderer | null>(null);
  const [status, setStatus] = useState<Status>("loading");
  const [contextGeneration, setContextGeneration] = useState(0);
  const isCompact = useIsCompact();
  const isPortrait = useIsPortrait();
  const [canvasGeneration, setCanvasGeneration] = useState(0);
  const [size, setSize] = useState(INITIAL_SIZE);
  const [hoveredKey, setHoveredKey] = useState<string | null>(null);
  const [called, setCalled] = useState<{ id: number; callouts: Callout[] }>({ id: 0, callouts: [] });
  const previousSceneRef = useRef(scene);

  useEffect(() => {
    const root = rootRef.current!;
    const measure = () => {
      const { clientWidth: width, clientHeight: height } = root;
      if (width === 0 || height === 0) return;
      const maxRatio = isCompact ? COMPACT_MAX_RATIO : 2;
      const ratio = Math.min(maxRatio, Math.max(1.5, devicePixelRatio), Math.sqrt(MAX_PIXELS / (width * height)));
      const style = getComputedStyle(root);
      const insets = {
        left: parseFloat(style.paddingLeft),
        right: parseFloat(style.paddingRight),
        top: parseFloat(style.paddingTop),
        bottom: parseFloat(style.paddingBottom),
      };
      setSize({ width, height, ratio, insets });
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(root);
    const onTurn = () => setTimeout(measure, TURN_SETTLE_MS);
    window.addEventListener("orientationchange", onTurn);
    return () => {
      observer.disconnect();
      window.removeEventListener("orientationchange", onTurn);
    };
  }, [isCompact]);

  const restart = () => {
    setStatus("loading");
    setContextGeneration((generation) => generation + 1);
  };
  const restartOnNewCanvas = () => {
    setCanvasGeneration((generation) => generation + 1);
    restart();
  };
  useEffect(() => {
    const canvas = canvasRef.current!;
    let created: Renderer | null = null;
    let isDisposed = false;
    const start = async () => {
      const gl = canvas.getContext("webgl2", { antialias: true, alpha: false });
      if (!gl) return setStatus("noWebgl");
      const images = await loadTileImages().catch((error: unknown) => {
        console.error(error);
        return null;
      });
      if (isDisposed) return;
      if (!images) return setStatus("noImages");
      try {
        created = createRenderer(gl, images);
        setRenderer(created);
        setStatus("ready");
      } catch (error) {
        console.error(error);
        setStatus("noWebgl");
      }
    };
    void start();
    let timer = 0;
    // 別のアプリから戻っても描画が返されないブラウザーがあるので、待っても来なければ新しいcanvasで始め直す
    const restartLater = () => {
      clearTimeout(timer);
      if (document.visibilityState === "visible" && canvas.getContext("webgl2")?.isContextLost()) timer = window.setTimeout(restartOnNewCanvas, RESTORE_WAIT_MS);
    };
    const onLost = (event: Event) => {
      event.preventDefault();
      setStatus("loading");
      restartLater();
    };
    document.addEventListener("visibilitychange", restartLater);
    canvas.addEventListener("webglcontextlost", onLost);
    canvas.addEventListener("webglcontextrestored", restart);
    return () => {
      isDisposed = true;
      created?.dispose();
      setRenderer(null);
      clearTimeout(timer);
      document.removeEventListener("visibilitychange", restartLater);
      canvas.removeEventListener("webglcontextlost", onLost);
      canvas.removeEventListener("webglcontextrestored", restart);
    };
  }, [contextGeneration]);

  const { insets } = size;
  const stage = useMemo(
    () => {
      const { width, height, insets } = size;
      if (isPortrait) return createPortraitStage(width, height, insets, coveredBottom * height);
      return isCompact ? createCompactStage(width, height, insets, coveredRight) : null;
    },
    [isCompact, isPortrait, size, coveredRight, coveredBottom],
  );
  const wideCamera = useMemo(() => createCamera(size.width, size.height), [size]);
  const camera: Camera = stage?.table ?? wideCamera;
  const handCamera: Camera = stage?.hand ?? wideCamera;
  // 解説を開いて卓だけが動くときは、牌を並べ直さない
  const styleKey = JSON.stringify(stage?.style.myRow);
  const placements = useMemo(() => layoutTable(scene, stage?.style), [scene, isCompact, isPortrait, styleKey]);
  const selectedKey = marks.find(({ key, kind }) => kind === "selected" && placements.some((tile) => tile.key === key && tile.zone === "hand" && tile.side === "me"))?.key;
  const raised = useMemo(() => {
    const placement = isPortrait && placements.find(({ key }) => key === selectedKey);
    return placement ? { key: placement.key, pose: raisedPose(placement.pose, stage!.style.myRow) } : null;
  }, [isPortrait, placements, selectedKey]);
  const boxes = useMemo(
    () => new Map(placements.map(({ key, pose, isFloating }) => [key, projectTile(isFloating ? handCamera : camera, raised?.key === key ? raised.pose : pose)])),
    [placements, raised, camera, handCamera],
  );
  const signature = panelSignature(scene);
  const riichiSignature = SIDES.map((side) => scene.seats[side].riichi === "accepted").join();
  const sceneRef = useRef(scene);
  sceneRef.current = scene;

  useEffect(() => renderer?.setCamera(camera, handCamera, size.ratio, isCompact), [renderer, camera, handCamera, size.ratio, isCompact]);
  useEffect(() => renderer?.setPanel((c) => drawCenterPanel(c, sceneRef.current, lang, text)), [renderer, signature, lang, text]);
  useEffect(() => {
    const isAccepted = (side: Side) => sceneRef.current.seats[side].riichi === "accepted";
    renderer?.setRiichi({ me: isAccepted("me"), right: isAccepted("right"), across: isAccepted("across"), left: isAccepted("left") });
  }, [renderer, riichiSignature]);
  useEffect(() => {
    const hasEvidence = marks.some((mark) => mark.kind === "evidence");
    const isRiichi = calloutsBetween(previousSceneRef.current, scene).some(({ kind }) => kind === "riichi");
    renderer?.setTiles(
      placements.map((placement) => {
        const tile = toRenderTile(placement, { marks, selectableKeys, hoveredKey, hasEvidence });
        return raised?.key === tile.key ? { ...tile, pose: raised.pose } : tile;
      }),
      { shouldAnimate: !matchMedia("(prefers-reduced-motion: reduce)").matches, delayMs: isRiichi ? RIICHI_HOLD_MS : 0 },
    );
  }, [renderer, placements, raised, marks, selectableKeys, hoveredKey]);

  useEffect(() => {
    const callouts = calloutsBetween(previousSceneRef.current, scene);
    previousSceneRef.current = scene;
    if (callouts.length > 0) setCalled(({ id }) => ({ id: id + 1, callouts }));
  }, [scene]);
  useEffect(() => {
    if (called.callouts.length === 0) return;
    const timer = setTimeout(() => setCalled(({ id }) => ({ id, callouts: [] })), CALLOUT_MS);
    return () => clearTimeout(timer);
  }, [called]);

  useImperativeHandle(
    ref,
    () => ({
      boxOf: (key): ScreenBox | null => {
        const box = boxes.get(key);
        const root = rootRef.current?.getBoundingClientRect();
        return box && root ? { ...box, left: box.left + root.left, top: box.top + root.top } : null;
      },
    }),
    [boxes],
  );

  const hover = (key: string | null) => {
    setHoveredKey(key);
    onIntent({ kind: "hover", key });
  };
  // 牌にフォーカスが移ると、Enterが牌のクリックと打牌の両方に効いてしまう
  const keepFocus = (event: PointerEvent) => event.preventDefault();
  const unit = uiUnit(size.width, size.height);
  const myTiles = placements.filter((placement) => placement.zone === "hand" && placement.side === "me");
  const keyAt = (x: number) => {
    const distanceTo = (key: string) => {
      const { left, width } = boxes.get(key)!;
      return Math.abs(x - left - width / 2);
    };
    return myTiles.map(({ key }) => key).reduce<string | null>((near, key) => (near === null || distanceTo(key) < distanceTo(near) ? key : near), null);
  };
  const hold = (key: string | null) => {
    if (key !== null && key === hoveredKey) return;
    setHoveredKey(key);
    onIntent({ kind: "hold", key });
  };
  const handPress = usePress({
    isSwipeable: true,
    onTap: ({ x, y }) => {
      const key = raised && contains(boxes.get(raised.key)!, x, y) ? raised.key : keyAt(x);
      if (key && selectableKeys.includes(key)) onIntent({ kind: "select", key });
    },
    onSlide: (x) => {
      const key = keyAt(x);
      if (key && selectableKeys.includes(key)) onIntent({ kind: "slide", key });
    },
    onHold: (x) => hold(keyAt(x)),
    onHoldMove: (x) => hold(keyAt(x)),
    onHoldEnd: () => hold(null),
  });
  const feltPress = usePress({ onTap: () => onIntent({ kind: "clear" }) });
  const dora = doraIndicators(scene.wall);
  const notice = status === "ready" ? null : text.table[status];
  // アガリは局の終わりなので、次の宣言を待たずに出したままにする
  const callouts: Callout[] = wins?.length ? wins.map(({ side, kind }) => ({ side, kind })) : called.callouts;

  return (
    <div ref={rootRef} className={`table3d ui ${coveredRight > 0 ? "is-covered" : ""}`} style={{ "--u": `${unit}px` }}>
      <canvas key={canvasGeneration} ref={canvasRef} className={status === "ready" ? "is-ready" : ""} aria-hidden="true" {...feltPress.handlers} />
      <div className="table3d-vignette" />
      {notice && (
        <div className="table3d-notice" role={status === "loading" ? "status" : "alert"}>
          <p>{notice}</p>
          {status === "noImages" && <button className="ui-button" onClick={restart}>{text.table.reload}</button>}
        </div>
      )}

      <section className="table3d-round ui-panel">
        <div className="table3d-dora-title">{rich(text.table.dora)}</div>
        <div className="table3d-dora" role="img" aria-label={`${text.table.doraName} ${dora.map(tileName).join(text.listComma)}`}>
          {Array.from({ length: 5 }, (_, index) => {
            const face = dora[index];
            return <i key={index} className={`ui-tile ${face ? "" : "is-back"}`} style={face === undefined ? undefined : { backgroundImage: `url("${tileImageUrl(face)}")` }} />;
          })}
        </div>
        <div className="table3d-stakes">
          <span><b className="ui-digits">{scene.honba}</b>{rich(text.table.honba)}</span>
          <span>{rich(text.table.deposits)}{text.wordGap}<b className="ui-digits">{scene.deposits * 1000}</b>{text.pointUnit}</span>
        </div>
      </section>

      {SIDES.map((side) => {
        const seat = scene.seats[side];
        // 解説を開いている間は、窓に隠れる名札と、河や副露に重なる名札を出さない
        if (coveredRight > 0 && side !== "across") return null;
        const { x, y } = isPortrait ? portraitPlateAt(side, stage!, insets) : stage ? compactPlateAt(side, stage, insets, coveredRight) : project(camera, PLATE_ANCHOR[side]);
        return (
          <section key={side} className={`table3d-plate ui-panel is-${side} ${seat.isTurn ? "is-turn" : ""}`} style={{ left: x, top: y }}>
            <span className={`ui-wind ${seat.isDealer ? "is-dealer" : ""}`}>{text.winds[seat.wind]}</span>
            <span className="table3d-name">
              {nameOf(side)}
              {seat.riichi !== "none" && <span className="ui-badge is-alert">{text.actions.riichi}</span>}
            </span>
            <span className="table3d-score ui-digits">{seat.score}</span>
          </section>
        );
      })}

      <div role="status">
        {callouts.map(({ side, kind }) => {
          const { x: anchorX, y } = project(camera, CALLOUT_ANCHOR[side]);
          const x = isPortrait ? Math.min(camera.width - CALLOUT_REACH, Math.max(CALLOUT_REACH, anchorX)) : anchorX;
          return (
            <p key={`${called.id}-${side}-${kind}`} className={`table3d-callout is-${side}`} style={{ left: x, top: y }}>
              <strong>{text.actions[kind]}</strong>
              <span>{nameOf(side)}</span>
            </p>
          );
        })}
      </div>

      <div className="table3d-hand" {...handPress.handlers}>
        {myTiles.map(({ key, face }) => {
          const box = boxes.get(key)!;
          const isSelectable = selectableKeys.includes(key);
          // 細い牌ほど指が上下にずれるので、縦の画面では画面の下の端までを押せる場所にする
          const lift = isPortrait ? 14 : 10 * unit;
          const bottom = isPortrait && key !== raised?.key ? size.height : box.top + box.height;
          return (
            <button
              key={key}
              type="button"
              tabIndex={-1}
              className="table3d-hit"
              aria-label={face ? tileName(face) : text.tile}
              aria-disabled={!isSelectable}
              aria-pressed={marks.some((mark) => mark.key === key && mark.kind === "selected")}
              style={{ left: box.left, top: box.top - lift, width: box.width, height: bottom - box.top + lift, zIndex: key === raised?.key ? 1 : undefined }}
              onPointerDown={keepFocus}
              onPointerEnter={(event) => event.pointerType === "mouse" && hover(key)}
              onPointerLeave={(event) => event.pointerType === "mouse" && hover(null)}
              onClick={() => isSelectable && !isClickOfTouch() && onIntent({ kind: "select", key })}
            />
          );
        })}
      </div>

      {placements.filter(({ isCalled }) => isCalled).map(({ key }) => {
        const { left, top, width } = boxes.get(key)!;
        return <span key={key} className="table3d-called" style={{ left: left + width, top }}>{text.table.called}</span>;
      })}

      {marks.map((mark) => {
        const box = boxes.get(mark.key);
        if (!mark.label || !box) return null;
        const isLifted = marks.some(({ key, kind }) => key === mark.key && kind === "selected") && myTiles.some(({ key }) => key === mark.key);
        return (
          <span
            key={`${mark.key}-${mark.kind}`}
            className={`table3d-label is-${mark.kind}`}
            style={{ left: box.left + box.width / 2, top: box.top - (isLifted && !isPortrait ? 24 : 6) * unit }}
          >
            {term(mark.label, mark.reading)}
          </span>
        );
      })}
    </div>
  );
});

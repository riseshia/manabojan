import { forwardRef, type PointerEvent, useEffect, useImperativeHandle, useMemo, useRef, useState } from "react";
import type { ScreenBox, Side, TableHandle, TableMark, TableProps } from "../table/types.ts";
import { createCamera, project, projectTile } from "./camera.ts";
import { drawCenterPanel, panelSignature } from "./centerPanel.ts";
import { doraIndicators, layoutTable, type Placement, SIDES } from "./layout.ts";
import { add, type Vec3 } from "./math.ts";
import { createRenderer, type Glow, type Renderer, type RenderTile } from "./renderer.ts";
import "../ui/theme.css";
import "./table3d.css";
import { type Callout, calloutsBetween } from "./callouts.ts";
import { loadTileImages, tileImageUrl } from "./tileImages.ts";
import { tileName } from "./tileName.ts";

type Status = "loading" | "ready" | "noWebgl" | "noImages";

const MAX_PIXELS = 2560 * 1440;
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
const CALLED_OPACITY = 0.34;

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

const READINGS: Record<string, string> = {
  上家: "カミチャ", 下家: "シモチャ", 対面: "トイメン",
  東家: "トンチャ", 南家: "ナンチャ", 西家: "シャーチャ", 北家: "ペーチャ",
};

function Term({ children: text }: { children: string }) {
  const reading = READINGS[text];
  return reading ? <ruby>{text}<rt>{reading}</rt></ruby> : text;
}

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
    opacity: placement.isCalled ? CALLED_OPACITY : 1,
    isFloating: isMyHand,
    glow,
  };
}

const NOTICE: Partial<Record<Status, string>> = {
  loading: "卓を準備しています",
  noWebgl: "卓を表示できません。ブラウザの設定で、WebGL2とハードウェアアクセラレーションを有効にしてください。",
  noImages: "牌の画像を読み込めませんでした。ページを再読み込みしてください。",
};

export const Table3D = forwardRef<TableHandle, TableProps>(function Table3D({ scene, marks, selectableKeys, onIntent, wins }, ref) {
  const rootRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [renderer, setRenderer] = useState<Renderer | null>(null);
  const [status, setStatus] = useState<Status>("loading");
  const [contextGeneration, setContextGeneration] = useState(0);
  const [size, setSize] = useState({ width: 1280, height: 720, ratio: 1 });
  const [hoveredKey, setHoveredKey] = useState<string | null>(null);
  const [called, setCalled] = useState<{ id: number; callouts: Callout[] }>({ id: 0, callouts: [] });
  const previousSceneRef = useRef(scene);

  useEffect(() => {
    const root = rootRef.current!;
    const measure = () => {
      const { clientWidth: width, clientHeight: height } = root;
      if (width === 0 || height === 0) return;
      const ratio = Math.min(2, Math.max(1.5, devicePixelRatio), Math.sqrt(MAX_PIXELS / (width * height)));
      setSize({ width, height, ratio });
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(root);
    return () => observer.disconnect();
  }, []);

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
    const onLost = (event: Event) => {
      event.preventDefault();
      setStatus("loading");
    };
    const onRestored = () => setContextGeneration((generation) => generation + 1);
    canvas.addEventListener("webglcontextlost", onLost);
    canvas.addEventListener("webglcontextrestored", onRestored);
    return () => {
      isDisposed = true;
      created?.dispose();
      setRenderer(null);
      canvas.removeEventListener("webglcontextlost", onLost);
      canvas.removeEventListener("webglcontextrestored", onRestored);
    };
  }, [contextGeneration]);

  const camera = useMemo(() => createCamera(size.width, size.height), [size.width, size.height]);
  const placements = useMemo(() => layoutTable(scene), [scene]);
  const boxes = useMemo(
    () => new Map(placements.map((placement) => [placement.key, projectTile(camera, placement.pose)])),
    [placements, camera],
  );
  const signature = panelSignature(scene);
  const riichiSignature = SIDES.map((side) => scene.seats[side].riichi === "accepted").join();
  const sceneRef = useRef(scene);
  sceneRef.current = scene;

  useEffect(() => renderer?.setCamera(camera, size.ratio), [renderer, camera, size.ratio]);
  useEffect(() => renderer?.setPanel((c) => drawCenterPanel(c, sceneRef.current)), [renderer, signature]);
  useEffect(() => {
    const isAccepted = (side: Side) => sceneRef.current.seats[side].riichi === "accepted";
    renderer?.setRiichi({ me: isAccepted("me"), right: isAccepted("right"), across: isAccepted("across"), left: isAccepted("left") });
  }, [renderer, riichiSignature]);
  useEffect(() => {
    const hasEvidence = marks.some((mark) => mark.kind === "evidence");
    renderer?.setTiles(
      placements.map((placement) => toRenderTile(placement, { marks, selectableKeys, hoveredKey, hasEvidence })),
      { shouldAnimate: !matchMedia("(prefers-reduced-motion: reduce)").matches },
    );
  }, [renderer, placements, marks, selectableKeys, hoveredKey]);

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
  const unit = Math.min(size.width / 1280, size.height / 720);
  const myTiles = placements.filter((placement) => placement.zone === "hand" && placement.side === "me");
  const dora = doraIndicators(scene.wall);
  const notice = NOTICE[status];
  // アガリは局の終わりなので、次の宣言を待たずに出したままにする
  const callouts: Callout[] = wins?.length ? wins.map(({ side, kind }) => ({ side, text: kind === "ron" ? "ロン" : "ツモ" })) : called.callouts;

  return (
    <div ref={rootRef} className="table3d ui" style={{ "--u": `${unit}px` }}>
      <canvas ref={canvasRef} className={status === "ready" ? "is-ready" : ""} aria-hidden="true" />
      <div className="table3d-vignette" />
      {notice && <p className="table3d-notice" role={status === "loading" ? "status" : "alert"}>{notice}</p>}

      <section className="table3d-round ui-panel">
        <div className="table3d-dora-title"><ruby>ドラ表示牌<rt>ドラヒョウジハイ</rt></ruby></div>
        <div className="table3d-dora" role="img" aria-label={`ドラ表示牌 ${dora.map(tileName).join("、")}`}>
          {Array.from({ length: 5 }, (_, index) => {
            const face = dora[index];
            return <i key={index} className={`ui-tile ${face ? "" : "is-back"}`} style={face === undefined ? undefined : { backgroundImage: `url("${tileImageUrl(face)}")` }} />;
          })}
        </div>
        <div className="table3d-stakes">
          <span><b className="ui-digits">{scene.honba}</b><ruby>本場<rt>ホンバ</rt></ruby></span>
          <span><ruby>供託<rt>キョウタク</rt></ruby><b className="ui-digits">{scene.deposits * 1000}</b>点</span>
        </div>
      </section>

      {SIDES.map((side) => {
        const seat = scene.seats[side];
        const { x, y } = project(camera, PLATE_ANCHOR[side]);
        return (
          <section key={side} className={`table3d-plate ui-panel is-${side} ${seat.isTurn ? "is-turn" : ""}`} style={{ left: x, top: y }}>
            <span className={`ui-wind ${seat.isDealer ? "is-dealer" : ""}`}>{seat.wind}</span>
            <span className="table3d-name">
              <Term>{seat.name}</Term>
              {seat.riichi !== "none" && <span className="ui-badge is-alert">リーチ</span>}
            </span>
            <span className="table3d-score ui-digits">{seat.score}</span>
          </section>
        );
      })}

      <div role="status">
        {callouts.map(({ side, text }) => {
          const { x, y } = project(camera, CALLOUT_ANCHOR[side]);
          return (
            <p key={`${called.id}-${side}-${text}`} className={`table3d-callout is-${side}`} style={{ left: x, top: y }}>
              <strong>{text}</strong>
              <span>{scene.seats[side].name}</span>
            </p>
          );
        })}
      </div>

      {myTiles.map(({ key, face }) => {
        const box = boxes.get(key)!;
        const isSelectable = selectableKeys.includes(key);
        const lift = 10 * unit;
        return (
          <button
            key={key}
            type="button"
            tabIndex={-1}
            className="table3d-hit"
            aria-label={face ? tileName(face) : "牌"}
            aria-disabled={!isSelectable}
            aria-pressed={marks.some((mark) => mark.key === key && mark.kind === "selected")}
            style={{ left: box.left, top: box.top - lift, width: box.width, height: box.height + lift }}
            onPointerDown={keepFocus}
            onPointerEnter={() => hover(key)}
            onPointerLeave={() => hover(null)}
            onClick={() => isSelectable && onIntent({ kind: "select", key })}
          />
        );
      })}

      {marks.map((mark) => {
        const box = boxes.get(mark.key);
        if (!mark.label || !box) return null;
        const isLifted = marks.some(({ key, kind }) => key === mark.key && kind === "selected") && myTiles.some(({ key }) => key === mark.key);
        return (
          <span
            key={`${mark.key}-${mark.kind}`}
            className={`table3d-label is-${mark.kind}`}
            style={{ left: box.left + box.width / 2, top: box.top - (isLifted ? 24 : 6) * unit }}
          >
            {mark.reading ? <ruby>{mark.label}<rt>{mark.reading}</rt></ruby> : mark.label}
          </span>
        );
      })}
    </div>
  );
});

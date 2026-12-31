import type { ScreenBox } from "../table/types.ts";
import { COMPACT_STYLE, handPoint, PORTRAIT_STYLE, type TableStyle, TILE_DEPTH, TILE_HEIGHT, TILE_WIDTH, WIDE_STYLE } from "./layout.ts";
import { add, lookAt, multiply, perspective, type Pose, poseMatrix, transform, type Mat4, type Vec3 } from "./math.ts";

export type Camera = { viewProjection: Mat4; eye: Vec3; width: number; height: number };

const DISTANCE = 38.4;
const TARGET: Vec3 = [0, 0, 0.7];
/** 卓を見下ろす角度と、目の位置 */
type View = { pitch: number; eye: Vec3 };
function createView(degrees: number, distance = DISTANCE): View {
  const pitch = (degrees * Math.PI) / 180;
  return { pitch, eye: add(TARGET, [0, Math.sin(pitch) * distance, Math.cos(pitch) * distance]) };
}
const VIEW = createView(57);
/** PC。奥の牌が小さくなりすぎないよう、少し離れて寝かせて見る */
const WIDE_VIEW = createView(50, 40);
const COMPACT_VIEW = createView(50);
// 縦の画面は高さが余るので、真上に近い所から見て河の図柄を縦につぶさない
const PORTRAIT_VIEW = createView(74);

/** 画面の点(centerX, centerY)が視線の中心で、奥行きdにある長さ1がfocal/dピクセルに写る */
type Lens = { focal: number; centerX: number; centerY: number };

function createLensCamera(width: number, height: number, { focal, centerX, centerY }: Lens, { eye } = VIEW): Camera {
  const lens = perspective(height / 2 / focal, width / height, 10, 90);
  lens[8] = 1 - (2 * centerX) / width;
  lens[9] = (2 * centerY) / height - 1;
  return { viewProjection: multiply(lens, lookAt(eye, TARGET, [0, 1, 0])), eye, width, height };
}

type Sight = { depth: number; slope: number };

/** 視線から見た奥行きと、縦の傾き */
function sight([, y, z]: Vec3, { pitch, eye } = VIEW) {
  const [dy, dz] = [y - eye[1], z - eye[2]];
  const depth = -dy * Math.sin(pitch) - dz * Math.cos(pitch);
  return { depth, slope: (dy * Math.cos(pitch) - dz * Math.sin(pitch)) / depth };
}

export type Insets = { left: number; right: number; top: number; bottom: number };

/** 卓を写すカメラと、画面の下端に並べる自分の手牌を写すカメラ */
export type Stage = { table: Camera; hand: Camera; style: TableStyle; handTop: number; /** 手牌の上に置くボタンの行の上端 */ bandTop: number };

const HAND_MARGIN = 6;
const HAND_BOTTOM = 4;
/** これより大きくすると、卓が小さくなって河が読みにくい。study.cssの--stripと同じ */
const MAX_HAND_TILE = 46;
// 傾けた手牌の角。FOOTが画面で最も下、BACKが最も上に写り、HEADが最も手前で大きく写る
const HAND_FOOT = handPoint({ x: 0, up: 0, layer: 1, scale: 1 }, COMPACT_STYLE.myRow);
const HAND_HEAD = handPoint({ x: 0, up: TILE_HEIGHT, layer: 1, scale: 1 }, COMPACT_STYLE.myRow);
const HAND_BACK = handPoint({ x: 0, up: TILE_HEIGHT, layer: 0, scale: 1 }, COMPACT_STYLE.myRow);
// 卓は対面の副露から自分の河の3段目までを写す。自分の山は手牌の下に隠れてよい
const FAR_EDGE: Vec3 = [0, 0.65, -9.55];
const NEAR_EDGE: Vec3 = [0, 0, 7.6];
/** 左右の河の外側まで */
const RIVER_REACH = 8;
const TABLE_MARGIN = 4;

/** 横の画面で、右端の解説・ボタン・メニューに空けておく幅。study.cssと同じ */
export const COMPACT_SIDE_WIDTH = 336;

/** 卓は、手牌の上の高さいっぱいに写す。解説を開いても卓が動かず、下家の河も隠れないよう、右の列はいつも空けておく */
export function createCompactStage(width: number, height: number, insets: Insets): Stage {
  const usableWidth = width - insets.left - insets.right - HAND_MARGIN * 2;
  const { myRow } = COMPACT_STYLE;
  const tileWidth = Math.min(MAX_HAND_TILE, usableWidth / (-2 * myRow.handStart));
  const foot = sight(HAND_FOOT);
  const handFocal = tileWidth * sight(HAND_HEAD).depth;
  const handBottom = height - insets.bottom - HAND_BOTTOM;
  const handTop = handBottom - handFocal * (sight(HAND_BACK).slope - foot.slope);
  const hand = createLensCamera(width, height, {
    focal: handFocal,
    centerX: insets.left + HAND_MARGIN + usableWidth / 2,
    centerY: handBottom + handFocal * foot.slope,
  });

  const [far, near] = [sight(FAR_EDGE, COMPACT_VIEW), sight(NEAR_EDGE, COMPACT_VIEW)];
  const tableBottom = handTop - TABLE_MARGIN;
  const sideLeft = width - insets.right - COMPACT_SIDE_WIDTH;
  const focal = Math.min(
    (tableBottom - insets.top - TABLE_MARGIN) / (far.slope - near.slope),
    ((sideLeft - insets.left) / 2 / RIVER_REACH) * DISTANCE,
  );
  const reach = (focal * RIVER_REACH) / DISTANCE;
  return {
    table: createLensCamera(width, height, {
      focal,
      centerX: sideLeft - reach,
      centerY: tableBottom + focal * near.slope,
    }, COMPACT_VIEW),
    hand,
    style: { ...COMPACT_STYLE, myRow: { ...myRow, meldEnd: usableWidth / 2 / tileWidth } },
    handTop,
    bandTop: handTop,
  };
}

/** 対面の手牌の上と、自分の手牌の下に空ける高さ（--u単位） */
const WIDE_MARGIN = { top: 28, bottom: 14 };

/** PC。16:9の枠に写し、枠を画面の中央に置く。どの大きさの窓でも、枠の中の配置は変わらない。解説のカードは右に重ね、開いても卓は動かさない */
export function createWideStage(width: number, height: number): Stage {
  const unit = Math.min(width / 1280, height / 720);
  const { myRow, otherRow } = WIDE_STYLE;
  const frameTop = (height - 720 * unit) / 2;
  const [top, bottom] = [frameTop + WIDE_MARGIN.top * unit, frameTop + (720 - WIDE_MARGIN.bottom) * unit];
  const far = sight([0, TILE_HEIGHT, -otherRow.row - TILE_DEPTH / 2], WIDE_VIEW);
  const foot = sight(handPoint({ x: 0, up: 0, layer: 1, scale: myRow.scale }, myRow), WIDE_VIEW);
  const focal = (bottom - top) / (far.slope - foot.slope);
  const centerY = bottom + focal * foot.slope;
  const camera = createLensCamera(width, height, { focal, centerX: width / 2, centerY }, WIDE_VIEW);
  const handTop = centerY - focal * sight(handPoint({ x: 0, up: TILE_HEIGHT, layer: 1, scale: myRow.scale }, myRow), WIDE_VIEW).slope;
  return { table: camera, hand: camera, style: WIDE_STYLE, handTop, bandTop: handTop };
}

const PORTRAIT_MARGIN = 3;
const [PORTRAIT_FAR, PORTRAIT_NEAR]: [Vec3, Vec3] = [[0, 0.97, -8.95], [0, 0.83, 8.1]];
/** 左右の河の手前の端。ここから下は解説のカードに隠れてよい */
const PORTRAIT_SIDE_END: Vec3 = [0, 0, 4.15];
const CORNER_EDGE = 7.45;
/** 幅1に写る手牌の、画面での高さ */
const PORTRAIT_HAND_RATIO = 1.5;
/** 上の名札の行、解説のカード、手牌のすぐ上のボタンと、選んだ牌が持ち上がる場所。CSSの--bandと--cardHeightと対になる */
export const PORTRAIT_ROWS = { plates: 48, card: 216, band: 52, raised: 62 };

/** 縦の画面。一つのカメラで、河が幅に収まるまで卓を拡大し、いちばん手前に自分の手牌を幅いっぱいに並べる */
export function createPortraitStage(width: number, height: number, insets: Insets): Stage {
  const { myRow } = PORTRAIT_STYLE;
  const usableWidth = width - insets.left - insets.right - PORTRAIT_MARGIN * 2;
  const centerX = insets.left + PORTRAIT_MARGIN + usableWidth / 2;
  const top = insets.top + PORTRAIT_ROWS.plates;
  const tileWidth = usableWidth / (-2 * myRow.handStart);
  const handBottom = height - insets.bottom - HAND_BOTTOM;
  const bandTop = handBottom - tileWidth * PORTRAIT_HAND_RATIO - PORTRAIT_ROWS.raised - PORTRAIT_ROWS.band;
  const cardTop = bandTop - PORTRAIT_ROWS.card;

  const [far, near, sideEnd] = [PORTRAIT_FAR, PORTRAIT_NEAR, PORTRAIT_SIDE_END].map((edge) => sight(edge, PORTRAIT_VIEW)) as [Sight, Sight, Sight];
  const corner = sight([0, 0, CORNER_EDGE], PORTRAIT_VIEW);
  const focal = Math.min(
    ((usableWidth / 2) * corner.depth) / CORNER_EDGE,
    (cardTop - top) / (far.slope - sideEnd.slope),
    (bandTop - top) / (far.slope - near.slope),
  );
  const centerY = Math.min(cardTop + focal * sideEnd.slope, bandTop + focal * near.slope);
  const camera = createLensCamera(width, height, { focal, centerX, centerY }, PORTRAIT_VIEW);

  // 手牌の下の端が画面の下に来る所まで、手前へ寄せる
  const rowAt = (row: number) => {
    const point = (up: number, layer: number, scale: number) => sight(handPoint({ x: 0, up, layer, scale }, { ...myRow, row }), PORTRAIT_VIEW);
    const scale = (tileWidth * point(TILE_HEIGHT, 1, 1).depth) / focal;
    return { row, scale, bottom: centerY - focal * point(0, 1, scale).slope, top: centerY - focal * point(TILE_HEIGHT, 0, scale).slope };
  };
  let [nearer, farther] = [30, 0];
  for (let i = 0; i < 24; i++) {
    const middle = (nearer + farther) / 2;
    if (rowAt(middle).bottom > handBottom) nearer = middle;
    else farther = middle;
  }
  const { row, scale, top: handTop } = rowAt(farther);
  const style = {
    ...PORTRAIT_STYLE,
    myRow: { ...myRow, row, scale, step: myRow.step * scale, handStart: myRow.handStart * scale, meldEnd: -myRow.handStart * scale, meldScale: myRow.meldScale * scale },
  };
  return { table: camera, hand: camera, style, handTop, bandTop };
}

export function project({ viewProjection: m, width, height }: Camera, point: Vec3): { x: number; y: number } {
  const [x, y] = transform(m, point);
  const w = m[3]! * point[0] + m[7]! * point[1] + m[11]! * point[2] + m[15]!;
  return { x: ((x / w) * 0.5 + 0.5) * width, y: (0.5 - (y / w) * 0.5) * height };
}

export function projectTile(camera: Camera, pose: Pose): ScreenBox {
  const model = poseMatrix(pose);
  const points = [-1, 1].flatMap((x) =>
    [-1, 1].flatMap((y) =>
      [-1, 1].map((z) =>
        project(camera, transform(model, [(x * TILE_WIDTH) / 2, (y * TILE_DEPTH) / 2, (z * TILE_HEIGHT) / 2])),
      ),
    ),
  );
  const left = Math.min(...points.map((p) => p.x));
  const top = Math.min(...points.map((p) => p.y));
  return {
    left,
    top,
    width: Math.max(...points.map((p) => p.x)) - left,
    height: Math.max(...points.map((p) => p.y)) - top,
  };
}

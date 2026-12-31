import type { TileFace } from "@contract";
import type { MeldSceneTile, RiverSceneTile, SceneTile, SeatScene, Side, TableScene, WallSceneTile } from "../table/types.ts";
import { multiplyQuat, pitch, type Pose, type Quat, type Vec3, yaw } from "./math.ts";

// 長さの単位は牌の幅。xは右、yは上、zは自分の側。牌の局所座標は、図柄の面が+y、図柄の上辺が-z
export const TILE_WIDTH = 1;
export const TILE_HEIGHT = 1.35;
export const TILE_DEPTH = 0.74;

export type Placement = {
  key: string;
  face: TileFace | null;
  pose: Pose;
  zone: "hand" | "river" | "meld" | "wall";
  side: Side;
  isTsumogiri: boolean;
  isCalled: boolean;
  /** 卓に置かず、手前に浮かせて見せる牌 */
  isFloating: boolean;
};

export const SIDES: Side[] = ["me", "right", "across", "left"];
export const TURN: Record<Side, number> = { me: 0, right: Math.PI / 2, across: Math.PI, left: -Math.PI / 2 };

export const RIVER_COLUMN = 1.03;
const RIVER_ROW = 1.4;
const RIVER_MAX_ROWS = 3;
/** 3段に収まる捨て牌の数。これを超えると3段目が伸びる */
export const RIVER_TILES = 6 * RIVER_MAX_ROWS;
const SIDEWAYS_WIDTH = TILE_HEIGHT + 0.03;

// 山の内側は河の3段目より外、外側は手牌より内。右へずらすと四隅が風車のように噛み合う
const WALL_COLUMN = 1.012;
const DEAD_WALL_GAP = 0.2;

const HAND_GAP = 0.32;
const MELD_GAP = 0.22;
const HAND_LEAN = 0.9;

type RowStyle = { row: number; height: number; scale: number; step: number; handStart: number; meldEnd: number; meldScale: number; lean: number };
/** PCの自分の副露。伏せて置くので、立てた手牌より下に写る。少し奥へ寄せて下の端をそろえる */
const MY_MELD_ROW = 11.85;
/** PCの下家の副露は、下から解説のカードが重なる。2組からは縮め、3組からは外側にもう一列置く */
const RIGHT_MELD = { scale: 0.88, column: 1.3, perColumn: 2 };

export type TableStyle = {
  /** 河の1段目の内側の端 */
  riverStart: number;
  wall: { center: number; scale: number; shift: number };
  myRow: RowStyle;
  otherRow: RowStyle;
  /** 自分の手牌と副露を卓に置かず、画面の下端に並べる */
  isMeldInHand: boolean;
  areMeldsInCorner: boolean;
};
/** PC用。中央の盤、河、山、手牌の間隔を、広く使われている麻雀ゲームの比率に寄せる */
export const WIDE_STYLE: TableStyle = {
  riverStart: 3.35,
  wall: { center: 8.6, scale: 1, shift: 0.95 },
  myRow: { row: 12.15, height: 0, scale: 1.36, step: 1.38, handStart: -8.97, meldEnd: 14.2, meldScale: 1.12, lean: 0.7 },
  otherRow: { row: 12.1, height: 0, scale: 1, step: 1.015, handStart: -6.6, meldEnd: 12.6, meldScale: 1, lean: 0 },
  isMeldInHand: false,
  areMeldsInCorner: false,
};
const COMPACT_STEP = 1.02;
/** 横に持ったスマホ用。山と相手の手牌を小さくして内へ寄せ、そのぶん河を大きく写す */
export const COMPACT_STYLE: TableStyle = {
  riverStart: 3.35,
  wall: { center: 7.95, scale: 0.56, shift: 1.18 },
  // 14枚と、ツモ牌の前のすき間で画面の幅を使い切る
  myRow: { row: 10.35, height: 1.55, scale: 1, step: COMPACT_STEP, handStart: -(COMPACT_STEP * 14 + HAND_GAP) / 2, meldEnd: 7.3, meldScale: 0.86, lean: HAND_LEAN },
  otherRow: { row: 8.9, height: 0, scale: 0.72, step: 0.731, handStart: -4.75, meldEnd: 8.6, meldScale: 0.88, lean: 0 },
  isMeldInHand: true,
  areMeldsInCorner: false,
};
const PORTRAIT_STEP = 1.005;
/** 縦に持ったスマホ用。左右の家の手牌は画面の外に切れるので、3人の副露を河と河の間の角へ移す */
export const PORTRAIT_STYLE: TableStyle = {
  ...COMPACT_STYLE,
  riverStart: 3.12,
  wall: { ...COMPACT_STYLE.wall, center: 7.72 },
  otherRow: { ...COMPACT_STYLE.otherRow, row: 8.72 },
  myRow: { ...COMPACT_STYLE.myRow, step: PORTRAIT_STEP, handStart: -(PORTRAIT_STEP * 14 + HAND_GAP) / 2, lean: 1.16 },
  areMeldsInCorner: true,
};
// 角のうち、3段の河と山の間
const CORNER = { start: 3.25, end: 7.3, meldScale: 0.84 };

const UPRIGHT = pitch(Math.PI / 2);
const FACE_DOWN = pitch(Math.PI);

/** 同じ牌がいつも同じだけずれるよう、keyから-1..1を決める */
function jitter(key: string, salt: number): number {
  let hash = 2166136261 ^ salt;
  for (let i = 0; i < key.length; i++) hash = Math.imul(hash ^ key.charCodeAt(i), 16777619);
  return ((hash >>> 8) % 2001) / 1000 - 1;
}

/** その席から見た右・上・手前の座標を卓の座標に直す */
export function seatPoint(side: Side, x: number, y: number, z: number): Vec3 {
  const cos = Math.cos(TURN[side]);
  const sin = Math.sin(TURN[side]);
  return [x * cos + z * sin, y, -x * sin + z * cos];
}

function place(side: Side, zone: Placement["zone"], tile: SceneTile, at: Vec3, tilt: Quat | null, turn = 0, scale = 1): Placement {
  const facing = yaw(TURN[side] + turn);
  return {
    key: tile.key,
    face: tile.face,
    pose: { position: seatPoint(side, ...at), rotation: tilt ? multiplyQuat(facing, tilt) : facing, scale },
    zone,
    side,
    isTsumogiri: false,
    isCalled: false,
    isFloating: false,
  };
}

function layoutRiver(side: Side, river: RiverSceneTile[], start: number): Placement[] {
  let x = 0;
  return river.map((tile, index) => {
    // 4段目は山に当たるので作らず、3段目を右へ伸ばす
    if (index % 6 === 0 && index < RIVER_MAX_ROWS * 6) x = -3 * RIVER_COLUMN;
    const row = Math.min(Math.floor(index / 6), RIVER_MAX_ROWS - 1);
    const width = tile.sideways ? SIDEWAYS_WIDTH : RIVER_COLUMN;
    const depth = tile.sideways ? TILE_HEIGHT - TILE_WIDTH / 2 : TILE_HEIGHT / 2;
    const at: Vec3 = [
      x + width / 2 + jitter(tile.key, 1) * 0.008,
      TILE_DEPTH / 2,
      start + row * RIVER_ROW + depth + jitter(tile.key, 2) * 0.015,
    ];
    x += width;
    const turn = (tile.sideways ? Math.PI / 2 : 0) + jitter(tile.key, 3) * 0.012;
    return { ...place(side, "river", tile, at, null, turn), isTsumogiri: tile.isTsumogiri, isCalled: tile.isCalled };
  });
}

const meldTileWidth = (tile: MeldSceneTile) => (tile.isStacked ? 0 : tile.sideways ? SIDEWAYS_WIDTH : RIVER_COLUMN);

type HandPoint = { x: number; up: number; layer: number; scale: number };

/** 浮かせた手牌の傾いた面の上の点。upは面の下端からの長さ、layerは面からの厚み */
export function handPoint({ x, up, layer, scale }: HandPoint, { row, height, lean }: RowStyle): Vec3 {
  const [cos, sin] = [Math.cos(lean), Math.sin(lean)];
  const out = layer * TILE_DEPTH;
  return [x, height + scale * (up * cos + out * sin), row + scale * (out * cos - up * sin)];
}

/** 浮かせた手牌と同じ面に、図柄をこちらへ向けて置く */
function placeInHand(zone: "hand" | "meld", tile: SceneTile, style: RowStyle, turn: number, point: HandPoint): Placement {
  const facing = multiplyQuat(pitch(Math.PI / 2 - style.lean), yaw(turn));
  return {
    key: tile.key,
    face: tile.face,
    pose: {
      position: handPoint(point, style),
      // 副露の裏向きの牌は、暗槓の両端
      rotation: zone === "meld" && tile.face === null ? multiplyQuat(facing, FACE_DOWN) : facing,
      scale: point.scale,
    },
    zone,
    side: "me",
    isTsumogiri: false,
    isCalled: false,
    isFloating: true,
  };
}

function layoutMelds(side: Side, melds: SeatScene["melds"], style: RowStyle, handEnd: number, isInHand: boolean): Placement[] {
  const widths = melds.map((meld) => meld.tiles.reduce((sum, tile) => sum + meldTileWidth(tile), 0));
  const total = widths.reduce((sum, width) => sum + width, 0) + MELD_GAP * Math.max(0, melds.length - 1);
  // カンが重なって手牌に届くときだけ縮める
  const scale = Math.min(style.meldScale, (style.meldEnd - handEnd - HAND_GAP) / total);
  const outerEdge = (side === "me" ? MY_MELD_ROW : style.row) + (TILE_HEIGHT * style.meldScale) / 2;
  let end = style.meldEnd;
  return melds.flatMap((meld, index) => {
    let x = end - widths[index]! * scale;
    end = x - MELD_GAP * scale;
    let lastCenter = x;
    return meld.tiles.map((tile) => {
      const width = meldTileWidth(tile) * scale;
      const center = tile.isStacked ? lastCenter : x + width / 2;
      lastCenter = center;
      x += width;
      const depth = tile.sideways ? TILE_WIDTH / 2 : TILE_HEIGHT / 2;
      if (isInHand) {
        const [up, layer] = tile.isStacked ? [depth + 0.3, 1.5] : [depth, 0.5];
        return placeInHand("meld", tile, style, tile.sideways ? Math.PI / 2 : 0, { x: center, up, layer, scale });
      }
      // 上に重ねた加槓の牌は少し奥へずらし、下の牌が赤かどうかを隠さない
      const at: Vec3 = tile.isStacked
        ? [center, TILE_DEPTH * 1.5 * scale, outerEdge - (depth + 0.3) * scale]
        : [center, (TILE_DEPTH / 2) * scale, outerEdge - depth * scale];
      return place(side, "meld", tile, at, tile.face === null ? FACE_DOWN : null, tile.sideways ? Math.PI / 2 : 0, scale);
    });
  });
}

/** その席の右手前の角に、副露を1組ずつ段にして並べる */
function layoutCornerMelds(side: Side, melds: SeatScene["melds"], isRiverLong: boolean, riverStart: number): Placement[] {
  // 18枚を超えた河は、3段目が角まで伸びる
  const end = isRiverLong ? riverStart + (RIVER_MAX_ROWS - 1) * RIVER_ROW : CORNER.end;
  const widths = melds.map((meld) => meld.tiles.reduce((sum, tile) => sum + meldTileWidth(tile), 0));
  const scale = Math.min(CORNER.meldScale, (end - CORNER.start) / (melds.length * RIVER_ROW), (CORNER.end - CORNER.start) / Math.max(...widths));
  return melds.flatMap((meld, index) => {
    const bottom = end - index * RIVER_ROW * scale;
    let x = CORNER.end - widths[index]! * scale;
    let lastCenter = x;
    return meld.tiles.map((tile) => {
      const width = meldTileWidth(tile) * scale;
      const center = tile.isStacked ? lastCenter : x + width / 2;
      lastCenter = center;
      x += width;
      const depth = (tile.sideways ? TILE_WIDTH / 2 : TILE_HEIGHT / 2) + (tile.isStacked ? 0.3 : 0);
      const at: Vec3 = [center, TILE_DEPTH * (tile.isStacked ? 1.5 : 0.5) * scale, bottom - depth * scale];
      return place(side, "meld", tile, at, tile.face === null ? FACE_DOWN : null, tile.sideways ? Math.PI / 2 : 0, scale);
    });
  });
}

function layoutSeat(side: Side, seat: SeatScene, { riverStart, myRow, otherRow, isMeldInHand, areMeldsInCorner }: TableStyle): Placement[] {
  const style = side === "me" ? myRow : otherRow;
  const isInHand = side === "me" && isMeldInHand;
  const { row, scale, step } = style;
  const tileAt = (tile: SceneTile, x: number): Placement => {
    if (isInHand) return placeInHand("hand", tile, style, 0, { x, up: TILE_HEIGHT / 2, layer: 0.5, scale });
    if (side === "me") {
      const [, y, z] = handPoint({ x, up: TILE_HEIGHT / 2, layer: 0.5, scale }, style);
      return place(side, "hand", tile, [x, y, z], pitch(Math.PI / 2 - style.lean), 0, scale);
    }
    if (tile.face !== null) return place(side, "hand", tile, [x, (TILE_DEPTH / 2) * scale, row], null, 0, scale);
    return place(side, "hand", tile, [x, (TILE_HEIGHT / 2) * scale, row], UPRIGHT, 0, scale);
  };
  const hand = seat.hand.map((tile, index) => tileAt(tile, style.handStart + (index + 0.5) * step));
  const drawnAt = style.handStart + seat.hand.length * step + HAND_GAP * scale + step / 2;
  if (seat.drawn) hand.push(tileAt(seat.drawn, drawnAt));
  // ツモのたびに副露の大きさが変わらないよう、引いていないときもツモ牌の場所を空けておく
  const handEnd = drawnAt + step / 2;
  return [...hand, ...meldsOf(), ...layoutRiver(side, seat.river, riverStart)];

  function meldsOf(): Placement[] {
    if (side !== "me" && areMeldsInCorner) return layoutCornerMelds(side, seat.melds, seat.river.length > RIVER_TILES, riverStart);
    if (side !== "right" || isMeldInHand || seat.melds.length < RIGHT_MELD.perColumn) return layoutMelds(side, seat.melds, style, handEnd, isInHand);
    const columns = [seat.melds.slice(0, RIGHT_MELD.perColumn), seat.melds.slice(RIGHT_MELD.perColumn)];
    return columns.flatMap((melds, i) => layoutMelds(side, melds, { ...style, meldScale: RIGHT_MELD.scale, row: row + i * RIGHT_MELD.column }, handEnd, false));
  }
}

function layoutWall(wall: WallSceneTile[], { center, scale, shift }: TableStyle["wall"]): Placement[] {
  // カンで王牌に入った1枚だけがずれないよう、列の全部が王牌のときだけ離す
  const liveColumns = new Set(wall.filter((tile) => !tile.isDeadWall).map((tile) => `${tile.side}${tile.column}`));
  return wall.map((tile) => {
    const gap = liveColumns.has(`${tile.side}${tile.column}`) ? 0 : DEAD_WALL_GAP;
    const at: Vec3 = [
      ((8 - tile.column) * WALL_COLUMN + shift - gap) * scale,
      TILE_DEPTH * (tile.layer === "upper" ? 1.5 : 0.5) * scale,
      center,
    ];
    if (tile.face === null) return place(tile.side, "wall", tile, at, FACE_DOWN, 0, scale);
    return place(tile.side, "wall", tile, at, null, 0, scale);
  });
}

export function layoutTable(scene: TableScene, style = WIDE_STYLE): Placement[] {
  return [...layoutWall(scene.wall, style.wall), ...SIDES.flatMap((side) => layoutSeat(side, scene.seats[side], style))];
}

/** 表示牌は嶺上牌の側から、山の終わりの側へ増えていく */
export function doraIndicators(wall: WallSceneTile[]): TileFace[] {
  const order: Side[] = ["me", "left", "across", "right"];
  const open = wall.flatMap((tile) =>
    tile.isDeadWall && tile.layer === "upper" && tile.face !== null
      ? [{ face: tile.face, position: order.indexOf(tile.side) * 17 + tile.column }]
      : [],
  );
  const last = Math.max(...open.map((tile) => tile.position));
  const isWrapped = open.some((tile) => last - tile.position > 34);
  const unwrapped = (position: number) => (isWrapped && position < 34 ? position + 68 : position);
  return open.sort((a, b) => unwrapped(b.position) - unwrapped(a.position)).map((tile) => tile.face);
}

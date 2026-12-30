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
};

export const SIDES: Side[] = ["me", "right", "across", "left"];
export const TURN: Record<Side, number> = { me: 0, right: Math.PI / 2, across: Math.PI, left: -Math.PI / 2 };

const RIVER_START = 3.12;
const RIVER_COLUMN = 1.03;
const RIVER_ROW = 1.4;
const RIVER_MAX_ROWS = 3;
const SIDEWAYS_WIDTH = TILE_HEIGHT + 0.03;

// 山の内側は河の3段目より外、外側は手牌より内。右へずらすと四隅が風車のように噛み合う
const WALL_CENTER = 8.33;
const WALL_COLUMN = 1.012;
const WALL_SHIFT = 1.18;
const DEAD_WALL_GAP = 0.2;

const HAND_GAP = 0.32;
const MELD_GAP = 0.22;
const HAND_LEAN = 0.72;

type RowStyle = { row: number; height: number; scale: number; step: number; handStart: number; meldEnd: number; meldScale: number };
// 自分の手牌だけは卓から浮かせて手前に置く。大きく見せても上家の山や副露に当たらず、画面の下端にも収まる
const MY_ROW: RowStyle = { row: 10.35, height: 1.55, scale: 1.25, step: 1.274, handStart: -7.65, meldEnd: 10.85, meldScale: 1.1 };
const MY_MELD_ROW = 9.95;
// 浮かせた手牌は、卓に置いた副露より中心から遠くまで広がって見える
const MY_HAND_SPREAD = 1.05;
// 副露の面が手前の山に隠れないよう、卓の縁いっぱいまで外へ寄せる
const OTHER_ROW: RowStyle = { row: 10.32, height: 0, scale: 1, step: 1.015, handStart: -6.6, meldEnd: 9.5, meldScale: 1 };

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
  };
}

function layoutRiver(side: Side, river: RiverSceneTile[]): Placement[] {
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
      RIVER_START + row * RIVER_ROW + depth + jitter(tile.key, 2) * 0.015,
    ];
    x += width;
    const turn = (tile.sideways ? Math.PI / 2 : 0) + jitter(tile.key, 3) * 0.012;
    return { ...place(side, "river", tile, at, null, turn), isTsumogiri: tile.isTsumogiri, isCalled: tile.isCalled };
  });
}

const meldTileWidth = (tile: MeldSceneTile) => (tile.isStacked ? 0 : tile.sideways ? SIDEWAYS_WIDTH : RIVER_COLUMN);

function layoutMelds(side: Side, melds: SeatScene["melds"], style: RowStyle, handEnd: number): Placement[] {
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
      // 上に重ねた加槓の牌は少し奥へずらし、下の牌が赤かどうかを隠さない
      const at: Vec3 = tile.isStacked
        ? [center, TILE_DEPTH * 1.5 * scale, outerEdge - (depth + 0.3) * scale]
        : [center, (TILE_DEPTH / 2) * scale, outerEdge - depth * scale];
      return place(side, "meld", tile, at, tile.face === null ? FACE_DOWN : null, tile.sideways ? Math.PI / 2 : 0, scale);
    });
  });
}

function layoutSeat(side: Side, seat: SeatScene): Placement[] {
  const style = side === "me" ? MY_ROW : OTHER_ROW;
  const { row, scale, step } = style;
  const tileAt = (tile: SceneTile, x: number): Placement => {
    if (side === "me") {
      const y = style.height + scale * ((TILE_HEIGHT / 2) * Math.cos(HAND_LEAN) + (TILE_DEPTH / 2) * Math.sin(HAND_LEAN));
      return place(side, "hand", tile, [x, y, row], pitch(Math.PI / 2 - HAND_LEAN), 0, scale);
    }
    if (tile.face !== null) return place(side, "hand", tile, [x, TILE_DEPTH / 2, row], null);
    return place(side, "hand", tile, [x, TILE_HEIGHT / 2, row], UPRIGHT);
  };
  const hand = seat.hand.map((tile, index) => tileAt(tile, style.handStart + (index + 0.5) * step));
  const drawnAt = style.handStart + seat.hand.length * step + HAND_GAP * scale + step / 2;
  if (seat.drawn) hand.push(tileAt(seat.drawn, drawnAt));
  // ツモのたびに副露の大きさが変わらないよう、引いていないときもツモ牌の場所を空けておく
  const handEnd = drawnAt + step / 2;
  return [...hand, ...layoutMelds(side, seat.melds, style, side === "me" ? handEnd * MY_HAND_SPREAD : handEnd), ...layoutRiver(side, seat.river)];
}

function layoutWall(wall: WallSceneTile[]): Placement[] {
  // カンで王牌に入った1枚だけがずれないよう、列の全部が王牌のときだけ離す
  const liveColumns = new Set(wall.filter((tile) => !tile.isDeadWall).map((tile) => `${tile.side}${tile.column}`));
  return wall.map((tile) => {
    const gap = liveColumns.has(`${tile.side}${tile.column}`) ? 0 : DEAD_WALL_GAP;
    const at: Vec3 = [
      (8 - tile.column) * WALL_COLUMN + WALL_SHIFT - gap,
      TILE_DEPTH * (tile.layer === "upper" ? 1.5 : 0.5),
      WALL_CENTER,
    ];
    if (tile.face === null) return place(tile.side, "wall", tile, at, FACE_DOWN);
    return place(tile.side, "wall", tile, at, null);
  });
}

export function layoutTable(scene: TableScene): Placement[] {
  return [...layoutWall(scene.wall), ...SIDES.flatMap((side) => layoutSeat(side, scene.seats[side]))];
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

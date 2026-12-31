import type { TileFace } from "@contract";

export type Side = "me" | "right" | "across" | "left";

/** faceがnullなら裏向き。keyは画面専用で、牌の種類を推測できる値を入れない */
export type SceneTile = { key: string; face: TileFace | null };

export type RiverSceneTile = SceneTile & {
  sideways: boolean;
  isTsumogiri: boolean;
  isCalled: boolean;
};

export type MeldSceneTile = SceneTile & {
  sideways: boolean;
  /** 加槓で、横向きの牌の上に重ねた牌 */
  isStacked: boolean;
};

export type SeatScene = {
  /** 自風。0から東南西北 */
  wind: 0 | 1 | 2 | 3;
  score: number;
  isDealer: boolean;
  isTurn: boolean;
  riichi: "none" | "declared" | "accepted";
  hand: SceneTile[];
  drawn: SceneTile | null;
  river: RiverSceneTile[];
  /** 鳴いた順。それぞれの組の中は、本人から見て左から */
  melds: { key: string; tiles: MeldSceneTile[] }[];
};

/** columnは、sideに座る人から見て右から0..16。残っている牌だけを入れる */
export type WallSceneTile = SceneTile & {
  side: Side;
  column: number;
  layer: "upper" | "lower";
  isDeadWall: boolean;
};

export type TableScene = {
  seats: Record<Side, SeatScene>;
  wall: WallSceneTile[];
  roundWind: 0 | 1 | 2 | 3;
  roundNumber: number;
  wallCount: number;
  honba: number;
  deposits: number;
};

/** ボタンと宣言の種類。画面に出す言葉は言語ごとに決める */
export type ActionKind = "riichi" | "ron" | "tsumo" | "pon" | "chi" | "kan" | "kyuushu" | "pass";

export type TableMark = {
  key: string;
  kind: "selected" | "evidence" | "use" | "discard" | "target";
  label?: string;
  /** labelのふりがな */
  reading?: string | null;
};

/** アガリはsceneだけでは分からないので別に受け取る。リーチ、チー、ポン、カンはsceneの変化から読み取る */
export type TableWin = { side: Side; kind: "ron" | "tsumo" };

export type TableIntent =
  | { kind: "hover"; key: string | null }
  /** マウスで押した */
  | { kind: "click"; key: string }
  /** 指で押した */
  | { kind: "select"; key: string }
  /** 指を当てたまま横へ滑らせたか、長く押してから離した。選ぶだけで、切らない */
  | { kind: "pick"; key: string }
  /** 牌を上へ払った */
  | { kind: "flick"; key: string }
  /** 卓の空いた所を指で押した */
  | { kind: "clear" };

export type ScreenBox = { left: number; top: number; width: number; height: number };

/** 順位を牌の上に付けるときに使う */
export type TableHandle = { boxOf: (key: string) => ScreenBox | null };

export type TableProps = {
  scene: TableScene;
  /** 自分、下家、対面、上家の順 */
  names: string[];
  marks: TableMark[];
  /** 選べる自分の牌のkey */
  selectableKeys: string[];
  onIntent: (intent: TableIntent) => void;
  /** 局がアガリで終わったときだけ。ダブロンなら複数になる */
  wins?: TableWin[];
};

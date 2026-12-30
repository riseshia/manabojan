import type { TileFace } from "@contract";

export type Side = "me" | "right" | "across" | "left";

/** face가 null이면 뒷면. key는 화면 전용이며 패의 종류를 유추할 수 있는 값을 넣지 않는다 */
export type SceneTile = { key: string; face: TileFace | null };

export type RiverSceneTile = SceneTile & {
  sideways: boolean;
  isTsumogiri: boolean;
  isCalled: boolean;
};

export type MeldSceneTile = SceneTile & {
  sideways: boolean;
  /** 가깡으로 누운 패 위에 겹쳐 놓은 패 */
  isStacked: boolean;
};

export type SeatScene = {
  /** 자풍. 0부터 동남서북 */
  wind: 0 | 1 | 2 | 3;
  score: number;
  isDealer: boolean;
  isTurn: boolean;
  riichi: "none" | "declared" | "accepted";
  hand: SceneTile[];
  drawn: SceneTile | null;
  river: RiverSceneTile[];
  /** 먼저 운 순서. 각 묶음 안은 그 사람이 볼 때 왼쪽부터 */
  melds: { key: string; tiles: MeldSceneTile[] }[];
};

/** column은 side에 앉은 사람이 볼 때 오른쪽부터 0..16. 남아 있는 패만 넣는다 */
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

/** 버튼과 선언의 종류. 화면에 낼 말은 언어마다 따로 정한다 */
export type ActionKind = "riichi" | "ron" | "tsumo" | "pon" | "chi" | "kan" | "kyuushu" | "pass";

export type TableMark = {
  key: string;
  kind: "selected" | "evidence" | "use" | "discard" | "target";
  label?: string;
  /** label의 후리가나 */
  reading?: string | null;
};

/** 화료는 scene만 보고 알 수 없어 따로 받는다. 리치, 치, 퐁, 깡은 scene의 변화에서 알아낸다 */
export type TableWin = { side: Side; kind: "ron" | "tsumo" };

export type TableIntent =
  | { kind: "hover"; key: string | null }
  | { kind: "select"; key: string }
  /** 패를 길게 눌렀다. 누른 채 옆으로 밀면 옆 패의 key, 손을 떼면 null */
  | { kind: "hold"; key: string | null }
  /** 손가락을 댄 채 옆으로 밀어 다른 패 위로 옮겼다. 고르기만 하고 버리지 않는다 */
  | { kind: "slide"; key: string }
  /** 탁자의 빈 곳을 손가락으로 눌렀다 */
  | { kind: "clear" };

export type ScreenBox = { left: number; top: number; width: number; height: number };

/** 해설 창을 패 근처에 놓거나 근거 패와 선으로 이을 때 쓴다 */
export type TableHandle = { boxOf: (key: string) => ScreenBox | null };

export type TableProps = {
  scene: TableScene;
  marks: TableMark[];
  /** 고를 수 있는 내 패의 key */
  selectableKeys: string[];
  onIntent: (intent: TableIntent) => void;
  /** 국이 화료로 끝났을 때만. 더블론이면 여러 명이다 */
  wins?: TableWin[];
  /** 해설 창이 오른쪽에서 가리는 폭(px). 스마트폰에서는 탁자를 그만큼 왼쪽으로 옮긴다 */
  coveredRight?: number;
  /** 세로로 든 스마트폰에서 해설 창이 아래쪽에서 가리는 높이. 화면 높이에 대한 비율 */
  coveredBottom?: number;
};

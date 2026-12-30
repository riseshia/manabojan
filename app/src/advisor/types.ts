import type {
  Action, Level, PlayerIndex, TileFace, TileKind, UkeireResult, WaitValue, YakuId,
} from "@contract";

/** 플레이어 성향. 사실은 바꾸지 않고 평가 가중치만 바꾼다 */
export type Style = { firstPlaceDrive: Level; bigLossAversion: Level };
export const NORMAL_STYLE: Style = { firstPlaceDrive: "mid", bigLossAversion: "mid" };

export type DiscardAction = Extract<Action, { type: "discard" }>;
export type Place = 1 | 2 | 3 | 4;

/** 문장의 근거가 된 패. 화면이 강조한다. absent는 "없다"는 것이 근거인 경우다 */
export type TileRef =
  | { at: "river"; player: PlayerIndex; seq: number }
  | { at: "meld"; player: PlayerIndex; meldIndex: number }
  | { at: "hand"; tile: TileFace }
  | { at: "indicator"; index: number }
  | { at: "absent"; player: PlayerIndex; kind: TileKind };

export type WaitShape = "ryanmen" | "kanchan" | "penchan" | "shanpon" | "tanki";

/** 상대가 이 모양으로 기다리면 이 패가 당첨패다 */
export type DangerShape = {
  shape: WaitShape;
  /** 상대 손에 있어야 하는 패. 샨퐁은 2장, 단기는 1장 */
  holds: TileKind[];
  /** 그 모양의 대기 전부 */
  waits: TileKind[];
  /** 안 보이는 패로 만들 수 있는 가짓수. 확률이 아니다. blockedBy가 있으면 0 */
  combinations: number;
  /** genbutsu = 대기 중 하나가 현물이라 후리텐, exhausted = 필요한 패가 다 보임 */
  blockedBy: "genbutsu" | "exhausted" | null;
};

/** honor = 현물이 아닌 자패. 자패에는 스지·벽·무스지를 쓰지 않는다 */
export type SafetyLabel = "genbutsu" | "suji" | "kabe" | "katasuji" | "musuji" | "honor";

export type DangerByOpponent = {
  player: PlayerIndex;
  label: SafetyLabel;
  combinations: number;
  shapes: DangerShape[];
  /** 라벨의 근거: 현물, 스지를 만든 패, 벽을 만든 패, 또는 통과하지 않은 반대쪽 패 */
  evidence: TileRef[];
};

/** 이 타패부터 세어 버틸 수 있는 턴 수. 리치자가 없으면 null */
export type SafeTurns = {
  /** 모든 리치자의 현물만으로 버티는 턴 */
  genbutsu: number;
  /** 현물에, 샨퐁·단기에만 당첨되는 패를 더해 버티는 턴 */
  lowRisk: number;
};

export type ValueRange = {
  /** 론 타점. noYaku가 all이면 둘 다 0 */
  min: number;
  max: number;
  /** 모든 최단 화료에 공통으로 붙는 역 */
  yaku: YakuId[];
  /** 리치를 전제로 한 값인가 */
  riichi: boolean;
  noYaku: "none" | "some" | "all";
  /** completions = 최단 화료형을 실제로 평가, outline = 손의 역·도라로 어림(推定) */
  basis: "completions" | "outline";
};

/** 울어서도 받을 수 있는 유효패 */
export type Callable = { kind: TileKind; by: ("pon" | "chi")[]; keepsYaku: boolean };

export type ScoreOutcome = {
  /** dealIn의 points는 상대의 만관을 가정한다 */
  event: "ron" | "tsumo" | "dealIn";
  /** ron은 쏘인 사람, dealIn은 상대, tsumo는 null */
  player: PlayerIndex | null;
  /** 본장과 공탁을 뺀 화료 점수. 쯔모는 합계 */
  points: number;
  score: number;
  place: Place;
  /** 이 결과로 대국이 끝나는가 */
  endsGame: boolean;
};

export type CandidateSteps =
  | [Action] // 타패, 리치, 스루, 화료
  | [Action, DiscardAction]; // 울기 + 그 뒤의 타패

/** build = 리치가 없어 손만 만드는 국면. 나머지는 밀기 / 돌아가기 / 접기 */
export type Plan = "win" | "build" | "push" | "detour" | "fold";

/**
 * 이 행동을 한 뒤 추천대로 두었을 때의 예측. 순위를 매긴 계산에서 그대로 나온다.
 * 상대가 CPU 셋일 때에 맞춘 값이라 사람을 상대로 한 확률이 아니다. 모두 推定이다.
 */
export type Forecast = {
  /** 이 국에서 내가 화료할 확률 0~1 */
  win: number;
  /** 이 국에서 내가 방총할 확률 0~1. 이번에 버리는 한 장도 들어 있다 */
  dealIn: number;
  /** 이번에 버리는 한 장으로 방총할 확률 0~1 */
  dealInNow: number;
  /** 화료했을 때의 평균 점수(본장과 공탁 제외). 화료할 길이 없으면 null */
  points: number | null;
  /** 역만을 뺀 화료의 평균. 역만이 절반을 넘으면 판으로 셀 수 없으므로 null */
  han: number | null;
  /** 화료했을 때 그 역이 붙을 확률. 높은 순. 손이 멀어 역을 따지지 못했으면 빈 배열 */
  yaku: { id: YakuId; chance: number }[];
  /** 이 대국을 1등으로 끝낼 확률 0~1 */
  top: number;
};

export type Candidate = {
  id: string;
  steps: CandidateSteps;
  /** 모든 단계를 마친 손의 샹텐. 화료는 -1 */
  shanten: number;
  /** 내가 쯔모해서 샹텐이 줄어드는 패. 텐파이면 대기 */
  ukeire: UkeireResult;
  /** 울기 결정에서만 채운다 */
  callable: Callable[];
  value: ValueRange;
  /** 텐파이일 때만. 리치와 다마를 구별해 계산한다 */
  waits: WaitValue[];
  isFuriten: boolean;
  /** 리치자마다 하나. 스루와 화료는 빈 배열 */
  danger: DangerByOpponent[];
  safeTurns: SafeTurns | null;
  outcomes: ScoreOutcome[];
  plan: Plan;
  forecast: Forecast;
  reasons: Reason[];
  /** 힌트용. 이 패만 보고 말할 수 있는 사실이다. 순위, 방침, 다른 후보와의 비교가 들어가지 않는다 */
  hintReasons: Reason[];
};

/** 문장으로 바꿀 이유. side는 이 후보에게 유리한지 불리한지 */
export type Reason = ReasonBody & {
  side: "pro" | "con";
  level: "summary" | "detail";
  /** 큰 것부터 보인다 */
  weight: number;
  basis: "calculated" | "estimated";
  evidence: TileRef[];
};

export type ReasonBody =
  // 속도
  | { code: "UKEIRE"; shanten: number; kinds: TileKind[]; count: number }
  | { code: "UKEIRE_LESS"; count: number; kinds: number; bestCount: number; bestTile: TileFace }
  | { code: "UKEIRE_MORE"; count: number; kinds: number; bestCount: number; bestTile: TileFace }
  | { code: "SHANTEN_KEPT"; shanten: number }
  | { code: "SHANTEN_BACK"; from: number; to: number }
  | { code: "SHANTEN_ADVANCED"; from: number; to: number }
  | { code: "FAR_FROM_WIN"; shanten: number }
  // 대기와 타점
  | { code: "WAIT"; kinds: TileKind[]; count: number; shape: WaitShape | "multi" }
  | { code: "WAIT_LESS"; kinds: TileKind[]; count: number; bestCount: number }
  | { code: "WAIT_VALUES"; riichi: boolean; values: { tile: TileFace; ron: number | null; han: number; fu: number }[] }
  | { code: "VALUE_RANGE"; min: number; max: number; riichi: boolean; isOutline: boolean }
  | { code: "VALUE_LESS"; max: number; bestMax: number }
  | { code: "VALUE_MORE"; max: number; otherMax: number }
  | { code: "RIICHI_RAISES_VALUE"; from: number; to: number }
  | { code: "DAMA_RON"; yaku: YakuId[] }
  | { code: "DAMA_NO_YAKU"; kinds: TileKind[]; isAll: boolean }
  | { code: "DAMA_CAN_FOLD" }
  | { code: "RIICHI_LOCKS" }
  | { code: "FURITEN"; kinds: TileKind[]; /** missed = 리치 중 론을 넘김, untilDraw = 넘긴 뒤 다음 쯔모까지 */ by: "river" | "missed" | "untilDraw" }
  // 버리는 패가 손에 하는 일
  | { code: "DORA_LOST"; tile: TileFace; han: number }
  | { code: "SHAPE_BROKEN"; shape: "pair" | "triplet" | "run" | "ryanmen" | "kanchan" | "penchan"; tiles: TileFace[] }
  | { code: "ISOLATED"; tile: TileFace }
  | { code: "TILE_USEFUL"; tile: TileFace; use: "connect" | "yakuhai" | "dora" }
  | { code: "SAFE_TILE_LATER"; tile: TileFace; discarded: number }
  /** 이 패가 있어야 받을 수 있던 유효패(텐파이면 대기) */
  | { code: "UKEIRE_LOST"; kinds: TileKind[]; count: number; isWait: boolean }
  /** 1위가 샹텐을 되돌리거나 모양을 깨는데도 나은 까닭. against는 그러지 않는 후보 중 가장 좋은 것 */
  | { code: "WORTH_COST"; by: "width"; count: number; against: string; otherCount: number }
  | { code: "WORTH_COST"; by: "value"; max: number; against: string; otherMax: number }
  /** 더 넓어지는 쯔모가 많다 */
  | { code: "WORTH_COST"; by: "growth"; count: number; against: string; otherCount: number }
  /** 샹텐을 지키려면 어느 모양이든 깨야 한다 */
  | { code: "WORTH_COST"; by: "unavoidable" }
  | { code: "ALMOST_EQUAL"; bestTile: TileFace }
  // 안전
  | { code: "GENBUTSU"; tile: TileFace; player: PlayerIndex }
  | { code: "SUJI"; tile: TileFace; player: PlayerIndex; by: TileKind[]; blocked: TileKind[][]; remaining: DangerShape[]; combinations: number }
  | { code: "KABE"; tile: TileFace; player: PlayerIndex; wall: TileKind[]; blocked: TileKind[][]; remaining: DangerShape[]; combinations: number }
  | { code: "KATASUJI"; tile: TileFace; player: PlayerIndex; by: TileKind; blocked: TileKind[][]; remaining: DangerShape[]; combinations: number }
  | { code: "MUSUJI"; tile: TileFace; player: PlayerIndex; missing: TileKind[]; remaining: DangerShape[]; combinations: number }
  | { code: "HONOR_DANGER"; tile: TileFace; player: PlayerIndex; remaining: DangerShape[]; combinations: number }
  | { code: "SAFE_TURNS"; tile: TileFace; copies: number; turns: number }
  // 점수 상황
  | { code: "WIN_ENDS_FIRST"; points: number }
  | { code: "WIN_PLACE"; method: "ron" | "tsumo"; from: PlayerIndex[]; points: number; score: number; place: Place; gapToFirst: number }
  | { code: "DEAL_IN_PLACE"; player: PlayerIndex; points: number; score: number; place: Place }
  | { code: "REVERSAL_EASIER"; rival: PlayerIndex; ron: [from: number, to: number]; direct: [from: number, to: number] }
  // 울기
  | { code: "YAKU_CONFIRMED"; yaku: YakuId[] }
  /** 울기 전부터 있던 역이 그대로 남는다 */
  | { code: "YAKU_KEPT"; yaku: YakuId[]; type: "pon" | "chi"; tile: TileFace }
  | { code: "CALL_NO_YAKU" }
  | { code: "DRAW_TENPAI" }
  | { code: "CALL_YAKU_UNSURE"; /** 산안커처럼 쯔모일 때만 역이 붙는다 */ isTsumoOnly: boolean }
  | { code: "MENZEN_LOST" }
  | { code: "MENZEN_KEPT"; canRiichi: boolean }
  | { code: "CALLED_TILE_LEFT"; kind: TileKind; count: number }
  // 화료
  | { code: "WIN_NOW"; points: number };

export type ReasonCode = ReasonBody["code"];

export type Rank = {
  /** 1부터. 같은 수는 동순위이고 다음 묶음은 바로 다음 번호다 */
  rank: number;
  candidateId: string;
  headline: Reason;
};

/** 그 등수 이상으로 대국을 끝내는 데 필요한 최소 화료. 닿을 수 없으면 points는 null */
export type PlaceRoute = {
  method: "ron" | "tsumo";
  from: PlayerIndex | null;
  /** 론은 화료 점수, 쯔모는 합계 */
  points: number | null;
  /** 쯔모의 지불. 론이면 null */
  payment: { fromDealer: number | null; fromNonDealer: number } | null;
};
export type PlaceRequirement = { place: Place; routes: PlaceRoute[]; isRealistic: boolean };

export type Goal =
  | {
      kind: "final";
      currentPlace: Place;
      target: Place;
      /** any = 어떤 화료든 됨, realistic = 내 손으로 닿음, far = 지금 손의 타점으로는 닿기 어려움 */
      reach: "any" | "realistic" | "far";
      /** 가장 싼 화료로는 어떻게 되는가. stays = 지금 순위로 끝남, continues = 대국이 이어짐, null = 상대나 방법에 따라 다름 */
      cheapWin: "stays" | "continues" | null;
      /** 1위부터 지금보다 한 등수 위까지(1위면 1위만). 그 화료로 대국이 끝나는 것만 센다 */
      requirements: PlaceRequirement[];
    }
  | { kind: "early"; currentPlace: Place; toFirst: number; toFourth: number };

/** 하나만 바꿔 다시 평가했을 때 1위가 실제로 달라진 조건 */
export type FlipCondition = {
  condition:
    | { code: "STYLE"; axis: keyof Style; level: Level }
    | { code: "MORE_WAITS"; count: number }
    | { code: "FEWER_WAITS"; count: number }
    | { code: "RIICHI_BY_DEALER"; player: PlayerIndex }
    | { code: "RIICHI_BY_NON_DEALER"; player: PlayerIndex }
    | { code: "EVEN_SCORES_EAST_1" };
  /** 그때의 1위 */
  candidateId: string;
};

/** clear = この一手, close = 微差, split = 意見が分かれる, outOfScope = 推奨なし */
export type Confidence = "clear" | "close" | "split" | "outOfScope";

export type Limit =
  | { code: "MULTIPLE_RIICHI"; players: PlayerIndex[] }
  | { code: "OPEN_HAND_THREAT"; player: PlayerIndex }
  | { code: "OUTLINE_VALUE" } // 샹텐이 멀어 타점을 어림했다
  | { code: "CALL_RANKING_PROVISIONAL" };

export type Advice = {
  decisionId: number;
  /** turn = 내 타패 차례, call = 남의 패에 대한 응답 */
  kind: "turn" | "call";
  me: PlayerIndex;
  dealer: PlayerIndex;
  /** 0 = 동, 1 = 남. 자풍과 장풍의 이름에 쓴다 */
  roundWind: 0 | 1;
  goal: Goal;
  candidates: Candidate[];
  /** 순위 순. 모든 후보가 들어 있다 */
  ranking: Rank[];
  flips: FlipCondition[];
  /** 지금 국면의 예측: 1위 행동을 했을 때의 값 */
  forecast: Forecast;
  /** 성향이 보통/보통일 때의 1위. 지금 1위와 같으면 null */
  standardTop: string | null;
  discardConfidence: Confidence;
  planConfidence: Confidence;
  limits: Limit[];
  /** 순위의 상수가 사람이 정한 잠정값인가. 화면에 推定을 붙인다 */
  isProvisional: boolean;
  /** 아직 평가하지 않는 합법 행동(깡, 구종구패) */
  unrated: Action[];
};

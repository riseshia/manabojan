import type { Level } from "@contract";
import type { WaitShape } from "./types";

/**
 * 이 파일의 값은 모두 provisional이다. 통계나 대국 결과가 아니라 사람이 정한 값이며,
 * CPU끼리의 대국으로 보정하면 selfplay로 바꾼다. 예문 하나에 맞춰 고치지 않는다.
 */
export const SOURCE: "provisional" | "selfplay" = "provisional";

/** 1등부터 4등까지의 가치. 천봉 동풍전의 가점과 감점에서 가져왔다 */
export const PLACE_VALUES = [50, 20, 0, -60] as const;
export const FIRST_PLACE_DRIVE: Record<Level, number> = { low: 0.5, mid: 1, high: 1.5 };
export const BIG_LOSS_AVERSION: Record<Level, number> = { low: 0.7, mid: 1, high: 1.5 };
export const BIG_LOSS_POINTS = 8000;

/**
 * 점수가 남은 국 동안 흔들리는 폭. 남은 국 수의 제곱근에 비례한다.
 * CPU 넷의 대국 3000번에서 국마다의 점수와 최종 순위로 맞췄다(validation의 place).
 */
export const SCORE_SPREAD = 4800;
/** 아직 끝나지 않은 이번 국을 남은 국 몇 개로 치는가. 위와 같은 대국에서 맞췄다 */
export const CURRENT_ROUND_WEIGHT = 1.07;

/**
 * 한 가짓수가 방총 확률에 더하는 양. 10순 기준이고 순에 비례해 커진다.
 * CPU 넷의 6000국에서 리치 한 명에게 버린 패로 맞추고, 다른 6000국에서 확인했다(validation의 danger).
 */
export const DANGER_WEIGHT: Record<WaitShape, number> = {
  ryanmen: 0.0041,
  kanchan: 0.0031,
  penchan: 0.0031,
  shanpon: 0.007,
  tanki: 0.007,
};
/** 자패는 모양이 샨퐁과 단기뿐이고, 같은 가짓수라도 수패보다 덜 맞는다 */
export const HONOR_DANGER_WEIGHT = 0.0025;
export const DANGER_TURN = { min: 0.3, perTurn: 0.1 };
export const MAX_DEAL_IN = 0.35;

/** 리치자에게 쏘였을 때의 점수 분포 */
export const RIICHI_LOSS = {
  dealer: [[3900, 0.35], [7700, 0.3], [12000, 0.25], [18000, 0.1]],
  nonDealer: [[2600, 0.35], [5200, 0.3], [8000, 0.25], [12000, 0.1]],
} as const;

/**
 * 상대 셋이 버리는 패로 론할 기회를 내 쯔모 한 번의 몇 배로 보는가. CPU 넷의 4000국에서 리치한 손의 화료는
 * 론과 쯔모가 3 대 1이었다(validation의 danger). CPU는 리치에도 접지 않으므로 다마와 리치의 차이도 없다.
 */
export const RON_CHANCE = 3;
/**
 * 대기패가 실제로 나오는 비율. 안 보이는 패가 고르게 섞였다고 보면 1이지만, 남은 대기패는 남의 손에 묶여 있기 쉽다.
 * 텐파이에서 예측한 화료율이 CPU 대국의 실제보다 높았던 만큼 낮췄다(validation의 forecast).
 */
export const WAIT_AVAILABILITY = 0.85;
/** 울어서 받을 수 있는 패가 쯔모보다 얼마나 더 자주 들어오는가 */
export const CALL_CHANCE = { pon: 1.2, chi: 0.5 };
/** 리치하면 일발·뒷도라로 1판이 더 붙는 비율 */
export const RIICHI_EXTRA_HAN = 0.7;

/**
 * 텐파이가 먼 멘젠 손은 화료할 때까지 핑후·쯔모·도라 따위가 더 붙는다. 지금 세어지는 판이 적을수록 많이 붙는다.
 * 검증용 몬테카를로의 상수 조정용 국면에서 잰 평균 타점에 맞췄다.
 */
export const HAN_TO_COME = { base: 1.2, perHan: 0.4 };

/**
 * 한 바퀴 도는 사이에 남이 국을 끝내는 비율. 내 방총은 따로 세므로 뺐다.
 * CPU 넷이 끝까지 미는 4000국에서 쟀다(validation의 hazard). 접는 상대가 많으면 실제보다 크다.
 */
/** 지금 리치자가 없을 때, n번째 순의 값. 나중에 누가 리치하는 경우까지 들어 있다 */
export const OTHERS_END_BY_TURN = [
  0, 0, 0, 0.005, 0.01, 0.017, 0.033, 0.044, 0.057, 0.07, 0.09, 0.108, 0.121, 0.126, 0.14, 0.148, 0.153, 0.159,
] as const;
/** 지금 리치자가 있을 때. 순에 따라 거의 달라지지 않는다. 첨자는 리치자 수 */
export const RIICHI_ENDS = [0, 0.142, 0.223, 0.3] as const;

/** 리치하려면 패산이 이만큼 남아 있어야 한다 */
export const MIN_WALL_FOR_RIICHI = 4;

/** 황패까지 갔을 때 텐파이를 지키고 있을 비율. 남의 리치에 접는 일이 많다 */
export const TENPAI_HOLD = 0.5;
/** 역 없이 운 손의 텐파이료는 패산이 이만큼 남았을 때부터 센다. 그 전에는 나중에 울어도 되기 때문이다 */
export const DRAW_TENPAI_WALL = 20;

/** 남이 나를 거치지 않고 화료할 때의 전형적인 값 */
export const TYPICAL_WIN = { han: 3, fu: 40 } as const;

/** 한 턴에 내가 방총하는 비율. 이번 타패는 따로 계산하므로 다음 턴부터다 */
export const FUTURE_DEAL_IN = {
  // 나중에 누가 리치하는 경우까지 넣어, CPU 대국에서 실제로 방총한 비율에 맞췄다.
  quiet: 0.009,
  // 울면 손에 남는 패가 적어 피할 패를 고르기 어렵다.
  quietOpen: 0.015,
  quietRiichi: 0.015,
  // 리치 한 명을 상대로 끝까지 민 3만여 번의 타패에서 잰 값
  push: 0.048,
  detour: 0.022,
  // 접는 동안에도 남이 버린 패가 계속 현물이 되므로, 지금 안전패가 없어도 매 턴 위험하지는 않다.
  foldLowRisk: 0.005,
  foldNoSafeTile: 0.014,
};
/** 접더라도 손이 한 샹텐 멀어질 때마다 잃는 값. 리치자가 사라지면 다시 칠 수 있기 때문이다 */
export const FOLD_SHANTEN_COST = 0.15;
/** 울고 나서 접을 때 잃는 값. 접을 거라면 손패를 줄이며 울 까닭이 없다 */
export const FOLD_CALL_COST = 0.3;
/** 돌아갈 때 유효패를 살려 받을 수 있는 비율 */
export const DETOUR_HIT = 0.5;

/**
 * 아래 세 표는 정한 값이 아니라 잰 값이다. 유효패 최다로 혼자 둔 2500번에서 구했다(validation의 shape).
 * 첨자는 샹텐이고 0은 텐파이의 대기 장수다.
 */
/** 그 샹텐에 막 들어온 손의 평균 유효패 장수 */
export const TYPICAL_UKEIRE = [3.8, 10.6, 21, 41, 63] as const;
/** 앞 샹텐의 유효패가 1% 넓었던 손이 이 샹텐에서 몇 % 더 넓은가 */
export const WIDTH_CARRY = [0.45, 0.31, 0.39, 0.72, 1] as const;
/** 한 번 쯔모할 때 샹텐은 그대로인 채 손이 넓어지는 비율과 폭 */
export const WIDENING = [null, { rate: 0.085, by: 4.5 }, { rate: 0.18, by: 8 }, { rate: 0.22, by: 9 }] as const;

/** 고립패를 손에 두는 가치. 울어서 생기는 역과 수비처럼 유효패에 잡히지 않는 작은 차이만 가른다 */
export const KEEP_VALUE = { yakuhai: 0.06, safeHonor: 0.02, dora: 0.06 };

/**
 * 리치가 없을 때 샹텐을 되돌리는 타패가 1위가 되려면 이만큼은 앞서야 한다. 검증 국면에서 되돌리지 않고도
 * 최선과 차이가 없었고, 샹텐이 다른 후보끼리의 비교는 같은 샹텐끼리보다 오차가 크기 때문이다.
 */
export const STEP_BACK_COST = 0.5;
/** 울어서 샹텐이 되돌아가는 것은 더 엄하게 본다. 울기의 순위는 시뮬레이션으로 확인하지 못했다 */
export const CALL_BACK_COST = 2;

/** 순위 가치의 차이가 이보다 작으면 같은 순위 / 微差. 0.08까지는 검증 국면에서 실제 득점 차가 10점 안팎이었다 */
export const TIE_GAP = 0.08;
export const CLOSE_GAP = 0.5;

/** 1위가 얼마나 단단한지 볼 때 흔드는 배율 */
export const WOBBLES = [
  { win: 1, dealIn: 1, loss: 1 },
  { win: 0.8, dealIn: 1, loss: 1 },
  { win: 1.25, dealIn: 1, loss: 1 },
  { win: 1, dealIn: 0.7, loss: 1 },
  { win: 1, dealIn: 1.4, loss: 1 },
  { win: 1, dealIn: 1, loss: 0.8 },
  { win: 1, dealIn: 1, loss: 1.25 },
] as const;
export type Wobble = { win: number; dealIn: number; loss: number };
export const BASE_WOBBLE: Wobble = WOBBLES[0];

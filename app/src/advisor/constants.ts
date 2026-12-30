import type { Level } from "@contract";

/**
 * 따로 적지 않은 값은 통계나 대국 결과가 아니라 사람이 정한 잠정값이다. 잰 값에는 무엇으로 쟀는지 적는다.
 * 패 한 장의 위험과 접을 때의 값은 AkaFox의 기보로, 국이 끝나는 빠르기와 화료의 값은 게임의 CPU로 맞췄다. 예문 하나에 맞춰 고치지 않는다.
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
 * 버리는 패 하나로 상대 한 명에게 쏘일 확률. AkaFox v0.2.0 넷의 1,000판에서 시드를 3으로 나눈 나머지가 0이 아닌 판으로
 * 맞추고, 나머지 판으로 확인했다. 10순에, 양면 가짓수 16, 남은 양면 대기 10종, 손 밖에 3장 남은 패를 기준으로 하고
 * 거기서 벗어난 만큼 곱한다. 배열은 1·9, 2·8, 3·7, 4~6 순서이고, honor와 left의 첨자는 버리는 사람에게 안 보이는 장수다.
 */
type DangerRates = {
  honor: readonly number[];
  suji: readonly number[];
  kabe: readonly number[];
  katasuji: number;
  musuji: readonly number[];
  /** 스지와 벽은 샨퐁과 단기로 쏘이는 일이 많아, 그 패가 적게 남을수록 안전하다 */
  leftEdge: readonly number[];
  leftInner: readonly number[];
  /** 양면 가짓수가 16 늘 때마다 곱하는 값 */
  ryanmen: number;
  /** 아래 둘은 지수 */
  lines: number;
  turn: number;
  dora: number;
  honorDora: number;
  nearDora: number;
};
export const DANGER_RATES: Record<"riichi" | "open" | "closed", DangerRates> = {
  riichi: {
    honor: [0, 0.0097, 0.036, 0.05], suji: [0.028, 0.037, 0.044, 0.024], kabe: [0.066, 0.023, 0.038, 0.024],
    katasuji: 0.104, musuji: [0.115, 0.126, 0.112, 0.142], leftEdge: [0, 0.04, 0.42, 1], leftInner: [0.65, 0.65, 0.93, 1],
    ryanmen: 1.74, lines: -0.54, turn: 0.59, dora: 1.26, honorDora: 2.4, nearDora: 1.11,
  },
  // 울기 1번일 때의 값이다. 울기 수와 순목은 OPEN_HAND_FACTORS가 곱한다.
  open: {
    honor: [0, 0.0012, 0.0102, 0.016], suji: [0.0066, 0.0066, 0.0074, 0.0058], kabe: [0.0094, 0.0087, 0.0062, 0.0056],
    katasuji: 0.0152, musuji: [0.0164, 0.0184, 0.0189, 0.0163], leftEdge: [0, 0.08, 0.24, 1], leftInner: [0.08, 0.24, 0.56, 1],
    ryanmen: 2.4, lines: -0.61, turn: 0, dora: 1.35, honorDora: 1.7, nearDora: 1.06,
  },
  // 울지도 리치하지도 않은 사람. 다마텐에 쏘이는 드문 경우다.
  closed: {
    honor: [0, 0.0002, 0.0009, 0.0009], suji: [0.0023, 0.0015, 0.002, 0.0017], kabe: [0.0017, 0.001, 0.0009, 0.0012],
    katasuji: 0.0035, musuji: [0.0011, 0.0023, 0.0035, 0.0029], leftEdge: [0, 0.09, 0.3, 1], leftInner: [0.05, 0.56, 0.62, 1],
    ryanmen: 2.1, lines: -1.1, turn: 2.95, dora: 1.24, honorDora: 1.4, nearDora: 1.38,
  },
};
/** 첨자는 울기 수 - 1. oneSuit는 3번 이상 울었는데 전부 한 색일 때 그 색의 패, otherSuit는 다른 색의 패 */
export const OPEN_HAND_FACTORS = {
  melds: [1, 1.87, 3], turn: [1.91, 1.36, 0.78], yakuhai: 2.1, tanyao: 2.1, tanyaoYaochu: 0.3, oneSuit: 1.46, otherSuit: 0.61,
} as const;
/**
 * 리치하지 않은 상대 한 명에게 쏘일 확률이 이보다 높을 때만 이유로 말한다. 리치자에게 한쪽 스지나 무스지를 버릴 때와 비슷한
 * 위험이다. 이보다 낮은 값은 순위와 방총률에만 넣는다.
 */
export const NOTABLE_OPEN_DANGER = 0.08;
/** 울어서 보인 몸통의 도라가 이만큼이면 쏘였을 때 거의 언제나 만관 이상이다 */
export const SHOWN_DORA_THREAT = 2;
export const MAX_DEAL_IN = 0.35;

type LossDistribution = readonly (readonly [points: number, share: number])[];
/** 쏘였을 때의 점수 분포. 울지 않은 사람은 리치하지 않았어도 리치자와 비슷했다. 운 사람의 값은 AkaFox의 기보에서 쟀다 */
export const LOSS_POINTS: Record<"riichi" | "open" | "openDora", { dealer: LossDistribution; nonDealer: LossDistribution }> = {
  riichi: {
    dealer: [[3900, 0.35], [7700, 0.3], [12000, 0.25], [18000, 0.1]],
    nonDealer: [[2600, 0.35], [5200, 0.3], [8000, 0.25], [12000, 0.1]],
  },
  open: {
    dealer: [[1500, 0.15], [2900, 0.2], [5800, 0.3], [12000, 0.35]],
    nonDealer: [[1000, 0.2], [2000, 0.3], [3900, 0.2], [8000, 0.3]],
  },
  openDora: {
    dealer: [[11600, 0.4], [12000, 0.3], [18000, 0.3]],
    nonDealer: [[7700, 0.4], [8000, 0.35], [12000, 0.25]],
  },
};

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
/**
 * リーチの和了に一発と裏ドラで付く翻の割合。添字が翻数で、最後は2翻以上を2翻と見る。平均を足すと、
 * 何も付かない半分以上の和了まで一段高い点数に見えるので、分けて計算する。
 * AkaFoxの牌譜で2160回、打ち方を変えたCPUの牌譜で1136回のリーチ和了を合わせて、0翻57.4%、1翻30.9%、2翻以上11.7%だった
 * (selfplay/dataのakafox-v0.2.0とstyles-8d6b06a)。二つの牌譜の差はどれも4ポイント以内。
 */
export const RIICHI_EXTRA_HAN = [0.57, 0.31, 0.12] as const;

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
  // 리치 한 명을 상대로 끝까지 민 3만여 번의 타패에서 잰 값
  push: 0.048,
  detour: 0.022,
  // 접는 동안에도 남이 버린 패가 계속 현물이 되므로, 지금 안전패가 없어도 매 턴 위험하지는 않다.
  foldLowRisk: 0.005,
  foldNoSafeTile: 0.014,
};
/**
 * 리치자 수에 따라 접는 동안의 위험에 곱하는 값. 둘이면 국이 빨리 끝나고 리치자끼리 쏘기도 해서 두 배가 되지 않는다.
 * AkaFox의 기보 2,200결정에 맞췄고, 떼어 둔 1,100결정에서도 비슷했다. 셋은 40결정뿐이라 하나일 때와 같게 둔다.
 * 밀 때의 위험도 실제로는 두 배보다 작다. 하지만 밀 때는 화료율도 그만큼 높게 잡고 있어, 방총만 낮추면 접어야 할 손을 민다.
 */
export const FOLD_RIICHI_COUNT = [0, 1, 0.65, 1] as const;
/**
 * 지금 리치자가 없을 때, 다음 턴부터 한 턴마다 방총하는 비율. 나중에 누가 리치하는 경우까지 들어 있다.
 * 화면의 숫자가 실제로 앉아 있는 상대에게 맞도록 게임의 CPU와 둔 대국에 맞췄다. AkaFox끼리의 기보에서는 이보다 높으므로,
 * CPU를 강하게 바꾸면 다시 잰다.
 */
export const QUIET_DEAL_IN = {
  menzen: 0.009,
  // 울면 손에 남는 패가 적어 피할 패를 고르기 어렵다.
  open: 0.015,
  riichi: 0.015,
} as const;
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
/** これ以上の差があれば、切ってはいけない牌として伝える。およそ190点分 */
export const BAD_GAP = 1.5;
/**
 * 差が小さく、得るものが逆を向くと言える境目。gapは順位の単位、topとtopOnlyはトップ率の差。
 * 2062局面のうち2.7%がこれに当たった。topOnlyは、平均では劣ってもトップ率だけで逆転する局面に使う
 */
export const SPLIT = {
  gap: 1.5, top: 0.02, win: 0.05, points: 1000, pointRatio: 1.3, topOnly: 0.03,
  /** 画面で「5%未満」と出る手は、速さか打点かの選択肢として並べない。アガる見込みのない手を選ばせることになる */
  minWin: 0.05,
};
/**
 * 放銃率の差の段階。放銃一回の損はおよそ6000点なので、1ポイントの差は60点ほどでCLOSE_GAPに、
 * 3ポイントの差は180点ほどでBAD_GAPに当たる。小さいほうに届かない差は、危険を理由にしない。
 * 大きいほうに届く差は、合計の評価が近くても「同じ」とは言わない
 */
export const NOTABLE_DEAL_IN = 0.01;
export const DANGER_GAP = 0.03;
/** 速さと打点の差は、これ以上でなければ言葉にしない */
export const NOTABLE_WIN = 0.02;
export const NOTABLE_POINTS = 500;
export const NOTABLE_POINT_RATIO = 1.1;
/** 手の価値の差がこれより小さければ同じと見る。同じ形どうしの計算のずれだけを吸収する幅 */
export const SAME_HAND_GAP = 0.005;
/** 和了率と打点を同じと言える差。画面の刻み(5%、100点)より十分小さい */
export const SAME_WIN_GAP = 0.005;
export const SAME_POINTS_GAP = 50;
/** 手の価値が同じ打牌の順位を分ける、放銃率の最小の差。0.01ポイント未満は表の誤差で、卓上の意味がない */
export const SAFER_GAP = 0.0001;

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

/** ここから先は、受け入れの枚数より「遅くなる」と言うほうが伝わる */
export const FAR_SHANTEN = 3;

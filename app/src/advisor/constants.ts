import type { Level, YakuId } from "@contract";

/**
 * とくに書いていない値は、統計や対局の結果ではなく、人が決めた暫定値。測った値には、何で測ったかを書く。
 * 牌1枚の危険とオリるときの値はAkaFoxの牌譜に、局が終わる速さとアガリの値は単純なCPUの対局に合わせた。一つの例題に合わせて直さない。
 */
export const SOURCE: "provisional" | "selfplay" = "provisional";

/** トップから4着までの価値。天鳳の東風戦の得点と失点から取った */
export const PLACE_VALUES = [50, 20, 0, -60] as const;
/**
 * 最後の局で使う、トップから4着までの価値。トップだけを大きく離し、その下は一つずつ同じだけ離す。
 * トップになれる確率があればそれで決まり、なければ一つでも上の着順を取る打牌が上に来る
 */
export const FINAL_PLACE_VALUES = [50, 20, 10, 0] as const;
export const FIRST_PLACE_DRIVE: Record<Level, number> = { low: 0.5, mid: 1, high: 1.5 };
export const BIG_LOSS_AVERSION: Record<Level, number> = { low: 0.7, mid: 1, high: 1.5 };
export const BIG_LOSS_POINTS = 8000;

/**
 * 残りの局で点数が揺れる幅。残り局数の平方根に比例する。
 * CPU4人の対局3000回の、局ごとの点数と最終順位に合わせた(validationのplace)。
 */
export const SCORE_SPREAD = 4800;
/** まだ終わっていないこの局を、残りの局の何局分と数えるか。上と同じ対局に合わせた */
export const CURRENT_ROUND_WEIGHT = 1.07;

/**
 * 捨てる牌1枚で、相手1人に放銃する確率。AkaFox v0.2.0の4人による1,000戦のうち、シードを3で割った余りが0でない対局に
 * 合わせ、残りの対局で確かめた。10巡目、両面の組み合わせ16通り、残る両面待ち10種、手の外に残り3枚の牌を基準にし、
 * そこから外れた分を掛ける。配列は1・9、2・8、3・7、4〜6の順で、honorとleftの添字は捨てる人から見えない枚数。
 */
type DangerRates = {
  honor: readonly number[];
  suji: readonly number[];
  kabe: readonly number[];
  katasuji: number;
  musuji: readonly number[];
  /** スジと壁はシャンポンと単騎で当たることが多く、その牌の残りが少ないほど安全になる */
  leftEdge: readonly number[];
  leftInner: readonly number[];
  /** 両面の組み合わせが16通り増えるごとに掛ける値 */
  ryanmen: number;
  /** 下の二つは指数 */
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
  // 鳴きが1回のときの値。鳴いた回数と巡目の分は、OPEN_HAND_FACTORSで掛ける。
  open: {
    honor: [0, 0.0012, 0.0102, 0.016], suji: [0.0066, 0.0066, 0.0074, 0.0058], kabe: [0.0094, 0.0087, 0.0062, 0.0056],
    katasuji: 0.0152, musuji: [0.0164, 0.0184, 0.0189, 0.0163], leftEdge: [0, 0.08, 0.24, 1], leftInner: [0.08, 0.24, 0.56, 1],
    ryanmen: 2.4, lines: -0.61, turn: 0, dora: 1.35, honorDora: 1.7, nearDora: 1.06,
  },
  // 鳴きもリーチもしていない人。ダマに放銃する、まれな場合。
  closed: {
    honor: [0, 0.0002, 0.0009, 0.0009], suji: [0.0023, 0.0015, 0.002, 0.0017], kabe: [0.0017, 0.001, 0.0009, 0.0012],
    katasuji: 0.0035, musuji: [0.0011, 0.0023, 0.0035, 0.0029], leftEdge: [0, 0.09, 0.3, 1], leftInner: [0.05, 0.56, 0.62, 1],
    ryanmen: 2.1, lines: -1.1, turn: 2.95, dora: 1.24, honorDora: 1.4, nearDora: 1.38,
  },
};
/** 添字は鳴いた回数 - 1。oneSuitは、3回以上鳴いて全部同じ色のときのその色の牌、otherSuitは違う色の牌 */
export const OPEN_HAND_FACTORS = {
  melds: [1, 1.87, 3], turn: [1.91, 1.36, 0.78], yakuhai: 2.1, tanyao: 2.1, tanyaoYaochu: 0.3, oneSuit: 1.46, otherSuit: 0.61,
} as const;
/**
 * リーチしていない相手1人に放銃する確率が、これより高いときだけ理由として言う。リーチ者に片スジや無スジを切るときに近い
 * 危険。これより低い値は、順位と放銃率にだけ入れる。
 */
export const NOTABLE_OPEN_DANGER = 0.08;
/** 鳴いて見えているメンツのドラがこれだけあれば、放銃するとほぼ必ず満貫以上になる */
export const SHOWN_DORA_THREAT = 2;
export const MAX_DEAL_IN = 0.35;

type LossDistribution = readonly (readonly [points: number, share: number])[];
/** 放銃したときの点数の分布。鳴いていない人は、リーチしていなくてもリーチ者に近かった。鳴いた人の値はAkaFoxの牌譜で測った */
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
 * 相手3人の捨て牌でロンできる機会を、自分のツモ1回の何倍と見るか。CPU4人の4000局で、リーチした手のアガリは
 * ロンとツモが3対1だった(validationのdanger)。CPUはリーチにもオリないので、ダマとリーチの差もない。
 */
export const RON_CHANCE = 3;
/**
 * 待ち牌が実際に出てくる割合。見えない牌が均等に混ざっていると見れば1だが、残った待ち牌はほかの人の手で使われていることが多い。
 * テンパイで予測したアガリ率がCPUの対局の実際より高かった分だけ下げた(validationのforecast)。
 */
export const WAIT_AVAILABILITY = 0.85;
/** 鳴いて取れる牌が、ツモよりどれだけ余分に入ってくるか */
export const CALL_CHANCE = { pon: 1.2, chi: 0.5 };
/**
 * リーチの和了に一発と裏ドラで付く翻の割合。添字が翻数で、最後は2翻以上を2翻と見る。平均を足すと、
 * 何も付かない半分以上の和了まで一段高い点数に見えるので、分けて計算する。
 * AkaFoxの牌譜で2160回、打ち方を変えたCPUの牌譜で1136回のリーチ和了を合わせて、0翻57.4%、1翻30.9%、2翻以上11.7%だった
 * (selfplay/dataのakafox-v0.2.0とstyles-8d6b06a)。二つの牌譜の差はどれも4ポイント以内。
 */
export const RIICHI_EXTRA_HAN = [0.57, 0.31, 0.12] as const;

/**
 * テンパイが遠い門前の手には、アガるまでにピンフ、ツモ、ドラなどがさらに付く。今数えられる翻が少ないほど多く付く。
 * 検証用のモンテカルロで、定数を合わせるための局面から測った平均打点に合わせた。
 */
export const HAN_TO_COME = { base: 1.2, perHan: 0.4 };

/**
 * 1巡のあいだに、ほかの人が局を終わらせる割合。自分の放銃は別に数えるので除いた。
 * CPU4人が最後まで押す4000局で測った(validationのhazard)。オリる相手が多ければ、実際より大きい。
 */
/** 今リーチ者がいないときの、n巡目の値。あとで誰かがリーチする場合も含む */
export const OTHERS_END_BY_TURN = [
  0, 0, 0, 0.005, 0.01, 0.017, 0.033, 0.044, 0.057, 0.07, 0.09, 0.108, 0.121, 0.126, 0.14, 0.148, 0.153, 0.159,
] as const;
/** 今リーチ者がいるとき。巡目ではほとんど変わらない。添字はリーチ者の人数 */
export const RIICHI_ENDS = [0, 0.142, 0.223, 0.3] as const;

/** リーチするには、山にこれだけ残っていなければならない */
export const MIN_WALL_FOR_RIICHI = 4;

/** 流局まで行ったときに、テンパイを保っている割合。ほかの人のリーチにオリることが多い */
export const TENPAI_HOLD = 0.5;
/** 役なしで鳴いた手のテンパイ料は、山の残りがこの枚数になってから数える。それより前なら、あとで鳴いても間に合うため */
export const DRAW_TENPAI_WALL = 20;

/** 自分の放銃でなく、ほかの人がアガるときの典型的な値 */
export const TYPICAL_WIN = { han: 3, fu: 40 } as const;

/** 1巡ごとに自分が放銃する割合。この打牌は別に計算するので、次の巡から */
export const FUTURE_DEAL_IN = {
  // リーチ1人を相手に最後まで押した、3万回余りの打牌で測った値
  push: 0.048,
  detour: 0.022,
  // オリているあいだも、ほかの人の捨て牌が次々に現物になるので、今は安全牌がなくても毎巡危ないわけではない。
  foldLowRisk: 0.005,
  foldNoSafeTile: 0.014,
};
/**
 * リーチ者の人数に応じて、オリているあいだの危険に掛ける値。2人なら局が早く終わり、リーチ者どうしの放銃もあるので、2倍にはならない。
 * AkaFoxの牌譜の2,200決定に合わせ、取り分けておいた1,100決定でも近い値だった。3人は40決定しかないので、1人のときと同じにする。
 * 押すときの危険も、実際は2倍より小さい。だが押すときはアガリ率もその分高く見ているので、放銃だけを下げると、オリるべき手を押してしまう。
 */
export const FOLD_RIICHI_COUNT = [0, 1, 0.65, 1] as const;
/**
 * 今リーチ者がいないとき、次の巡から1巡ごとに放銃する割合。あとで誰かがリーチする場合も含む。
 * 単純なCPUとの対局に合わせた。今の相手(cpu/)には、局の終わりまでに放銃する割合が予測7.4%、実際11.8%と高い。
 * それに合わせて上げると、同じ200対局の平均順位が2.19から2.29に下がったので、上げていない。この値は画面に出ない。
 */
export const QUIET_DEAL_IN = {
  menzen: 0.009,
  // 鳴くと手に残る牌が少なく、危険を避ける牌を選びにくい。
  open: 0.015,
  riichi: 0.015,
} as const;
/** オリても、手が1シャンテン遠くなるごとに失う値。リーチ者がいなくなれば、また打てるため */
export const FOLD_SHANTEN_COST = 0.15;
/** 鳴いてからオリるときに失う値。オリるなら、手牌を減らしてまで鳴く理由がない */
export const FOLD_CALL_COST = 0.3;
/** 回し打ちで、有効牌を手に生かせる割合 */
export const DETOUR_HIT = 0.5;

/**
 * 下の三つの表は、決めた値ではなく測った値。受け入れが最も多い牌を切る一人打ち2500回から求めた(validationのshape)。
 * 添字はシャンテンで、0はテンパイの待ちの枚数。
 */
/** そのシャンテンになったばかりの手の、受け入れの平均枚数 */
export const TYPICAL_UKEIRE = [3.8, 10.6, 21, 41, 63] as const;
/** 一つ手前のシャンテンで受け入れが1%広かった手が、このシャンテンで何%広いか */
export const WIDTH_CARRY = [0.45, 0.31, 0.39, 0.72, 1] as const;
/** 1回のツモで、シャンテンはそのままで手が広がる割合と幅 */
export const WIDENING = [null, { rate: 0.085, by: 4.5 }, { rate: 0.18, by: 8 }, { rate: 0.22, by: 9 }] as const;

/** 孤立牌を手に置く価値。鳴いて付く役や守備のように、受け入れに表れない小さな差だけを分ける */
export const KEEP_VALUE = { yakuhai: 0.06, safeHonor: 0.02, dora: 0.06 };

/**
 * リーチがないとき、シャンテンを戻す打牌が1位になるには、これだけ上回らなければならない。検証の局面では戻さなくても
 * 最善と差がなく、シャンテンが違う候補どうしの比較は、同じシャンテンどうしより誤差が大きいため。
 */
export const STEP_BACK_COST = 0.5;
/** どの候補も見積もりで測る遠い手で戻すとき。見積もりは、戻した広い手を実際に打った結果より良く見る */
export const ROUGH_STEP_BACK_COST = 1;
/** 鳴いてシャンテンが戻る場合は、さらに厳しく見る。鳴きの順位はシミュレーションで確かめられていない */
export const CALL_BACK_COST = 2;

/** 順位の単位1つが、点数にしておよそ何点か */
export const POINTS_PER_UNIT = 125;
/** 評価の差がこれ以下なら同じ順位にする。検証の局面では、0.08までは実際の得点の差が10点前後だった */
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
/** 受け入れの差が、アガりやすさの理由として納得できる枚数 */
export const NOTABLE_UKEIRE = 3;
/** 手の価値の差がこれより小さければ同じと見る。同じ形どうしの計算のずれだけを吸収する幅 */
export const SAME_HAND_GAP = 0.005;
/** 和了率と打点を同じと言える差。画面の刻み(5%、100点)より十分小さい */
export const SAME_WIN_GAP = 0.005;
export const SAME_POINTS_GAP = 50;
/** 手の価値が同じ打牌の順位を分ける、放銃率の最小の差。0.01ポイント未満は表の誤差で、卓上の意味がない */
export const SAFER_GAP = 0.0001;

/** 1位がどれだけ揺るがないかを見るために揺らす倍率 */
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

/**
 * 一局戦で、アガリやすいほうを先に置いてよい収支の差。およそ125点で、先読みの見積もりの誤差と同じくらい。
 * 収支には放銃の損も入っているので、この差の中なら、速さのために大きく損をすることも、危ない牌を切ることもない
 */
export const SPEED_GAP = 1;
/**
 * 速さと点数のどちらを取るかが分かれる、と言う境目。和了率と点数の差はSPLITと同じ。300の山で読んだ和了率は2〜3ポイント揺れるので、0.05より小さい差は分かれ道と呼ばない。
 * gapは、推奨との収支の差。点数の差を言葉にし始めるNOTABLE_POINTSと同じ500点で、これより損の大きい道は、推奨と並べずに、失うものと一緒に言う。
 * dealInは、危険の差も言い添える、この局の放銃率の差
 */
export const FORK = { ...SPLIT, gap: NOTABLE_POINTS / POINTS_PER_UNIT, winRatio: 1 / 3, dealIn: 0.05 };
/** 必要な点数に届くかどうかを言う、点数の分布の中の割合。sure以上なら「アガれば」、often以上なら「たいてい」、rareに届かなければ「足りない」と言う */
export const REACH = { sure: 0.97, often: 0.5, rare: 0.05 };
/** 必要な点数への届きやすさが、推奨の理由になる差 */
export const NOTABLE_REACH = 0.15;

/** ここから先は、受け入れの枚数より「遅くなる」と言うほうが伝わる */
export const FAR_SHANTEN = 3;

/** 手を見ればわかる役と、必ず付く役。失う役や狙う役としては数えない */
export const COMMON_YAKU: readonly YakuId[] = ["riichi", "doubleRiichi", "ippatsu", "menzenTsumo", "haitei", "houtei", "rinshan", "chankan"];

/** 狙う役と言うのは、アガリの半分を超えて付くときだけ。めったにアガれない手では、狙うとも言わない */
export const AIM = {
  share: 0.5, minWin: 0.03, maxNamed: 2, maxRows: 3, twinWin: 0.005, twinPoints: 100,
  /**
   * テンパイまで遠い手(2シャンテン以上)の境目。遠い手のアガリ確率は実際の6割ほどに見積もられるので、minWinと同じ見込みは0.02に当たる。
   * 割合は見積もりなので、半分を少し超えただけでは結論で「狙える」と言わない。0.5〜0.6と見たピンフと七対子は、確かめた局面で半分に届かなかった。
   * 推奨の牌でも同じ役を狙えるなら、確率がapart倍に届かない牌を高打点の候補として並べない。見積もりの小さな差で、同じ狙いを別の選択に見せてしまう
   */
  far: { shanten: 2, share: 0.6, minWin: 0.02, apart: 2 },
};
/**
 * テンパイまで遠い手の、狙える役の見積もり。推奨どおりに打つ一人とCPU三人の対局のうち、852局のアガリで合わせ、別の557局のアガリで確かめた。
 * reachは、残りの一巡につき、見えていない決まった一枚が手に入る見込みに掛ける値。
 * oddsは、完成形の数から出した割合のオッズに掛ける自然対数の値。鳴いて作れる役は実際のほうが多く、七対子とピンフは少ない。
 * アガリの例が足りず量れなかった役は0のままにする。
 */
export const FAR_AIMS: { reach: number; odds: Partial<Record<YakuId, number>>; commonPower: number } = {
  reach: 0.3,
  odds: {
    pinfu: -0.7, tanyao: 1.45, iipeikou: 0.4, sanshokuDoujun: 0.95, chanta: 0.9, junchan: 0.9, toitoi: 3.3, sanankou: -0.4, chiitoitsu: -1.6, honitsu: 1.8, chinitsu: 1.8,
    yakuhaiSeat: 1.35, yakuhaiRound: 1.35, yakuhaiHaku: 1.35, yakuhaiHatsu: 1.35, yakuhaiChun: 1.35,
  },
  // 役は重なりやすいので、どの役も付かない割合は、互いに関係がないと見た値より小さい。
  commonPower: 1.2,
};
/**
 * 遠い手がその役でアガるときの翻数の見積もり。comingは、役とドラのほかにアガリまでに付く翻(門前ならリーチとツモも入る)。
 * calledは、今は門前の手がその役でアガるとき、鳴いている割合。どちらも上の852局のアガリに合わせた。
 */
export const FAR_VALUE: { coming: { closed: number; open: number }; othersWeight: number; called: Partial<Record<YakuId, number>> } = {
  coming: { closed: 2.6, open: 1 },
  othersWeight: 0.8,
  called: {
    tanyao: 0.55, sanshokuDoujun: 0.4, ittsuu: 0.55, chanta: 0.6, junchan: 0.6, toitoi: 1, honitsu: 1, chinitsu: 1,
    yakuhaiSeat: 0.8, yakuhaiRound: 0.8, yakuhaiHaku: 0.8, yakuhaiHatsu: 0.8, yakuhaiChun: 0.8,
  },
};
/**
 * 三つの候補を分ける境目。minWinに届かない役やアガリやすさがひどく劣る役は、高くても現実的な狙いとは言えない。
 * 推奨との放銃率の差がDANGER_GAPに届く牌も、手だけの得として並べると危険が見えなくなるので出さない
 */
export const PICK = { minWin: 0.1, winRatio: 1 / 3, points: 1.1, win: 0.02, listable: 0.01 };
/** 「付く役が違う」と言うのに要る、アガリのうちの割合。lostに届かない側は、その役をもう狙えないと言う */
export const YAKU_CAUSE = { share: 0.5, drop: 0.3, lost: 0.05 };
/** 数の差が小さいとき、残る牌の違いとして役を挙げる境目。推奨の手で、アガリのこの割合に付く役だけを言う */
export const KEPT_YAKU = { share: 0.2, drop: 0.05 };
/** 文で触れる放銃率の差。これより小さければ、表と根拠だけに出す */
export const TOLD_DEAL_IN = 0.02;
/** アガる見込みを「同じくらい」と言える差と比 */
export const ALIKE_WIN = { gap: 0.05, ratio: 0.7 };
/** 余る牌どうしのアガリ確率は、この差までは計算の刻みのうちと見る */
export const LINKS_WIN = 0.002;
/** リーチしていない人がテンパイに見えると言うのは、鳴きの回数とこの牌の放銃率が、どちらもこれに届くときだけ */
export const TELLING_OPEN_HAND = { melds: 2, rate: 0.05 };
/** 二人に当たる確率がこの比より近ければ、どちらがより危険かを言わない */
export const EVEN_THREAT = 0.9;

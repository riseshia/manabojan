import type {
  Action, Level, PlayerIndex, TileFace, TileKind, UkeireResult, WaitValue, YakuId,
} from "@contract";

/** プレイヤーの打ち方の設定。事実は変えず、評価の重みだけを変える */
export type Style = { firstPlaceDrive: Level; bigLossAversion: Level };
export const NORMAL_STYLE: Style = { firstPlaceDrive: "mid", bigLossAversion: "mid" };

export type DiscardAction = Extract<Action, { type: "discard" }>;
export type Place = 1 | 2 | 3 | 4;
export type AimId = YakuId | "commonOnly";

/** 文の根拠になる牌。画面で強調する。absentは「ない」ことが根拠になる場合 */
export type TileRef =
  | { at: "river"; player: PlayerIndex; seq: number }
  | { at: "meld"; player: PlayerIndex; meldIndex: number }
  | { at: "hand"; tile: TileFace }
  | { at: "indicator"; index: number }
  | { at: "absent"; player: PlayerIndex; kind: TileKind };

export type WaitShape = "ryanmen" | "kanchan" | "penchan" | "shanpon" | "tanki";

/** 相手がこの形で待っていれば、この牌が当たり牌になる */
export type DangerShape = {
  shape: WaitShape;
  /** 相手の手になければならない牌。シャンポンは2枚、単騎は1枚 */
  holds: TileKind[];
  /** その形の待ちのすべて */
  waits: TileKind[];
  /** 見えない牌で作れる組み合わせの数。確率ではない。blockedByがあれば0 */
  combinations: number;
  /** genbutsu = 待ちの一つが現物なのでフリテン、exhausted = 必要な牌が全部見えている */
  blockedBy: "genbutsu" | "exhausted" | null;
};

/** honor = 現物でない字牌。字牌にはスジ・壁・無スジを使わない */
export type SafetyLabel = "genbutsu" | "suji" | "kabe" | "katasuji" | "musuji" | "honor";

export type DangerByOpponent = {
  player: PlayerIndex;
  label: SafetyLabel;
  combinations: number;
  shapes: DangerShape[];
  /** ラベルの根拠。現物、スジを作った牌、壁を作った牌、または通っていない反対側の牌 */
  evidence: TileRef[];
};

/** この打牌から数えて、しのげる巡数。リーチ者がいなければnull */
export type SafeTurns = {
  /** リーチ者全員の現物だけでしのげる巡数 */
  genbutsu: number;
  /** 現物に、シャンポンと単騎にしか当たらない牌を加えてしのげる巡数 */
  lowRisk: number;
};

export type ValueRange = {
  /** ロンの打点。noYakuがallなら、どちらも0 */
  min: number;
  max: number;
  /** 最短のアガリのすべてに共通して付く役 */
  yaku: YakuId[];
  /** リーチを前提にした値か */
  riichi: boolean;
  noYaku: "none" | "some" | "all";
  /** completions = 最短のアガリ形を実際に評価、outline = 手の役とドラから見積もり(推定) */
  basis: "completions" | "outline";
};

/** 鳴いても取れる有効牌 */
export type Callable = { kind: TileKind; by: ("pon" | "chi")[]; keepsYaku: boolean };

export type ScoreOutcome = {
  /** dealInのpointsは、相手の満貫を仮定する */
  event: "ron" | "tsumo" | "dealIn";
  /** ronは放銃した人、dealInは相手、tsumoはnull */
  player: PlayerIndex | null;
  /** 本場と供託を除いたアガリの点数。ツモは合計 */
  points: number;
  score: number;
  place: Place;
  /** この結果で対局が終わるか */
  endsGame: boolean;
};

export type CandidateSteps =
  | [Action] // 打牌、リーチ、スルー、アガリ
  | [Action, DiscardAction]; // 鳴き + そのあとの打牌

/** build = リーチがなく、手を作るだけの局面。残りは押し / 回し打ち / オリ */
export type Plan = "win" | "build" | "push" | "detour" | "fold";

/**
 * この行動のあと推奨どおりに打ったときの予測。順位を付けた計算からそのまま出る。
 * ゲームのCPU3人を相手に合わせた値なので、人を相手にした確率ではない。牌1枚の危険だけは、AkaFoxの牌譜から得た。すべて推定。
 */
export type Forecast = {
  /** この局で自分がアガる確率0〜1。テンパイでダマを選んだ候補は、最後までリーチしないときの値 */
  win: number;
  /** この局で自分が放銃する確率0〜1。今切る1枚も含む */
  dealIn: number;
  /** 今切る1枚で放銃する確率0〜1。リーチしていない人への放銃も含む */
  dealInNow: number;
  /** アガったときの平均の点数(本場と供託は除く)。アガる道がなければnull */
  points: number | null;
  /** 役満を除いたアガリの平均。役満が半分を超えると翻で数えられないのでnull */
  han: number | null;
  /** アガったときにその役が付く確率。高い順。手が遠くて役を調べられなければ空の配列 */
  yaku: { id: YakuId; chance: number }[];
  /** アガリのうちその役が付く割合と、そのときの平均の点数。commonOnlyは、リーチやツモのほかに役がないアガリ。遠い手では完成形の数からの見積もり(farAims) */
  aims: { id: AimId; share: number; points: number }[];
  /** アガったときに満貫以上、跳満以上になる確率。役満も含む */
  mangan: number;
  haneman: number;
  /** この対局をトップで終える確率0〜1 */
  top: number;
};

/** isFixed = どの形でアガっても、手にあるドラがすべて残る。裏ドラと、これから引く分は数えない */
export type HeldDora = { count: number; isFixed: boolean };

export type Candidate = {
  id: string;
  steps: CandidateSteps;
  /** すべての段階を終えた手のシャンテン。アガリは-1 */
  shanten: number;
  /** 自分でツモってシャンテンが進む牌。テンパイなら待ち */
  ukeire: UkeireResult;
  /** 鳴きの判断でだけ埋める */
  callable: Callable[];
  value: ValueRange;
  /** この手にあるドラと赤ドラ。リーチやツモだけでアガる形に残らないならnull */
  dora: HeldDora | null;
  /** テンパイのときだけ。リーチとダマを区別して計算する */
  waits: WaitValue[];
  isFuriten: boolean;
  /** リーチ者ごとに一つ。スルーとアガリは空の配列 */
  danger: DangerByOpponent[];
  safeTurns: SafeTurns | null;
  outcomes: ScoreOutcome[];
  plan: Plan;
  forecast: Forecast;
  reasons: Reason[];
  /** ヒント用。この牌だけを見て言える事実。順位、方針、ほかの候補との比較は入らない */
  hintReasons: Reason[];
};

/** 文にする理由。sideは、この候補に有利か不利か */
export type Reason = ReasonBody & {
  side: "pro" | "con";
  level: "summary" | "detail";
  /** 大きいものから見せる */
  weight: number;
  basis: "calculated" | "estimated";
  evidence: TileRef[];
};

/** meldsは、リーチしていない人が鳴いた回数。リーチ者は0 */
export type PlayerSafety = { player: PlayerIndex; label: SafetyLabel; melds: number };

/** 鳴くと変わるもの。[鳴かないとき, 鳴くとき]の順 */
export type CallComparison = {
  shanten: [pass: number, call: number];
  /** sure = どうアガっても役がある、some = 待ちによって違う、tsumoOnly = ツモのときだけ、none = 役が見えない */
  yaku: "sure" | "some" | "tsumoOnly" | "none";
  /** 鳴くと確定する役。鳴く前からあったものは除く */
  gained: YakuId[];
  /** 最も高いロン。どちらも最後まで展開していて、鳴くと1000点以上安くなるときだけ */
  points: [pass: number, call: number] | null;
  /** 危険の小さい牌でしのげる巡数。リーチ者がいて、鳴くと数巡しか残らないときだけ */
  safeTurns: [pass: number, call: number] | null;
  losesRiichi: boolean;
};

export type ReasonBody =
  // 速さ
  | { code: "UKEIRE"; shanten: number; kinds: TileKind[]; count: number }
  | { code: "UKEIRE_LESS"; count: number; kinds: number; bestCount: number; bestTile: TileFace }
  | { code: "UKEIRE_MORE"; count: number; kinds: number; bestCount: number; bestTile: TileFace }
  | { code: "SHANTEN_KEPT"; shanten: number }
  | { code: "SHANTEN_BACK"; from: number; to: number }
  | { code: "SHANTEN_ADVANCED"; from: number; to: number }
  | { code: "FAR_FROM_WIN"; shanten: number }
  // 待ちと打点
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
  | { code: "FURITEN"; kinds: TileKind[]; /** missed = リーチ中にロンを見逃した、untilDraw = 見逃したあと次のツモまで */ by: "river" | "missed" | "untilDraw" }
  // 切る牌が手にしていること
  | { code: "DORA_LOST"; tile: TileFace; han: number }
  | { code: "SHAPE_BROKEN"; shape: "pair" | "triplet" | "run" | "ryanmen" | "kanchan" | "penchan"; tiles: TileFace[] }
  | { code: "ISOLATED"; tile: TileFace }
  | { code: "TILE_USEFUL"; tile: TileFace; use: "connect" | "yakuhai" | "dora" }
  | { code: "SAFE_TILE_LATER"; tile: TileFace; discarded: number }
  /** この牌があるから受け入れられた有効牌(テンパイなら待ち) */
  | { code: "UKEIRE_LOST"; kinds: TileKind[]; count: number; isWait: boolean }
  /** シャンテンを戻すか形を崩す1位が、それでも良い理由。againstは、そうしない候補のうち最も良いもの */
  | { code: "WORTH_COST"; by: "width"; count: number; against: string; otherCount: number }
  | { code: "WORTH_COST"; by: "value"; max: number; against: string; otherMax: number }
  /** もっと広がるツモが多い */
  | { code: "WORTH_COST"; by: "growth"; count: number; against: string; otherCount: number }
  /** シャンテンを保つには、どれかの形を崩すしかない */
  | { code: "WORTH_COST"; by: "unavoidable" }
  | { code: "ALMOST_EQUAL"; bestTile: TileFace }
  // 安全
  | { code: "GENBUTSU"; tile: TileFace; player: PlayerIndex }
  | { code: "SUJI"; tile: TileFace; player: PlayerIndex; by: TileKind[]; blocked: TileKind[][]; remaining: DangerShape[]; combinations: number }
  | { code: "KABE"; tile: TileFace; player: PlayerIndex; wall: TileKind[]; blocked: TileKind[][]; remaining: DangerShape[]; combinations: number }
  | { code: "KATASUJI"; tile: TileFace; player: PlayerIndex; by: TileKind; blocked: TileKind[][]; remaining: DangerShape[]; combinations: number }
  | { code: "MUSUJI"; tile: TileFace; player: PlayerIndex; missing: TileKind[]; remaining: DangerShape[]; combinations: number }
  | { code: "HONOR_DANGER"; tile: TileFace; player: PlayerIndex; remaining: DangerShape[]; combinations: number }
  /** リーチしていないが、何度も鳴いてテンパイに見える人に放銃する確率が高い。suit = 鳴いたメンツが全部この牌と同じ色、dora = この牌がドラ */
  | { code: "OPEN_HAND_DANGER"; tile: TileFace; player: PlayerIndex; melds: number; cause: "suit" | "dora" | null }
  /** 警戒する相手が2人以上いて、この牌が少なくとも1人には現物 */
  | { code: "SAFETY_BY_PLAYER"; tile: TileFace; labels: PlayerSafety[] }
  | { code: "SAFE_TURNS"; tile: TileFace; copies: number; turns: number }
  // 点数状況
  | { code: "WIN_ENDS_FIRST"; points: number }
  | { code: "WIN_PLACE"; method: "ron" | "tsumo"; from: PlayerIndex[]; points: number; score: number; place: Place; gapToFirst: number }
  | { code: "DEAL_IN_PLACE"; player: PlayerIndex; points: number; score: number; place: Place }
  | { code: "REVERSAL_EASIER"; rival: PlayerIndex; ron: [from: number, to: number]; direct: [from: number, to: number] }
  // 鳴き
  | { code: "YAKU_CONFIRMED"; yaku: YakuId[] }
  /** 鳴く前からあった役がそのまま残る */
  | { code: "YAKU_KEPT"; yaku: YakuId[]; type: "pon" | "chi"; tile: TileFace }
  | { code: "CALL_NO_YAKU" }
  | { code: "DRAW_TENPAI" }
  | { code: "CALL_YAKU_UNSURE"; /** 三暗刻のように、ツモのときだけ役が付く */ isTsumoOnly: boolean }
  /** 鳴くときと鳴かないときで何が分かれるか。スルーでは、最も良い鳴きと比べる */
  | ({ code: "CALL_COMPARED"; /** この候補が有利または不利な理由が、どちらの面か */ lead: "gain" | "cost" } & CallComparison)
  | { code: "CALLED_TILE_LEFT"; kind: TileKind; count: number }
  // アガリ
  | { code: "WIN_NOW"; points: number };

export type ReasonCode = ReasonBody["code"];

export type Rank = {
  /** 1から。同じ数は同順位で、次のまとまりはすぐ次の番号になる */
  rank: number;
  candidateId: string;
  headline: Reason;
};

/** その着順以上で対局を終えるのに必要な、最小のアガリ。届かなければpointsはnull */
export type PlaceRoute = {
  method: "ron" | "tsumo";
  from: PlayerIndex | null;
  /** ロンはアガリの点数、ツモは合計 */
  points: number | null;
  /** ツモの支払い。ロンならnull */
  payment: { fromDealer: number | null; fromNonDealer: number } | null;
};
export type PlaceRequirement = { place: Place; routes: PlaceRoute[]; isRealistic: boolean };

export type Goal =
  | {
      kind: "final";
      currentPlace: Place;
      target: Place;
      /** any = どのアガリでもよい、realistic = 自分の手で届く、far = 今の手の打点では届きにくい */
      reach: "any" | "realistic" | "far";
      /** 最も安いアガリだとどうなるか。stays = 今の着順で終わる、continues = 対局が続く、null = 相手やアガり方によって違う */
      cheapWin: "stays" | "continues" | null;
      /** トップから、今より一つ上の着順まで(トップならトップだけ)。そのアガリで対局が終わるものだけを数える */
      requirements: PlaceRequirement[];
    }
  | { kind: "early"; currentPlace: Place; toFirst: number; toFourth: number };

/** 一つだけ変えて評価し直したとき、1位が実際に変わった条件 */
export type FlipCondition = {
  condition:
    | { code: "STYLE"; axis: keyof Style; level: Level }
    | { code: "MORE_WAITS"; count: number }
    | { code: "FEWER_WAITS"; count: number }
    | { code: "RIICHI_BY_DEALER"; player: PlayerIndex }
    | { code: "RIICHI_BY_NON_DEALER"; player: PlayerIndex }
    | { code: "EVEN_SCORES_EAST_1" };
  /** そのときの1位 */
  candidateId: string;
};

/** clear = この一手, close = 微差, split = 意見が分かれる */
export type Confidence = "clear" | "close" | "split";

/**
 * 1位と、評価がその次の候補との差。same = 同じ1位, slight = 順位は分けるが差は小さい, clear = はっきりしている。
 * onlySafety = 速さも打点も同じで、この打牌の放銃率だけが違う
 */
export type Lead = { rivalId: string; size: "same" | "slight" | "clear"; onlySafety: boolean };

/** bestは推奨そのもの。sameからbadへ、推奨との差が大きくなる */
export type Grade = "best" | "same" | "near" | "weaker" | "bad";
/** 安全と言える根拠。river = 本人の捨て牌, passed = リーチの後に通った牌, seen = 残りが少ない, other = 言葉にできる根拠がない */
export type SafetyBasis = "river" | "passed" | "suji" | "kabe" | "seen" | "other";

/** アガったときの平均の点数 */
export type PointsGap = { points: number; own: number; other: number };

/** 二つの候補を比べて、一方が失うもの。相手から見れば、そのまま得るものになる */
export type Point =
  // 速さ
  | { code: "SHANTEN"; from: number; to: number; broken: { shape: "pair" | "triplet" | "run" | "ryanmen" | "kanchan" | "penchan"; tiles: TileFace[] } | null }
  /** ownとotherは、失う側と比べた側の枚数 */
  | { code: "WIDTH"; count: number; own: number; other: number; kinds: TileKind[]; shanten: number }
  | { code: "WAITS"; count: number; kinds: TileKind[] }
  | { code: "LATER_WAITS" }
  /** 局の終わりまでにアガる確率 */
  | { code: "WIN"; own: number; other: number }
  | { code: "MISS_WIN"; points: number }
  /** アガると、その着順のまま対局が終わる */
  | { code: "ENDS_GAME"; place: Place }
  /** 鳴いてもシャンテンが進まない */
  | { code: "NOT_CLOSER"; shanten: number }
  /** ratioは、和了率が相手の何倍になるか。ロンできないことだけを言わず、その結果まで伝えるため */
  | { code: "FURITEN"; ratio: number }
  | { code: "NO_YAKU"; ratio: number }
  | { code: "YAKUHAI_PAIR"; tile: TileFace }
  // 打点
  | ({ code: "DORA"; tile: TileFace } & PointsGap)
  | ({ code: "YAKU"; id: YakuId; isOnly: boolean } & PointsGap)
  | ({ code: "POINTS"; by: "dama" | "call" | "shape" } & PointsGap)
  // 安全
  | {
      code: "SAFETY"; risky: TileFace; /** 何も切らない候補ならnull */ safer: TileFace | null;
      /** 差が最も大きい相手と、その人に安全なほうが通ると言える根拠 */
      player: PlayerIndex; isRiichi: boolean; melds: number; basis: SafetyBasis;
      isSmall: boolean;
      /** 危ないほうの牌で、この打牌で放銃する確率 */
      chance: number;
      /** 根拠の牌。相手のリーチ宣言牌や鳴いた牌も入る */
      evidence: TileRef[];
    }
  | { code: "SAFE_TURNS"; tile: TileFace | null }
  // そのほか
  | { code: "KEEP"; tile: TileFace; use: "yakuhai" | "safe" | "dora" }
  /** hasRiichi = もうリーチした人がいる */
  | { code: "LOCKED"; hasRiichi: boolean }
  /** 目立つ差はないが、合わせると劣る */
  | { code: "OVERALL" }
  /** leadは、すぐ下の人との今の点差 */
  | { code: "STICK_PLACE"; place: Place; lead: number };

export type Opinion = {
  candidateId: string;
  /** 比べた相手。推奨そのものならnull */
  againstId: string | null;
  grade: Grade;
  /** 大きいものから。比べた相手より劣る点と、優る点 */
  losses: Point[];
  gains: Point[];
  evidence: TileRef[];
};

/** 解説で比べる数。dealInは、この牌での放銃。topは1位の確率 */
export type Metric = "win" | "points" | "dealIn" | "ukeire" | "top";

/** 狙える役と、その役でアガる確率、そのときの期待点。いつも一緒に付く役は一つにまとめる。doraは、ほかに役がない行だけ */
export type Aim = { ids: AimId[]; win: number; points: number; dora: HeldDora | null };

/** balance = 推奨, highPoints = 現実的な範囲で最も高い役, highChance = アガリ確率が最も高い牌 */
export type PickLabel = "balance" | "highPoints" | "highChance";
export type Choice = { candidateId: Candidate["id"]; labels: PickLabel[]; aims: Aim[] };

/** 数が開いた原因。劣るほうの候補について言う */
export type Cause =
  /** isLost = もう狙えない。そうでなければ付きにくくなるだけ */
  | { code: "YAKU"; id: YakuId; isLost: boolean }
  /** 推奨なら切る、その役に使えない牌が残る */
  | { code: "LEFT"; id: YakuId; tile: TileFace }
  | { code: "DORA"; tile: TileFace }
  | { code: "BROKEN"; shape: "pair" | "triplet" | "run" | "ryanmen" | "kanchan" | "penchan"; tiles: TileFace[] }
  /** 受け入れられなくなる牌 */
  | { code: "TILES"; kinds: TileKind[] }
  | { code: "FURITEN" }
  /** テンパイでも、待ちの牌がもう見えている */
  | { code: "NO_WAITS" }
  | { code: "NO_YAKU" }
  | { code: "LATER_WAITS" }
  /** 受け入れの枚数、テンパイまでの近さで、比べた候補に劣る量 */
  | { code: "FEWER" | "FARTHER"; count: number }
  /** テンパイには近いが、受け入れがわずかしかない */
  | { code: "NARROW"; count: number }
  /** 鳴くと、アガれる役がほとんど残らない */
  | { code: "NO_OPEN_YAKU" }
  | { code: "PON"; tile: TileFace }
  /** holdsは、まだ当たりうる両面の持ち方。なければshapesに残っている待ちの形を、clearedに両面が消えた理由を入れる。safe = 反対側の待ちがその人に安全、gone = 両面に要る牌がもう全部見えている */
  | { code: "THREAT"; player: PlayerIndex; isRiichi: boolean; melds: number; tile: TileFace; holds: TileKind[][]; shapes: Pick<DangerShape, "shape" | "holds">[]; cleared: { safe: TileKind[]; gone: TileKind[] } | null }
  | { code: "NO_RIICHI" }
  /** 手が進まない。鳴いても進まない鳴きと、進む鳴きを見送るときの両方 */
  | { code: "STAYS"; shanten: number }
  /** ほかの人がもうリーチしているときだけ */
  | { code: "LOCKED" }
  | { code: "STICK_PLACE"; place: Place }
  | { code: "ENDS_GAME"; place: Place }
  | { code: "MISS_WIN"; points: number };

/** 「だから推奨」の一文。moreは、比べた候補のほうが上の数 */
export type Closing =
  | { code: "ALIKE"; more: Metric | null }
  | { code: "TRADE"; more: Metric }
  /** 1位の確率だけなら、比べた候補のほうが高い */
  | { code: "ALL_PLACES" }
  | { code: "SAME_WAITS"; count: number }
  /** isOtherは、危険な牌を切るほうの手の遠さを言うとき。drawsは、残りのツモが少なくてアガるのが難しいときだけ */
  | { code: "FAR"; shanten: number; isOther: boolean; draws: number | null };

/** 推奨と比べる候補。ukeire = 普通ならこれを切る, next = 推奨が普通の切り方なので、次によい牌, ほかは、もう一方の行動 */
export type Rival = {
  candidateId: Candidate["id"];
  by: "ukeire" | "next" | "riichi" | "win" | "call" | "pass";
  /** 最も大きく開いた数。ownが推奨の値 */
  gap: { metric: Metric; own: number; other: number } | null;
  cause: Cause | null;
  closing: Closing | null;
  evidence: TileRef[];
};

/** topOnly = 1位の確率だけなら推奨より高いが、下の着順まで合わせると劣る */
export type Verdict = "pick" | "alike" | "topOnly" | "loss";
export type Review = {
  candidateId: Candidate["id"];
  verdict: Verdict;
  labels: PickLabel[];
  /** 推奨よりテンパイまで何枚多く要るか */
  farther: number;
  /** causeが開いた数。行動そのものの代償ならnull */
  metric: Metric | null;
  cause: Cause | null;
  /** 画面に出る数が推奨と違うもの */
  changes: { metric: Metric; isMore: boolean; isBetter: boolean }[];
  evidence: TileRef[];
};

/** 解説の骨組み。文はexplainが作る */
/** 推奨が、一枚だけの字牌を切ること。seenは、ほかに見えている枚数。seatとroundは、自分の風、場の風として役になるか */
export type LoneHonor = { tile: TileFace; seen: number; isWind: boolean; isSeat: boolean; isRound: boolean; evidence: TileRef[] };

export type Brief = {
  /** 推奨した候補 */
  candidateId: Candidate["id"];
  isFold: boolean;
  aim: YakuId[];
  /** 推奨を先頭に、性格の違う候補。分かれなければ推奨だけ、比べるほどアガれない手なら空 */
  picks: Choice[];
  loneHonor: LoneHonor | null;
  /** 迷う相手がいなければnull */
  rival: Rival | null;
  /** 今アガる。fromからtoへ着順が動く */
  win: { points: number; from: Place; to: Place; endsGame: boolean } | null;
  /** 推奨のほかの、すべての候補 */
  reviews: Record<Candidate["id"], Review>;
};

/** カンは評価の計算に入っていない。見えている牌から数えられる、手の進み具合の前後だけを比べる */
export type Kan = {
  action: Extract<Action, { type: "ankan" | "kakan" | "minkan" }>;
  before: Pick<Candidate, "shanten" | "ukeire">;
  after: Pick<Candidate, "shanten" | "ukeire">;
  /** 門前が崩れて、リーチできなくなる */
  losesRiichi: boolean;
};

export type Limit =
  | { code: "OUTLINE_VALUE" } // シャンテンが遠く、打点を見積もった
  | { code: "CALL_RANKING_PROVISIONAL" };

export type Advice = {
  decisionId: number;
  /** turn = 自分の打牌の番、call = ほかの人の牌への応答 */
  kind: "turn" | "call";
  me: PlayerIndex;
  dealer: PlayerIndex;
  /** 0 = 東、1 = 南。自風と場の風の名前に使う */
  roundWind: 0 | 1;
  goal: Goal;
  candidates: Candidate[];
  /** 順位の順。すべての候補が入る */
  ranking: Rank[];
  flips: FlipCondition[];
  /** 今の局面の予測。1位の行動を取ったときの値 */
  forecast: Forecast;
  /** 打ち方の設定が標準のときの1位。今の1位と同じならnull */
  standardTop: string | null;
  discardConfidence: Confidence;
  /** 候補が一つだけならnull */
  lead: Lead | null;
  planConfidence: Confidence;
  brief: Brief;
  /** 候補id → 推奨と比べてどうか。すべての候補が入る */
  opinions: Record<string, Opinion>;
  limits: Limit[];
  /** 順位の定数が、人が決めた暫定値か */
  isProvisional: boolean;
  /** 候補にも順位にも入れない合法な行動(カン、九種九牌) */
  unrated: Action[];
  kans: Kan[];
  wallCount: number;
};

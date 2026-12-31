// docs/core-contract.md の1〜5章の型。形式を変えるときは先に文書を直す。

/** "1m".."9m" "1p".."9p" "1s".."9s" "1z".."7z"(東南西北白發中)。赤5は "0m" "0p" "0s" */
export type TileFace = string;
/** 0..33 = 1m..9m, 1p..9p, 1s..9s, 1z..7z。赤5は通常の5と同じ値 */
export type TileKind = number;
/** 東1局の席番号。局が変わってもそのまま。0 = 東1局の親 */
export type PlayerIndex = 0 | 1 | 2 | 3;
/** 0=東 1=南 2=西 3=北 */
export type Wind = 0 | 1 | 2 | 3;

export type Meld = {
  type: "chi" | "pon" | "minkan" | "kakan" | "ankan";
  tiles: TileFace[];              // 3枚か4枚
  calledTile: TileFace | null;    // ankanはnull。kakanは元のポンの牌
  from: PlayerIndex | null;       // ankanはnull。kakanは元のポンの相手
  seq: number | null;             // kakanのみ: 加えた行動の公開順番(4章)
};
export type Hand = { concealed: TileFace[]; melds: Meld[] }

export type RoundSetup = {
  wall: TileFace[];               // ちょうど136枚
  roundWind: 0 | 1;               // 東場、南場(延長)
  roundNumber: 1 | 2 | 3 | 4;     // 親 = roundNumber - 1
  honba: number;
  deposits: number;               // 供託リーチ棒の本数
  scores: [number, number, number, number]; // PlayerIndex順
};

export type Action =
  | { type: "discard"; tile: TileFace; tsumogiri: boolean; riichi: boolean }
  | { type: "tsumo" }
  | { type: "ankan"; kind: TileKind }
  | { type: "kakan"; tile: TileFace }
  | { type: "kyuushu" }
  | { type: "ron" }
  | { type: "pon"; use: [TileFace, TileFace] }   // 自分の手から出す2枚
  | { type: "chi"; use: [TileFace, TileFace] }
  | { type: "minkan" }
  | { type: "pass" };
export type PendingDecision = { player: PlayerIndex; legal: Action[] }

export type RiverTile = {
  tile: TileFace;
  seq: number;                    // 公開順番
  tsumogiri: boolean;
  riichi: boolean;                // リーチ宣言牌
  calledBy: PlayerIndex | null;   // 鳴いた人。牌は一覧に残す
};
export type PublicPlayer = {
  river: RiverTile[];
  melds: Meld[];
  riichi: { status: "none" | "declared" | "accepted"; double: boolean; ippatsu: boolean };
};
export type Level = "low" | "mid" | "high";
export type CpuStyle = { firstPlaceDrive: Level; bigLossAversion: Level; calling: Level; handValue: Level }

export type PlayerView = {
  ruleset: "tenhou-dan-east";
  decisionId: number | null;
  me: PlayerIndex;
  roundWind: 0 | 1; roundNumber: 1 | 2 | 3 | 4; dealer: PlayerIndex;
  honba: number; deposits: number; scores: [number, number, number, number];
  wallCount: number; doraIndicators: TileFace[];
  hand: Hand;                     // drawnは含まない
  drawn: { tile: TileFace; from: "wall" | "rinshan" } | null;
  players: [PublicPlayer, PublicPlayer, PublicPlayer, PublicPlayer]; // PlayerIndex順
  furiten: { discard: boolean; temporary: boolean; riichi: boolean };
  respondingTo: { from: PlayerIndex; tile: TileFace; kind: "discard" | "kakan"; seq: number } | null;
  legalActions: Action[];         // 自分が決める番でなければ空配列
  opponentStyles: (CpuStyle | "hidden" | null)[]; // PlayerIndex順。null = 該当なし
};

export type ShantenResult = { min: number; standard: number; chiitoi: number | null; kokushi: number | null }
export type UkeireResult = { shanten: number; tiles: { kind: TileKind; count: number }[]; total: number }

export type WinContext = {
  method: "tsumo" | "ron";
  seatWind: Wind; roundWind: 0 | 1;
  riichi: "none" | "riichi" | "double"; ippatsu: boolean;
  rinshan: boolean; chankan: boolean;
  lastTile: boolean;              // 海底、河底
  firstTurn: boolean;             // 天和、地和の条件
  doraIndicators: TileFace[]; uraIndicators: TileFace[];
};
export type FuId = "base" | "menzenRon" | "tsumo" | "openPinfuRon" | "chiitoi"
  | "pair" | "wait" | "minko" | "anko" | "minkan" | "ankan";
export type FuItem = { id: FuId; fu: number; kind: TileKind | null } // kind: 雀頭、刻子、槓子の牌
export type Limit = "mangan" | "haneman" | "baiman" | "sanbaiman" | "yakuman";
export type WinValue = {
  ok: true;
  yaku: { id: YakuId; han: number }[];   // 役満ならhanは0
  dora: { dora: number; red: number; ura: number };
  han: number;                           // 役 + ドラ。役満なら0
  yakuman: number;                       // 役満の倍数。なければ0
  fu: number; fuItems: FuItem[];         // 役満なら0と空配列
  limit: Limit | null;                   // 13翻以上は "yakuman"
  points: { ron: number } | { fromDealer: number | null; fromNonDealer: number };
};
export type NoWin = { ok: false; reason: "notComplete" | "noYaku" }
export type WaitValue = {
  tile: TileFace; count: number;         // 通常の5と赤5は別に出す
  ron: WinValue | NoWin; tsumo: WinValue | NoWin;
};

export type YakuId =
  | "riichi" | "doubleRiichi" | "ippatsu" | "menzenTsumo" | "pinfu" | "tanyao" | "iipeikou"
  | "yakuhaiSeat" | "yakuhaiRound" | "yakuhaiHaku" | "yakuhaiHatsu" | "yakuhaiChun"
  | "rinshan" | "chankan" | "haitei" | "houtei"
  | "chanta" | "ittsuu" | "sanshokuDoujun" | "sanshokuDoukou" | "sankantsu" | "toitoi"
  | "sanankou" | "shousangen" | "honroutou" | "chiitoitsu"
  | "junchan" | "honitsu" | "ryanpeikou" | "chinitsu"
  | "tenhou" | "chiihou" | "daisangen" | "suuankou" | "suuankouTanki" | "tsuuiisou"
  | "ryuuiisou" | "chinroutou" | "kokushi" | "kokushi13" | "daisuushi" | "shousuushi"
  | "suukantsu" | "chuuren" | "chuuren9";

export type WinRecord = {
  winner: PlayerIndex; from: PlayerIndex | null;  // null = ツモ
  tile: TileFace; hand: Hand;                     // 和了牌を除いた手
  value: WinValue;
  uraIndicators: TileFace[];                      // リーチのときのみ、他は空配列
  pao: PlayerIndex | null;
  payments: [number, number, number, number];     // この和了の増減。本場と供託込み
};
export type RoundResult = {
  outcome:
    | { type: "win"; wins: WinRecord[] }          // 放銃者の次の番から近い順
    | { type: "exhaustive"; tenpai: boolean[]; nagashi: PlayerIndex[] }
    | { type: "abort"; reason: "kyuushu" | "suuchaRiichi" | "sanchahou" | "suukansanra" | "suufonrenda" };
  deltas: [number, number, number, number];       // 局開始時の点数との差。出したリーチ棒込み
  scores: [number, number, number, number];
  deposits: number;                               // 次の局に持ち越す供託
  dealerContinues: boolean;
  nextHonba: number;
};

export type CoreApi<RoundState, CoreEvent> = {
  createRound(setup: RoundSetup): { state: RoundState; events: CoreEvent[] };
  pendingDecisions(state: RoundState): PendingDecision[];
  applyAction(state: RoundState, player: PlayerIndex, action: Action): { state: RoundState; events: CoreEvent[] };
  replay(events: CoreEvent[]): RoundState;
  resultOf(state: RoundState): RoundResult | null;
  viewFor(state: RoundState, player: PlayerIndex, opponentStyles?: (CpuStyle | "hidden" | null)[]): PlayerView;
  /** テスト専用: 手、副露、河、牌山、王牌の全実物。鳴かれた牌は副露でのみ数える */
  auditTiles(state: RoundState): TileFace[];

  shanten(hand: Hand): ShantenResult;
  ukeire(hand: Hand, visible: number[]): UkeireResult;
  waits(hand: Hand): TileKind[];
  evaluateWin(hand: Hand, tile: TileFace, ctx: WinContext): WinValue | NoWin;
  waitValues(hand: Hand, visibleFaces: TileFace[], ctx: WinContext): WaitValue[];

  simpleCpu(view: PlayerView): Action;
};

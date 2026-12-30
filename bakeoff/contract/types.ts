// docs/core-contract.md 1~5장의 타입. 형식을 바꾸려면 문서를 먼저 고친다.

/** "1m".."9m" "1p".."9p" "1s".."9s" "1z".."7z"(동남서북백발중). 적5는 "0m" "0p" "0s" */
export type TileFace = string;
/** 0..33 = 1m..9m, 1p..9p, 1s..9s, 1z..7z. 적5는 보통 5와 같은 값 */
export type TileKind = number;
/** 동1국의 자리 번호. 국이 바뀌어도 그대로다. 0 = 동1국의 친 */
export type PlayerIndex = 0 | 1 | 2 | 3;
/** 0=동 1=남 2=서 3=북 */
export type Wind = 0 | 1 | 2 | 3;

export type Meld = {
  type: "chi" | "pon" | "minkan" | "kakan" | "ankan";
  tiles: TileFace[];              // 3장 또는 4장
  calledTile: TileFace | null;    // ankan은 null. kakan은 원래 퐁한 패
  from: PlayerIndex | null;       // ankan은 null. kakan은 원래 퐁한 상대
  seq: number | null;             // kakan만: 더한 행동의 공개 순번(4장)
};
export type Hand = { concealed: TileFace[]; melds: Meld[] }

export type RoundSetup = {
  wall: TileFace[];               // 정확히 136장
  roundWind: 0 | 1;               // 동장, 남장(연장)
  roundNumber: 1 | 2 | 3 | 4;     // 친 = roundNumber - 1
  honba: number;
  deposits: number;               // 공탁 리치봉 개수
  scores: [number, number, number, number]; // PlayerIndex 순
};

export type Action =
  | { type: "discard"; tile: TileFace; tsumogiri: boolean; riichi: boolean }
  | { type: "tsumo" }
  | { type: "ankan"; kind: TileKind }
  | { type: "kakan"; tile: TileFace }
  | { type: "kyuushu" }
  | { type: "ron" }
  | { type: "pon"; use: [TileFace, TileFace] }   // 내 손에서 내는 2장
  | { type: "chi"; use: [TileFace, TileFace] }
  | { type: "minkan" }
  | { type: "pass" };
export type PendingDecision = { player: PlayerIndex; legal: Action[] }

export type RiverTile = {
  tile: TileFace;
  seq: number;                    // 공개 순번
  tsumogiri: boolean;
  riichi: boolean;                // 리치 선언패
  calledBy: PlayerIndex | null;   // 울어 간 사람. 패는 목록에 남긴다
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
  hand: Hand;                     // drawn을 포함하지 않는다
  drawn: { tile: TileFace; from: "wall" | "rinshan" } | null;
  players: [PublicPlayer, PublicPlayer, PublicPlayer, PublicPlayer]; // PlayerIndex 순
  furiten: { discard: boolean; temporary: boolean; riichi: boolean };
  respondingTo: { from: PlayerIndex; tile: TileFace; kind: "discard" | "kakan"; seq: number } | null;
  legalActions: Action[];         // 내가 결정할 때가 아니면 빈 배열
  opponentStyles: (CpuStyle | "hidden" | null)[]; // PlayerIndex 순. null = 해당 없음
};

export type ShantenResult = { min: number; standard: number; chiitoi: number | null; kokushi: number | null }
export type UkeireResult = { shanten: number; tiles: { kind: TileKind; count: number }[]; total: number }

export type WinContext = {
  method: "tsumo" | "ron";
  seatWind: Wind; roundWind: 0 | 1;
  riichi: "none" | "riichi" | "double"; ippatsu: boolean;
  rinshan: boolean; chankan: boolean;
  lastTile: boolean;              // 해저, 하저
  firstTurn: boolean;             // 천화, 지화 조건
  doraIndicators: TileFace[]; uraIndicators: TileFace[];
};
export type FuId = "base" | "menzenRon" | "tsumo" | "openPinfuRon" | "chiitoi"
  | "pair" | "wait" | "minko" | "anko" | "minkan" | "ankan";
export type FuItem = { id: FuId; fu: number; kind: TileKind | null } // kind: 머리, 커쯔, 깡쯔의 패
export type Limit = "mangan" | "haneman" | "baiman" | "sanbaiman" | "yakuman";
export type WinValue = {
  ok: true;
  yaku: { id: YakuId; han: number }[];   // 역만이면 han은 0
  dora: { dora: number; red: number; ura: number };
  han: number;                           // 역 + 도라. 역만이면 0
  yakuman: number;                       // 역만 배수. 없으면 0
  fu: number; fuItems: FuItem[];         // 역만이면 0과 빈 배열
  limit: Limit | null;                   // 13판 이상은 "yakuman"
  points: { ron: number } | { fromDealer: number | null; fromNonDealer: number };
};
export type NoWin = { ok: false; reason: "notComplete" | "noYaku" }
export type WaitValue = {
  tile: TileFace; count: number;         // 보통 5와 적5는 따로 낸다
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
  winner: PlayerIndex; from: PlayerIndex | null;  // null = 쯔모
  tile: TileFace; hand: Hand;                     // 화료패를 뺀 손
  value: WinValue;
  uraIndicators: TileFace[];                      // 리치일 때만, 아니면 빈 배열
  pao: PlayerIndex | null;
  payments: [number, number, number, number];     // 이 화료의 증감. 본장과 공탁 포함
};
export type RoundResult = {
  outcome:
    | { type: "win"; wins: WinRecord[] }          // 방총자의 다음 차례부터 가까운 순
    | { type: "exhaustive"; tenpai: boolean[]; nagashi: PlayerIndex[] }
    | { type: "abort"; reason: "kyuushu" | "suuchaRiichi" | "sanchahou" | "suukansanra" | "suufonrenda" };
  deltas: [number, number, number, number];       // 국 시작 점수와의 차. 낸 리치봉 포함
  scores: [number, number, number, number];
  deposits: number;                               // 다음 국으로 넘어갈 공탁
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
  /** 테스트 전용: 손, 후로, 강, 패산, 왕패의 모든 실물. 울려 나간 패는 후로에서만 센다 */
  auditTiles(state: RoundState): TileFace[];

  shanten(hand: Hand): ShantenResult;
  ukeire(hand: Hand, visible: number[]): UkeireResult;
  waits(hand: Hand): TileKind[];
  evaluateWin(hand: Hand, tile: TileFace, ctx: WinContext): WinValue | NoWin;
  waitValues(hand: Hand, visibleFaces: TileFace[], ctx: WinContext): WaitValue[];

  simpleCpu(view: PlayerView): Action;
};

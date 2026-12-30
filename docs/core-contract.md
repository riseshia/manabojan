# 프로토타입 코어 계약

Claude와 codex가 같은 코어를 독립 구현하고 같은 하네스로 비교하기 위한 문서다. 룰의 정본은 `docs/plan.md` 2장이고, 이 문서는 **바깥에서 보이는 형식**의 정본이다.

- **고정**: 1~5장의 타입, 함수 이름, 입출력, 값의 의미. 바꾸려면 이 문서를 먼저 고친다.
- **자유**: 내부 상태, 이벤트의 모양, 알고리즘, 파일 구성.
- **범위**: 한 국. 여러 국을 잇는 진행(남입, 토비, 종료 판정)은 알파에서 정한다.

구현은 1~5장의 타입을 그대로 옮긴 공용 타입 파일을 import한다. 타입 파일과 하네스는 두 구현 바깥에 둔다.

## 1. 패와 손

```ts
/** "1m".."9m" "1p".."9p" "1s".."9s" "1z".."7z"(동남서북백발중). 적5는 "0m" "0p" "0s" */
type TileFace = string;
/** 0..33 = 1m..9m, 1p..9p, 1s..9s, 1z..7z. 적5는 보통 5와 같은 값 */
type TileKind = number;
/** 동1국의 자리 번호. 국이 바뀌어도 그대로다. 0 = 동1국의 친 */
type PlayerIndex = 0 | 1 | 2 | 3;
/** 0=동 1=남 2=서 3=북 */
type Wind = 0 | 1 | 2 | 3;

interface Meld {
  type: "chi" | "pon" | "minkan" | "kakan" | "ankan";
  tiles: TileFace[];              // 3장 또는 4장
  calledTile: TileFace | null;    // ankan은 null. kakan은 원래 퐁한 패
  from: PlayerIndex | null;       // ankan은 null. kakan은 원래 퐁한 상대
  seq: number | null;             // kakan만: 더한 행동의 공개 순번(4장)
}
interface Hand { concealed: TileFace[]; melds: Meld[] }
```

- 순서에 의미가 없는 패 배열은 `TileKind` 순, 같은 종류면 적5를 앞에 두고 정렬한다. `concealed`, `tiles`, `use`에 적용한다.
- 후로 1개는 몇 장이든 손패 3장으로 센다. `concealed.length + 3 × melds.length`가 13이면 쯔모 전, 14면 쯔모 후다. 아래의 "13장", "14장"은 이 수다.
- 실물 패 ID는 바깥으로 내보내지 않는다.

## 2. 국의 입력

```ts
interface RoundSetup {
  wall: TileFace[];               // 정확히 136장
  roundWind: 0 | 1;               // 동장, 남장(연장)
  roundNumber: 1 | 2 | 3 | 4;     // 친 = roundNumber - 1
  honba: number;
  deposits: number;               // 공탁 리치봉 개수
  scores: [number, number, number, number]; // PlayerIndex 순
}
```

패산은 섞인 결과를 그대로 받는다. 코어는 난수를 쓰지 않는다. 패 구성은 종류마다 4장이고 그중 `0m`·`0p`·`0s`가 1장씩이다. `scores`의 합 + `deposits × 1000`은 100000이다. 어기면 예외를 던진다.

| 위치(0부터) | 용도 |
|---|---|
| 0~51 | 배패. 친부터 자리순으로 13장씩(친 0~12, 남가 13~25, 서가 26~38, 북가 39~51) |
| 52~121 | 쯔모 70장. 52부터 차례로. 첫 장은 친의 첫 쯔모 |
| 122~125 | 영상패. 122부터 |
| 126~130 | 도라 표시패. 126이 처음부터 공개, 깡마다 다음 것 |
| 131~135 | 뒷도라 표시패. 126~130과 짝 |

깡 1회마다 쯔모할 수 있는 패가 뒤(121번 위치부터)에서 1장씩 줄어든다. `wallCount = 70 − 일반 쯔모 수 − 깡 수`다.

## 3. 행동

```ts
type Action =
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
interface PendingDecision { player: PlayerIndex; legal: Action[] }
```

- 합법 행동에는 결과가 다른 것을 모두 넣는다: 적5를 쓰는 울기와 안 쓰는 울기, 같은 패의 쯔모기리와 손에서 내기, 리치 여부. 같은 행동을 두 번 넣지 않는다. 배열 순서는 의미가 없다.
- `tsumogiri`는 방금 쯔모한 실물을 낼 때만 `true`다. 울고 나서의 타패는 항상 `false`다.
- 기다릴 결정이 없으면 코어가 다음 쯔모나 유국까지 스스로 진행한다. 반환된 상태는 항상 **누군가의 결정 대기**이거나 **국 종료**다.
- 내 차례의 결정은 선택지가 하나뿐이어도 낸다(리치 뒤 쯔모기리 등). 응답 결정은 `pass` 말고 할 일이 있는 사람에게만 낸다.

### 응답

타패와 가깡 뒤에는 응답할 수 있는 **모든 사람의 결정을 동시에** 낸다. 한 명씩 받아 두었다가 전원이 응답하면 해결한다.

1. `ron`이 3명이면 삼가화로 유국, 1~2명이면 모두 화료.
2. 아니면 `pon`/`minkan`, 그다음 `chi`.
3. 전원 `pass`면 가깡은 성립해 영상패 쯔모로, 타패는 다음 사람의 쯔모로 간다.

결과는 **응답을 넣은 순서와 무관**해야 한다. 가깡의 응답은 `ron`(창깡)과 `pass`뿐이고, 안깡에는 응답이 없다. `ron`이 합법인데 다른 응답을 고르면 후리텐이 된다. 역이 없어 `ron`이 합법이 아니어도 화료 모양이 되는 패가 지나가면 동순 후리텐이 된다. 후리텐은 `pass`한 순간이 아니라 전원의 응답이 끝나 **패가 지나간 때** 켜진다. 론이나 삼가화로 국이 끝나면 켜지 않는다.

사깡산료가 걸린 타패(두 명 이상이 합쳐 4깡한 뒤의 첫 타패)는 론이 없으면 유국이므로, 울어도 넘긴 것과 결과가 같다. 그래서 `pon`과 `chi`를 넣지 않는다. 한 타패가 여러 도중유국 조건을 채우면 `reason`은 사풍연타, 사가리치, 사깡산료 순으로 고른다.

## 4. 시야

```ts
interface RiverTile {
  tile: TileFace;
  seq: number;                    // 공개 순번
  tsumogiri: boolean;
  riichi: boolean;                // 리치 선언패
  calledBy: PlayerIndex | null;   // 울어 간 사람. 패는 목록에 남긴다
}
interface PublicPlayer {
  river: RiverTile[];
  melds: Meld[];
  riichi: { status: "none" | "declared" | "accepted"; double: boolean; ippatsu: boolean };
}
type Level = "low" | "mid" | "high";
interface CpuStyle { firstPlaceDrive: Level; bigLossAversion: Level; calling: Level; handValue: Level }

interface PlayerView {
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
}
```

- **공개 순번 `seq`**: 국 안의 모든 타패와 가깡에 0부터 하나씩 매긴다. 리치 뒤 통과한 패를 이 순서로 판정한다.
- **`decisionId`**: 이 국에서 **내가 받은 결정만** 0부터 센 번호다. 결정할 때가 아니면 `null`이다. 전체 이벤트 수를 쓰면 남이 론을 패스했다는 사실이 새어 나간다.
- `declared`는 선언패가 론되는지 확인 중인 상태, `accepted`는 1000점을 낸 상태다. `ippatsu`는 지금 화료하면 일발이 붙는지다.
- 상대의 손패와 쯔모패, 패산, 뒷도라, 남의 응답 가능 여부와 패스 기록은 어떤 필드에도 넣지 않는다.
- **`respondingTo`**는 내가 아직 답하지 않은 응답 결정이 있을 때만 채운다. 결정이 없는 사람에게 보이면 남이 응답할 수 있다는 사실이 새어 나간다. 이때 `respondingTo.tile`은 타패면 상대의 `river`, 가깡이면 상대의 `melds`에 이미 들어 있으므로 보이는 장수를 셀 때 더하지 않는다.
- **가깡**은 선언한 순간 공개된 패다. 창깡 응답 동안에도 후로를 `kakan`(4장, `seq`)으로 보인다. `wallCount`, 일발, 영상패는 창깡이 없었음이 확인된 뒤에 바뀐다. 창깡으로 끝나면 후로는 `kakan`인 채로 두고, `auditTiles`에서도 후로에서만 센다.
- **`furiten`**의 세 값은 서로 독립이다. `discard`는 쯔모패를 뺀 13장의 `waits`로 판정하고, 울고 나서 타패하기 전(14장)에는 대기가 없으므로 `false`다. 리치 후 놓치면 `temporary`와 `riichi`가 함께 켜지고, `temporary`만 다음 내 쯔모 뒤 타패로 꺼진다.
- 숨김 설정인 성향은 `"hidden"`이다. `viewFor`에 성향을 주지 않으면 상대는 모두 `"hidden"`, 내 자리는 `null`이다.

## 5. 계산과 결과

이 함수들은 국의 상태를 받지 않는다. 해설 엔진이 가상의 손으로 부르기 때문이다.

```ts
interface ShantenResult { min: number; standard: number; chiitoi: number | null; kokushi: number | null }
interface UkeireResult { shanten: number; tiles: { kind: TileKind; count: number }[]; total: number }

interface WinContext {
  method: "tsumo" | "ron";
  seatWind: Wind; roundWind: 0 | 1;
  riichi: "none" | "riichi" | "double"; ippatsu: boolean;
  rinshan: boolean; chankan: boolean;
  lastTile: boolean;              // 해저, 하저
  firstTurn: boolean;             // 천화, 지화 조건
  doraIndicators: TileFace[]; uraIndicators: TileFace[];
}
type FuId = "base" | "menzenRon" | "tsumo" | "openPinfuRon" | "chiitoi"
  | "pair" | "wait" | "minko" | "anko" | "minkan" | "ankan";
interface FuItem { id: FuId; fu: number; kind: TileKind | null } // kind: 머리, 커쯔, 깡쯔의 패
type Limit = "mangan" | "haneman" | "baiman" | "sanbaiman" | "yakuman";
interface WinValue {
  ok: true;
  yaku: { id: YakuId; han: number }[];   // 역만이면 han은 0
  dora: { dora: number; red: number; ura: number };
  han: number;                           // 역 + 도라. 역만이면 0
  yakuman: number;                       // 역만 배수. 없으면 0
  fu: number; fuItems: FuItem[];         // 역만이면 0과 빈 배열
  limit: Limit | null;                   // 13판 이상은 "yakuman"
  points: { ron: number } | { fromDealer: number | null; fromNonDealer: number };
}
interface NoWin { ok: false; reason: "notComplete" | "noYaku" }
interface WaitValue {
  tile: TileFace; count: number;         // 보통 5와 적5는 따로 낸다
  ron: WinValue | NoWin; tsumo: WinValue | NoWin;
}

type YakuId =
  | "riichi" | "doubleRiichi" | "ippatsu" | "menzenTsumo" | "pinfu" | "tanyao" | "iipeikou"
  | "yakuhaiSeat" | "yakuhaiRound" | "yakuhaiHaku" | "yakuhaiHatsu" | "yakuhaiChun"
  | "rinshan" | "chankan" | "haitei" | "houtei"
  | "chanta" | "ittsuu" | "sanshokuDoujun" | "sanshokuDoukou" | "sankantsu" | "toitoi"
  | "sanankou" | "shousangen" | "honroutou" | "chiitoitsu"
  | "junchan" | "honitsu" | "ryanpeikou" | "chinitsu"
  | "tenhou" | "chiihou" | "daisangen" | "suuankou" | "suuankouTanki" | "tsuuiisou"
  | "ryuuiisou" | "chinroutou" | "kokushi" | "kokushi13" | "daisuushi" | "shousuushi"
  | "suukantsu" | "chuuren" | "chuuren9";
```

| 함수 | 규칙 |
|---|---|
| `shanten(hand)` | 13장 또는 14장. 화료형 −1, 텐파이 0. 기다리는 패를 내가 다 써서 `waits`가 비어도 모양이 텐파이면 0. 후로가 있으면 치또이와 국사는 `null`. 치또이는 같은 패 4장을 또이쯔 2개로 세지 않는다 |
| `ukeire(hand, visible)` | 13장. `visible[kind]`는 **내 손과 후로를 뺀** 보이는 장수(길이 34). `count = 4 − 내 손과 후로 − visible`. 0장은 넣지 않고 `kind` 순 |
| `waits(hand)` | 13장. 화료 모양이 되는 종류 전부(`kind` 순). 남이 다 버려 남지 않은 종류도 넣고, 그 패 4장을 **`concealed`에** 다 쓴 종류는 뺀다. 리치와 유국의 텐파이는 `waits`가 비어 있지 않은 것이다 |
| `evaluateWin(hand, tile, ctx)` | 13장 + 화료패. 가장 비싼 해석을 고른다. 점수가 같으면 역만 배수, 판, 부가 높은 순. 카조에 역만과 역만이 같은 점수면 역만이다. 모두 같고 `fuItems`만 다르면 어느 해석이든 맞다 |
| `waitValues(hand, visibleFaces, ctx)` | `waits`의 종류마다 론과 쯔모를 평가한다. `visibleFaces`는 **내 손과 후로를 뺀** 보이는 패의 목록. `ctx.method`는 무시한다. 남은 장수가 0인 패는 넣지 않는다. 후리텐은 판단하지 않는다 |

- `points`에는 본장, 공탁, 책임지불을 넣지 않는다. 친의 쯔모는 `fromDealer: null`이다.
- **부 합계**: `fuItems`의 합을 10 단위로 올리면 `fu`다. 예외는 치또이로, `chiitoi` 25 하나뿐이고 올리지 않는다. 핑후 쯔모는 `base` 20만 넣는다. 울어서 부가 붙지 않는 론은 `base` 20 + `openPinfuRon` 10이다. 0부인 항목은 넣지 않는다.
- 역만이면 `dora`도 모두 0이다. 점수에 쓰이지 않는 값을 내역에 보이지 않기 위해서다.
- `yaku`와 `fuItems`의 순서는 의미가 없다.
- 리치가 아니면 `uraIndicators`를 무시한다. 적5는 `red`로 세고, 표시패가 가리키면 `dora`나 `ura`로도 센다.

예: 자, 손 `123m789m123p55z23s`, 리치, 론 `1s`, 도라 없음 → `riichi` 1, `sanshokuDoujun` 2, `chanta` 2, 합계 5판. `fuItems`는 `base` 20, `menzenRon` 10, `pair` 2로 40부. `limit: "mangan"`, `points: { ron: 8000 }`.

### 국의 결과

```ts
interface WinRecord {
  winner: PlayerIndex; from: PlayerIndex | null;  // null = 쯔모
  tile: TileFace; hand: Hand;                     // 화료패를 뺀 손
  value: WinValue;
  uraIndicators: TileFace[];                      // 리치일 때만, 아니면 빈 배열
  pao: PlayerIndex | null;
  payments: [number, number, number, number];     // 이 화료의 증감. 본장과 공탁 포함
}
interface RoundResult {
  outcome:
    | { type: "win"; wins: WinRecord[] }          // 방총자의 다음 차례부터 가까운 순
    | { type: "exhaustive"; tenpai: boolean[]; nagashi: PlayerIndex[] }
    | { type: "abort"; reason: "kyuushu" | "suuchaRiichi" | "sanchahou" | "suukansanra" | "suufonrenda" };
  deltas: [number, number, number, number];       // 국 시작 점수와의 차. 낸 리치봉 포함
  scores: [number, number, number, number];
  deposits: number;                               // 다음 국으로 넘어갈 공탁
  dealerContinues: boolean;
  nextHonba: number;
}
```

- `scores[i] = setup.scores[i] + deltas[i]`이고 `scores`의 합 + `deposits × 1000`은 100000이다.
- **복합 역만의 책임지불**: 책임은 대삼원·대사희 1배분에만 진다. 나머지 배수는 보통 화료처럼 낸다. 본장은 전부 책임자가 낸다. 세 번째 삼원패(네 번째 풍패)를 안깡으로 모았으면 책임자는 없다. 책임자가 방총자여도 `pao`를 채운다.
- 유국만관에서도 `tenpai`를 채우고, 친 연장은 친의 텐파이로 정하며, 공탁은 다음 국으로 넘긴다.
- `nextHonba`는 자만 화료하면 0, 그 밖에는 `honba + 1`이다.

### 내보낼 함수

`RoundState`와 `CoreEvent`는 각 구현이 정하는 불투명한 타입이다.

```ts
interface CoreApi<RoundState, CoreEvent> {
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
}
```

각 구현은 이 객체를 `core`라는 이름으로 내보낸다. 합법이 아닌 행동, 차례가 아닌 사람의 행동, 끝난 국의 행동에는 예외를 던진다.

## 6. 요구사항

형식은 자유지만 아래는 지켜야 한다.

1. **이벤트만으로 복원된다.** `createRound`와 그 뒤 모든 `applyAction`이 낸 이벤트를 이어 `replay`하면 같은 상태가 된다. 국 시작 정보, 쯔모한 패, 깡의 종류와 영상패, 도라 공개, **론을 포함한 모든 패스**, 구종구패가 이벤트에 남아야 한다. 이벤트는 JSON으로 저장했다가 읽어도 같아야 한다.
2. **동기·순수 함수다.** Promise, 시간, 난수, 전역 상태를 쓰지 않고 입력을 바꾸지 않는다.
3. **결정 대기가 상태 안의 데이터다.** 누가 무엇에 응답해야 하는지, 이미 누가 응답했는지가 상태에 있다. 콜백이나 진행 중인 함수 호출에 두지 않는다.
4. **CPU는 첫날부터 `PlayerView`만 받는다.** `simpleCpu`를 포함한 CPU 코드는 상태, 이벤트, `applyAction`을 import하지 않는다. 계산 함수는 써도 된다.
5. `simpleCpu`는 결정적이다. 화료할 수 있으면 화료하고, 그 밖에는 샹텐과 유효패로 고르는 정도면 충분하다. 강함은 비교하지 않는다.
6. 화면, 해설, 저장 코드에 의존하지 않는다.

## 7. 하네스

두 구현에 같은 입력을 넣는다. 패산과 무작위 선택은 하네스가 시드로 만들고, 실패하면 시드와 행동 목록을 남긴다. **무작위 진행**은 `legal`을 JSON 문자열로 정렬한 뒤 시드로 고르는 것이다. 화료도 충분히 나오도록 균등 선택과 화료 우선 선택을 절반씩 쓴다.

| # | 검사 | 합격 기준 |
|---|---|---|
| 1 | **완주**: `simpleCpu` 네 명으로 1만 국, 무작위 진행으로 1만 국 | 예외 0, 모두 종료 |
| 2 | **보존**: 1의 매 행동 뒤 `auditTiles`를 정렬한 것이 패산과 같음. 종료 시 점수와 공탁 합 100000 | 위반 0 |
| 3 | **복원**: 매 결정 지점에서 JSON을 거친 이벤트를 `replay`해 결정, 네 명의 시야, 결과 비교. 무작위 1000국 | 불일치 0 |
| 4 | **순수성**: 입력을 깊게 동결하고 같은 호출을 두 번 비교. 불법 행동은 예외를 던지고 상태는 그대로 | 위반 0 |
| 5 | **응답 순서**: 2명 이상이 응답하는 지점에서 순서를 모두 바꿔 해결 | 결과 불일치 0 |
| 6 | **숨은 정보**: 아래 절차 | 시야 불일치 0 |
| 7 | **계산 대조**: `majiang-core`와 샹텐 10만 손, 화료 10만 건(후로·깡·역만 포함) | 설명되지 않은 차이 0 |
| 8 | **내역 정합성**: 7의 화료에서 `fuItems` 합 → `fu`, 판 합계, 점수표 일치 | 위반 0 |
| 9 | **룰 사례**: 아래 목록 | 전부 통과 |
| 10 | **구현 간 비교**: 같은 패산과 행동으로 무작위 1만 국. 결정, 시야, 결과를 매 지점 비교 | 설명되지 않은 차이 0 |

- **"설명되지 않은 차이"**: 차이마다 `plan.md` 2장을 근거로 어느 쪽이 틀렸는지 판정한다. 룰에 없는 경우면 룰 표와 이 문서를 먼저 채우고 두 구현을 다시 돌린다. 판정한 입력은 9에 넣는다. 다수결이나 `majiang-core`의 결과만으로 정답을 정하지 않는다.
- **6의 절차**: (가) 결정 지점까지의 행동을 저장하고, 아직 나오지 않은 쯔모패, 영상패, 미공개 표시패, 뒷도라를 서로 섞어 다시 진행한다. 네 명의 시야가 모두 같아야 한다. (나) 한 사람을 고르고, 그 사람에게 보인 적 없는 상대 손패를 (가)의 패와 바꾼다. 같은 공개 행동을 다시 진행하고, 새로 생긴 응답 기회는 패스한다. 공개 행동이 불법이 되거나 진행이 달라진 시도는 버린다. 그 사람의 시야가 같아야 한다. 유효한 시도를 각각 1000건 채운다.
- **`majiang-core` 설정**: 기본값에서 `ダブル役満あり`만 `false`로 바꾼다. 기본값이 연풍패 4부, 쿠이탕 있음, 절상만관 없음임은 1.4.1의 소스에서 확인했다.
- 실행 시간은 기록만 하고 합격 기준으로 쓰지 않는다.

### 룰 사례

패산을 지정해 만든다. 기대 결과는 구현을 돌려 얻지 않고 룰 표에서 손으로 적는다.

- **응답**: 론과 퐁과 치의 경합, 더블론의 본장·공탁 배분, 삼가화, 창깡(일발 포함), 안깡에 국사 론 불가
- **후리텐**: 버림패(울려 나간 패 포함), 동순과 해제 시점, 리치 후 놓침, 역 없는 패가 지나간 경우
- **리치**: 선언패 방총 시 공탁 없음, 1000점 미만과 남은 쯔모 부족, 더블리치, 일발 소멸, 대기가 같은 안깡 허용(멘쯔 구성이 바뀌어도), 대기가 바뀌는 안깡과 보내기깡 금지
- **깡**: 안깡과 명깡·가깡의 도라 공개 시점, 연속 깡, 마지막 패에서 깡 불가, 사깡산료
- **울기**: 먹고 바꾸기 금지(같은 패와 스지), 마지막 버림패는 론만 가능, 적5 선택
- **유국**: 텐파이 인원별 정산, 형식텐파이, 유국만관, 구종구패, 사풍연타, 사가리치
- **점수**: 핑후 쯔모 20부, 치또이 25부, 울어서 부가 없는 론 30부, 연풍패 머리 4부, 론으로 완성한 커쯔는 명커, 30부 4판 7700점, 카조에 역만, 역만 복합, 대삼원·대사희 책임지불(쯔모/론)
- **해설용**: 위 `123m789m123p55z23s`의 `waitValues`. 리치면 1삭 론 8000점, 4삭 론 1300점. 다마면 1삭 론은 8000점, 4삭 론은 `noYaku`

### 비교 후

합격한 구현만 비교 대상이다. 둘 다 합격하면 고칠 때 손대는 범위, 읽기 쉬움, 해설 엔진에서 쓰기 편한지를 보고 하나를 고른다. 두 구현을 섞지 않고, 고르지 않은 쪽은 하네스의 대조용으로 남길 수 있다.

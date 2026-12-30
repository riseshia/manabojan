# プロトタイプのコア契約

Claudeとcodexが同じコアを独立に実装し、同じハーネスで比較するための文書である。ルールの正本は`docs/plan.md`2章であり、本書は**外から見える形式**の正本である。

- **固定**：1〜5章の型、関数名、入出力、値の意味。変える場合は先に本書を直す。
- **自由**：内部状態、イベントの形、アルゴリズム、ファイル構成。
- **範囲**：1局。複数の局をつなぐ進行（南入、トビ、終了判定）はアルファで定める。

実装は、1〜5章の型をそのまま写した共用の型ファイルをimportする。型ファイルとハーネスは二つの実装の外に置く。

## 1. 牌と手

```ts
/** "1m".."9m" "1p".."9p" "1s".."9s" "1z".."7z"（東南西北白發中）。赤5は"0m" "0p" "0s" */
type TileFace = string;
/** 0..33 = 1m..9m, 1p..9p, 1s..9s, 1z..7z。赤5は通常の5と同じ値 */
type TileKind = number;
/** 東1局の席番号。局が変わってもそのまま。0 = 東1局の親 */
type PlayerIndex = 0 | 1 | 2 | 3;
/** 0=東 1=南 2=西 3=北 */
type Wind = 0 | 1 | 2 | 3;

interface Meld {
  type: "chi" | "pon" | "minkan" | "kakan" | "ankan";
  tiles: TileFace[];              // 3枚または4枚
  calledTile: TileFace | null;    // ankanはnull。kakanは最初にポンした牌
  from: PlayerIndex | null;       // ankanはnull。kakanは最初にポンした相手
  seq: number | null;             // kakanのみ：加えた行動の公開順番号（4章）
}
interface Hand { concealed: TileFace[]; melds: Meld[] }
```

- 順序に意味のない牌の配列は`TileKind`順とし、同じ種類なら赤5を前に置いて並べる。`concealed`、`tiles`、`use`に適用する。
- 副露1つは、何枚であっても手牌3枚として数える。`concealed.length + 3 × melds.length`が13ならツモ前、14ならツモ後である。以下の「13枚」「14枚」はこの数である。
- 実物の牌IDは外に出さない。

## 2. 局の入力

```ts
interface RoundSetup {
  wall: TileFace[];               // ちょうど136枚
  roundWind: 0 | 1;               // 東場、南場（延長）
  roundNumber: 1 | 2 | 3 | 4;     // 親 = roundNumber - 1
  honba: number;
  deposits: number;               // 供託リーチ棒の本数
  scores: [number, number, number, number]; // PlayerIndex順
}
```

牌山は混ぜた結果をそのまま受け取る。コアは乱数を使わない。牌の構成は種類ごとに4枚で、そのうち`0m`・`0p`・`0s`が1枚ずつである。`scores`の合計 + `deposits × 1000`は100000である。違反した場合は例外を投げる。

| 位置（0始まり） | 用途 |
|---|---|
| 0〜51 | 配牌。親から席順に13枚ずつ（親0〜12、南家13〜25、西家26〜38、北家39〜51） |
| 52〜121 | ツモ70枚。52から順に。最初の1枚は親の第一ツモ |
| 122〜125 | 嶺上牌。122から |
| 126〜130 | ドラ表示牌。126が最初から公開、槓のたびに次のもの |
| 131〜135 | 裏ドラ表示牌。126〜130と対 |

槓1回ごとに、ツモできる牌が後ろ（121番の位置から）から1枚ずつ減る。`wallCount = 70 − 通常のツモ数 − 槓の回数`である。

## 3. 行動

```ts
type Action =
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
interface PendingDecision { player: PlayerIndex; legal: Action[] }
```

- 合法な行動には、結果の異なるものをすべて入れる：赤5を使う鳴きと使わない鳴き、同じ牌のツモ切りと手出し、リーチの有無。同じ行動を2回入れない。配列の順序に意味はない。
- `tsumogiri`は、直前にツモった実物を出すときだけ`true`である。鳴いた後の打牌は常に`false`である。
- 待つべき判断がなければ、コアが次のツモや流局まで自分で進める。返される状態は常に**誰かの判断待ち**か**局の終了**である。
- 自分の番の判断は、選択肢が一つだけでも出す（リーチ後のツモ切りなど）。応答の判断は、`pass`以外にできることがある者にだけ出す。

### 応答

打牌と加槓の後は、応答できる**全員の判断を同時に**出す。一人ずつ受け取って保持し、全員が応答したら解決する。

1. `ron`が3人なら三家和で流局、1〜2人なら全員が和了。
2. そうでなければ`pon`/`minkan`、次に`chi`。
3. 全員が`pass`なら、加槓は成立して嶺上牌のツモへ、打牌は次の者のツモへ進む。

結果は**応答を入力した順序に依存しない**こと。加槓への応答は`ron`（槍槓）と`pass`だけで、暗槓には応答がない。`ron`が合法なのに別の応答を選ぶとフリテンになる。役がなく`ron`が合法でなくても、和了形になる牌が通過すれば同巡フリテンになる。フリテンは`pass`した瞬間ではなく、全員の応答が終わって**牌が通過した時点**でオンになる。ロンか三家和で局が終わる場合はオンにしない。

四開槓がかかった打牌（2人以上で合わせて4槓した後の最初の打牌）は、ロンがなければ流局になるため、鳴いても見逃したのと結果が同じである。そこで`pon`と`chi`は入れない。一つの打牌が複数の途中流局の条件を満たす場合、`reason`は四風連打、四家立直、四開槓の順で選ぶ。

## 4. 視界

```ts
interface RiverTile {
  tile: TileFace;
  seq: number;                    // 公開順番号
  tsumogiri: boolean;
  riichi: boolean;                // リーチ宣言牌
  calledBy: PlayerIndex | null;   // 鳴いて持っていった者。牌は一覧に残す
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
  hand: Hand;                     // drawnを含まない
  drawn: { tile: TileFace; from: "wall" | "rinshan" } | null;
  players: [PublicPlayer, PublicPlayer, PublicPlayer, PublicPlayer]; // PlayerIndex順
  furiten: { discard: boolean; temporary: boolean; riichi: boolean };
  respondingTo: { from: PlayerIndex; tile: TileFace; kind: "discard" | "kakan"; seq: number } | null;
  legalActions: Action[];         // 自分が判断する番でなければ空配列
  opponentStyles: (CpuStyle | "hidden" | null)[]; // PlayerIndex順。null = 該当なし
}
```

- **公開順番号`seq`**：局内のすべての打牌と加槓に0から一つずつ振る。リーチ後に通過した牌はこの順序で判定する。
- **`decisionId`**：この局で**自分が受け取った判断だけ**を0から数えた番号である。判断する番でなければ`null`である。全イベント数を使うと、他家がロンをパスしたという事実が漏れる。
- `declared`は宣言牌がロンされるか確認中の状態、`accepted`は1000点を出した状態である。`ippatsu`は、いま和了すれば一発が付くかどうかである。
- 相手の手牌とツモ牌、牌山、裏ドラ、他家の応答可否とパスの記録は、どのフィールドにも入れない。
- **`respondingTo`**は、自分がまだ答えていない応答の判断があるときだけ埋める。判断のない者に見えると、他家が応答できるという事実が漏れる。このとき`respondingTo.tile`は、打牌なら相手の`river`、加槓なら相手の`melds`にすでに含まれているので、見えている枚数を数えるときに加えない。
- **加槓**は宣言した瞬間に公開された牌である。槍槓の応答中も、副露を`kakan`（4枚、`seq`）として見せる。`wallCount`、一発、嶺上牌は、槍槓がなかったことが確認された後に変わる。槍槓で局が終わる場合、副露は`kakan`のままにし、`auditTiles`でも副露でのみ数える。
- **`furiten`**の三つの値は互いに独立である。`discard`はツモ牌を除く13枚の`waits`で判定し、鳴いた後で打牌する前（14枚）は待ちがないので`false`である。リーチ後に見逃すと`temporary`と`riichi`がともにオンになり、`temporary`だけが次の自分のツモ後の打牌でオフになる。
- 非公開設定の性向は`"hidden"`である。`viewFor`に性向を渡さなければ、相手はすべて`"hidden"`、自分の席は`null`である。

## 5. 計算と結果

これらの関数は局の状態を受け取らない。解説エンジンが仮想の手で呼び出すためである。

```ts
interface ShantenResult { min: number; standard: number; chiitoi: number | null; kokushi: number | null }
interface UkeireResult { shanten: number; tiles: { kind: TileKind; count: number }[]; total: number }

interface WinContext {
  method: "tsumo" | "ron";
  seatWind: Wind; roundWind: 0 | 1;
  riichi: "none" | "riichi" | "double"; ippatsu: boolean;
  rinshan: boolean; chankan: boolean;
  lastTile: boolean;              // 海底、河底
  firstTurn: boolean;             // 天和、地和の条件
  doraIndicators: TileFace[]; uraIndicators: TileFace[];
}
type FuId = "base" | "menzenRon" | "tsumo" | "openPinfuRon" | "chiitoi"
  | "pair" | "wait" | "minko" | "anko" | "minkan" | "ankan";
interface FuItem { id: FuId; fu: number; kind: TileKind | null } // kind: 雀頭、刻子、槓子の牌
type Limit = "mangan" | "haneman" | "baiman" | "sanbaiman" | "yakuman";
interface WinValue {
  ok: true;
  yaku: { id: YakuId; han: number }[];   // 役満ならhanは0
  dora: { dora: number; red: number; ura: number };
  han: number;                           // 役 + ドラ。役満なら0
  yakuman: number;                       // 役満の倍数。なければ0
  fu: number; fuItems: FuItem[];         // 役満なら0と空配列
  limit: Limit | null;                   // 13翻以上は"yakuman"
  points: { ron: number } | { fromDealer: number | null; fromNonDealer: number };
}
interface NoWin { ok: false; reason: "notComplete" | "noYaku" }
interface WaitValue {
  tile: TileFace; count: number;         // 通常の5と赤5は別々に出す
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

| 関数 | 規則 |
|---|---|
| `shanten(hand)` | 13枚または14枚。和了形は−1、テンパイは0。待ち牌を自分で使い切って`waits`が空でも、形がテンパイなら0。副露があれば七対子と国士は`null`。七対子は同じ牌4枚を対子2つとして数えない |
| `ukeire(hand, visible)` | 13枚。`visible[kind]`は**自分の手と副露を除いた**見えている枚数（長さ34）。`count = 4 − 自分の手と副露 − visible`。0枚は入れず、`kind`順 |
| `waits(hand)` | 13枚。和了形になる種類のすべて（`kind`順）。他家がすべて捨てて残っていない種類も入れ、その牌4枚を**`concealed`に**使い切った種類は除く。リーチと流局のテンパイは、`waits`が空でないことを指す |
| `evaluateWin(hand, tile, ctx)` | 13枚 + 和了牌。最も高い解釈を選ぶ。点数が同じなら役満の倍数、翻、符が高い順。数え役満と役満が同じ点数なら役満とする。すべて同じで`fuItems`だけが異なる場合は、どの解釈でも正しい |
| `waitValues(hand, visibleFaces, ctx)` | `waits`の種類ごとにロンとツモを評価する。`visibleFaces`は**自分の手と副露を除いた**見えている牌の一覧。`ctx.method`は無視する。残り枚数が0の牌は入れない。フリテンは判断しない |

- `points`には本場、供託、責任払いを含めない。親のツモは`fromDealer: null`である。
- **符の合計**：`fuItems`の和を10の位に切り上げると`fu`になる。例外は七対子で、`chiitoi` 25の一つだけであり、切り上げない。ピンフツモは`base` 20だけを入れる。鳴いていて符の付かないロンは`base` 20 + `openPinfuRon` 10である。0符の項目は入れない。
- 役満なら`dora`もすべて0である。点数に使わない値を内訳に表示しないためである。
- `yaku`と`fuItems`の順序に意味はない。
- リーチでなければ`uraIndicators`は無視する。赤5は`red`として数え、表示牌が指していれば`dora`や`ura`としても数える。

例：子、手`123m789m123p55z23s`、リーチ、ロン`1s`、ドラなし → `riichi` 1、`sanshokuDoujun` 2、`chanta` 2、合計5翻。`fuItems`は`base` 20、`menzenRon` 10、`pair` 2で40符。`limit: "mangan"`、`points: { ron: 8000 }`。

### 局の結果

```ts
interface WinRecord {
  winner: PlayerIndex; from: PlayerIndex | null;  // null = ツモ
  tile: TileFace; hand: Hand;                     // 和了牌を除いた手
  value: WinValue;
  uraIndicators: TileFace[];                      // リーチのときのみ、それ以外は空配列
  pao: PlayerIndex | null;
  payments: [number, number, number, number];     // この和了の増減。本場と供託を含む
}
interface RoundResult {
  outcome:
    | { type: "win"; wins: WinRecord[] }          // 放銃者の次の順番から近い順
    | { type: "exhaustive"; tenpai: boolean[]; nagashi: PlayerIndex[] }
    | { type: "abort"; reason: "kyuushu" | "suuchaRiichi" | "sanchahou" | "suukansanra" | "suufonrenda" };
  deltas: [number, number, number, number];       // 局開始時の点数との差。出したリーチ棒を含む
  scores: [number, number, number, number];
  deposits: number;                               // 次局へ持ち越す供託
  dealerContinues: boolean;
  nextHonba: number;
}
```

- `scores[i] = setup.scores[i] + deltas[i]`であり、`scores`の合計 + `deposits × 1000`は100000である。
- **複合役満の責任払い**：責任は大三元・大四喜の1倍分だけに負う。残りの倍数は通常の和了と同じように払う。本場はすべて責任者が払う。3つ目の三元牌（4つ目の風牌）を暗槓で集めた場合、責任者はいない。責任者が放銃者であっても`pao`は埋める。
- 流し満貫でも`tenpai`を埋め、親の連荘は親のテンパイで決め、供託は次局へ持ち越す。
- `nextHonba`は子が和了すれば0、それ以外は`honba + 1`である。

### 公開する関数

`RoundState`と`CoreEvent`は各実装が定める不透明な型である。

```ts
interface CoreApi<RoundState, CoreEvent> {
  createRound(setup: RoundSetup): { state: RoundState; events: CoreEvent[] };
  pendingDecisions(state: RoundState): PendingDecision[];
  applyAction(state: RoundState, player: PlayerIndex, action: Action): { state: RoundState; events: CoreEvent[] };
  replay(events: CoreEvent[]): RoundState;
  resultOf(state: RoundState): RoundResult | null;
  viewFor(state: RoundState, player: PlayerIndex, opponentStyles?: (CpuStyle | "hidden" | null)[]): PlayerView;
  /** テスト専用：手、副露、河、牌山、王牌のすべての実物。鳴かれた牌は副露でのみ数える */
  auditTiles(state: RoundState): TileFace[];

  shanten(hand: Hand): ShantenResult;
  ukeire(hand: Hand, visible: number[]): UkeireResult;
  waits(hand: Hand): TileKind[];
  evaluateWin(hand: Hand, tile: TileFace, ctx: WinContext): WinValue | NoWin;
  waitValues(hand: Hand, visibleFaces: TileFace[], ctx: WinContext): WaitValue[];

  simpleCpu(view: PlayerView): Action;
}
```

各実装はこのオブジェクトを`core`という名前で公開する。合法でない行動、番でない者の行動、終了した局への行動には例外を投げる。

## 6. 要件

形式は自由だが、以下は守ること。

1. **イベントだけで復元できる。** `createRound`と、その後のすべての`applyAction`が出したイベントをつないで`replay`すれば同じ状態になる。局の開始情報、ツモった牌、槓の種類と嶺上牌、ドラの公開、**ロンを含むすべてのパス**、九種九牌がイベントに残ること。イベントはJSONで保存して読み戻しても同じであること。
2. **同期・純粋関数である。** Promise、時間、乱数、グローバル状態を使わず、入力を変更しない。
3. **判断待ちが状態内のデータである。** 誰が何に応答すべきか、すでに誰が応答したかが状態にある。コールバックや実行中の関数呼び出しに持たせない。
4. **CPUは初日から`PlayerView`だけを受け取る。** `simpleCpu`を含むCPUのコードは、状態、イベント、`applyAction`をimportしない。計算関数は使ってよい。
5. `simpleCpu`は決定的である。和了できれば和了し、それ以外はシャンテンと有効牌で選ぶ程度で十分である。強さは比較しない。
6. 画面、解説、保存のコードに依存しない。

## 7. ハーネス

二つの実装に同じ入力を与える。牌山と無作為の選択はハーネスがシードで作り、失敗した場合はシードと行動の一覧を残す。**無作為進行**とは、`legal`をJSON文字列で整列した後、シードで選ぶことである。和了も十分に出るように、一様な選択と和了を優先する選択を半分ずつ使う。

| # | 検査 | 合格基準 |
|---|---|---|
| 1 | **完走**：`simpleCpu`4人で1万局、無作為進行で1万局 | 例外0、すべて終了 |
| 2 | **保存**：1の全行動後に、`auditTiles`を整列したものが牌山と同じ。終了時の点数と供託の合計が100000 | 違反0 |
| 3 | **復元**：すべての判断地点で、JSONを通したイベントを`replay`し、判断、4人の視界、結果を比較。無作為1000局 | 不一致0 |
| 4 | **純粋性**：入力を深く凍結し、同じ呼び出しを2回比較。不正な行動は例外を投げ、状態は変わらない | 違反0 |
| 5 | **応答順序**：2人以上が応答する地点で、順序をすべて入れ替えて解決 | 結果の不一致0 |
| 6 | **隠れた情報**：下記の手順 | 視界の不一致0 |
| 7 | **計算の照合**：`majiang-core`と、シャンテン10万手、和了10万件（副露・槓・役満を含む） | 説明のつかない差異0 |
| 8 | **内訳の整合性**：7の和了で、`fuItems`の合計 → `fu`、翻の合計、点数表が一致 | 違反0 |
| 9 | **ルール事例**：下記の一覧 | すべて合格 |
| 10 | **実装間の比較**：同じ牌山と行動で無作為1万局。判断、視界、結果を地点ごとに比較 | 説明のつかない差異0 |

- **「説明のつかない差異」**：差異ごとに`plan.md`2章を根拠として、どちらが誤っているかを判定する。ルールにない場合は、ルール表と本書を先に埋めて二つの実装を再実行する。判定した入力は9に加える。多数決や`majiang-core`の結果だけで正解を決めない。
- **6の手順**：(A) 判断地点までの行動を保存し、まだ出ていないツモ牌、嶺上牌、未公開の表示牌、裏ドラを互いに混ぜて再び進行する。4人の視界がすべて同じであること。(B) 一人を選び、その者に一度も見えていない相手の手牌を(A)の牌と入れ替える。同じ公開行動を再び進行し、新たに生じた応答の機会はパスする。公開行動が不正になったり進行が変わったりした試行は捨てる。その者の視界が同じであること。有効な試行をそれぞれ1000件満たす。
- **`majiang-core`の設定**：初期値から`ダブル役満あり`だけを`false`に変える。初期値が連風牌4符、クイタンあり、切り上げ満貫なしであることは、1.4.1のソースで確認した。
- 実行時間は記録するだけで、合格基準には使わない。

### ルール事例

牌山を指定して作る。期待する結果は実装を実行して得るのではなく、ルール表から手で書く。

- **応答**：ロンとポンとチーの競合、ダブロンの本場・供託の配分、三家和、槍槓（一発を含む）、暗槓に国士のロン不可
- **フリテン**：捨て牌（鳴かれた牌を含む）、同巡と解除の時点、リーチ後の見逃し、役のない牌が通過した場合
- **リーチ**：宣言牌の放銃時は供託なし、1000点未満と残りツモ不足、ダブルリーチ、一発の消滅、待ちが同じ暗槓の許可（面子構成が変わっても）、待ちが変わる暗槓と送り槓の禁止
- **槓**：暗槓と大明槓・加槓のドラ公開時点、連続する槓、最後の牌では槓不可、四開槓
- **鳴き**：喰い替え禁止（同一牌とスジ）、最後の捨て牌はロンのみ可能、赤5の選択
- **流局**：テンパイ人数ごとの精算、形式テンパイ、流し満貫、九種九牌、四風連打、四家立直
- **点数**：ピンフツモ20符、七対子25符、鳴いて符のないロン30符、連風牌の雀頭4符、ロンで完成した刻子は明刻、30符4翻7700点、数え役満、役満の複合、大三元・大四喜の責任払い（ツモ/ロン）
- **解説用**：上記`123m789m123p55z23s`の`waitValues`。リーチなら1索のロンは8000点、4索のロンは1300点。ダマなら1索のロンは8000点、4索のロンは`noYaku`

### 比較の後

合格した実装だけを比較の対象とする。両方が合格した場合は、修正時に手を入れる範囲、読みやすさ、解説エンジンからの使いやすさを見て一つを選ぶ。二つの実装は混ぜず、選ばなかったほうはハーネスの照合用として残してもよい。

import type { Level, Limit, TileFace, YakuId } from "@contract";
import type { Style } from "../../advisor/index";
import { tileText } from "../../explain/inline";
import type { ActionKind } from "../../table/types";

const HAN = "[翻 ハン]";
const FU = "[符 フ]";
const HOUJUUSHA = "[放銃者 ホウジュウシャ]";
const MANGAN = "[満貫 マンガン]";
const YAKUMAN = "[役満 ヤクマン]";
const MINKO = "[明刻 ミンコ]";
const ANKO = "[暗刻 アンコ]";
const ANKAN = "[暗槓 アンカン]";

const actions: Record<ActionKind, string> = {
  riichi: "リーチ", ron: "ロン", tsumo: "ツモ", pon: "ポン", chi: "チー", kan: "カン", kyuushu: "[九種九牌 キュウシュキュウハイ]", pass: "スルー",
};
const tileOf = (face: TileFace) => tileText(face, "ja").text;

/**
 * 画面の文。[役満 ヤクマン]と囲んだ語には読みが付き、richで組む。
 * ここにある項目がko.tsに欠けると型エラーになる
 */
export const ja = {
  winds: ["東", "南", "西", "北"] as readonly string[],
  round: (wind: number, number: number) => `${"東南西北"[wind]}${"一二三四"[number - 1]}局`,
  me: "あなた",
  close: "閉じる",
  cancel: "キャンセル",
  listDot: "・",
  listComma: "、",
  /** 語と数を並べるときの間 */
  wordGap: "",
  computing: "計算中",
  explainFailed: "解説を計算できませんでした。",
  merits: "メリット",
  demerits: "デメリット",
  safety: "安全度",
  estimated: "推定",
  calculated: "計算値",
  waits: "待ち",
  ukeire: "受け入れ",
  tileCount: (count: number) => `${count}枚`,
  points: (points: number | string) => `${points}点`,
  pointUnit: "点",

  menu: {
    start: "対局開始",
    title: "メニュー",
    resume: "対局に戻る",
    ruby: (isOn: boolean) => `ふりがな：${isOn ? "オン" : "オフ"}`,
    effects: (isOn: boolean) => `効果音：${isOn ? "オン" : "オフ"}`,
    voice: (isOn: boolean) => `ボイス：${isOn ? "オン" : "オフ"}`,
    language: "表示する言語",
    quit: "対局をやめる",
    quitNote: "やめると、この対局は再開できません。",
  },
  settings: {
    title: "打ち方の設定",
    levels: { low: "弱い", mid: "普通", high: "強い" } as Record<Level, string>,
    axes: { firstPlaceDrive: "トップを狙う", bigLossAversion: "大きな[放銃 ホウジュウ]を避ける" } as Record<keyof Style, string>,
    note: "変わるのは推奨の順位だけです。枚数や点数などの計算値は変わりません。",
  },

  actions,
  discard: (face: TileFace, isRiichi: boolean) => `${tileOf(face)}切り${isRiichi ? "リーチ" : ""}`,
  furiten: "フリテン",
  askDiscard: "どの[牌 ハイ]を切りますか",
  useName: (kind: ActionKind, faces: TileFace[]) => `${faces.map(tileOf).join("と")}で${actions[kind]}`,
  tile: "牌",

  controls: {
    replay: "振り返り",
    previous: "前へ",
    next: "次へ",
    backToResult: "結果に戻る",
    answer: "解説",
    peek: "＋カーソル",
    peekNote: "メリット・デメリット",
    step: "前後へ",
    pick: "選ぶ",
    discard: "切る",
    cancel: "取消",
    closeAnswer: "解説を閉じる",
    openAnswer: "解説を見る",
  },
  marks: { use: "使う", discard: "切る" },

  answer: {
    title: "解説",
    provisional: "順位は暫定",
    cpuOnly: "CPU相手の目安",
    chosen: "選択",
    now: "いまの局面",
    rank: (rank: number) => `${rank}位`,
    reference: "参考",
    details: "くわしい理由",
    conditions: "推奨が変わる条件",
    otherDiscards: "鳴いたあとのほかの切り方",
    otherRanks: "ほかの順位",
    otherCandidates: "ほかの候補",
    unrated: "カンと[九種九牌 キュウシュキュウハイ]は、まだ順位に入っていません。",
    riichiSuffix: "リーチ",
    againstSuffix: "に",
    combinations: (min: number, max: number) => `${min === max ? min : `${min}〜${max}`}通り`,
  },
  forecast: {
    title: "見込み",
    winRate: "アガリ率",
    averagePoints: "平均[打点 ダテン]",
    risk: "この牌で[放銃 ホウジュウ]",
    same: "同じ",
    under: (percent: number) => `${percent}%未満`,
    about: (percent: number) => `約${percent}%`,
    upTo: (percent: number) => `約${percent}%以下`,
    between: (low: number, high: number) => `約${low}〜${high}%`,
  },
  peek: {
    title: "メリットとデメリット",
    more: (count: number) => `ほか${count}件は解説で見られます`,
    byDiscard: "切る牌によって異なります",
    counts: (isWait: boolean) => `切る[牌 ハイ]と、${isWait ? "待ち" : "受け入れ"}の枚数`,
    noYaku: "[役 ヤク]なし",
    noMerits: "目立ったメリットはありません",
    noDemerits: "目立ったデメリットはありません",
    unsupported: "この行動の解説には、まだ対応していません。",
  },
  overlay: { absentSuffix: "なし", recommended: "推奨", shortRank: (rank: number) => `${rank}位` },

  table: {
    loading: "卓を準備しています",
    noWebgl: "卓を表示できません。ブラウザの設定で、WebGL2とハードウェアアクセラレーションを有効にしてください。",
    noImages: "牌の画像を読み込めませんでした。通信を確かめて、もう一度読み込んでください。",
    reload: "もう一度読み込む",
    remaining: "残り",
    dora: "[ドラ表示牌 ドラヒョウジハイ]",
    doraName: "ドラ表示牌",
    honba: "[本場 ホンバ]",
    deposits: "[供託 キョウタク]",
    called: "鳴",
  },

  yaku: {
    riichi: "リーチ",
    doubleRiichi: "ダブルリーチ",
    ippatsu: "[一発 イッパツ]",
    menzenTsumo: "[門前清自摸和 メンゼンチンツモホー]",
    pinfu: "ピンフ",
    tanyao: "タンヤオ",
    iipeikou: "[一盃口 イーペーコー]",
    yakuhaiSeat: "[自風牌 ジカゼハイ]",
    yakuhaiRound: "[場風牌 バカゼハイ]",
    yakuhaiHaku: "[白 ハク]",
    yakuhaiHatsu: "[發 ハツ]",
    yakuhaiChun: "[中 チュン]",
    rinshan: "[嶺上開花 リンシャンカイホウ]",
    chankan: "[槍槓 チャンカン]",
    haitei: "[海底摸月 ハイテイモーユエ]",
    houtei: "[河底撈魚 ホウテイラオユイ]",
    chanta: "チャンタ",
    ittsuu: "[一気通貫 イッキツウカン]",
    sanshokuDoujun: "[三色同順 サンショクドウジュン]",
    sanshokuDoukou: "[三色同刻 サンショクドウコウ]",
    sankantsu: "[三槓子 サンカンツ]",
    toitoi: "[対々和 トイトイホー]",
    sanankou: "[三暗刻 サンアンコウ]",
    shousangen: "[小三元 ショウサンゲン]",
    honroutou: "[混老頭 ホンロウトウ]",
    chiitoitsu: "[七対子 チートイツ]",
    junchan: "[純チャン ジュンチャン]",
    honitsu: "[混一色 ホンイツ]",
    ryanpeikou: "[二盃口 リャンペーコー]",
    chinitsu: "[清一色 チンイツ]",
    tenhou: "[天和 テンホウ]",
    chiihou: "[地和 チーホウ]",
    daisangen: "[大三元 ダイサンゲン]",
    suuankou: "[四暗刻 スーアンコウ]",
    suuankouTanki: "[四暗刻単騎 スーアンコウタンキ]",
    tsuuiisou: "[字一色 ツーイーソー]",
    ryuuiisou: "[緑一色 リューイーソー]",
    chinroutou: "[清老頭 チンロウトウ]",
    kokushi: "[国士無双 コクシムソウ]",
    kokushi13: "[国士無双十三面待ち コクシムソウジュウサンメンマチ]",
    daisuushi: "[大四喜 ダイスーシー]",
    shousuushi: "[小四喜 ショウスーシー]",
    suukantsu: "[四槓子 スーカンツ]",
    chuuren: "[九蓮宝燈 チューレンポウトウ]",
    chuuren9: "[純正九蓮宝燈 ジュンセイチューレンポウトウ]",
  } as Record<YakuId, string>,
  dora: { dora: "ドラ", red: "[赤ドラ アカドラ]", ura: "[裏ドラ ウラドラ]" },
  limits: { mangan: MANGAN, haneman: "[跳満 ハネマン]", baiman: "[倍満 バイマン]", sanbaiman: "[三倍満 サンバイマン]", yakuman: YAKUMAN } as Record<Limit, string>,
  countedYakuman: "[数え役満 カゾエヤクマン]",
  yakumanTimes: (times: number) => `${times}倍${YAKUMAN}`,

  result: {
    title: "局の結果",
    hiddenTile: "伏せた牌",
    allPay: (points: number) => `${points}点オール`,
    split: (nonDealer: number, dealer: number) => `子 ${nonDealer}点・親 ${dealer}点`,
    fuHan: (fu: number, han: number) => `${fu}${FU}　${han}${HAN}`,
    gap: "　",
    honba: "[本場 ホンバ]",
    deposits: "[供託 キョウタク]",
    income: "受け取り",
    fuDetails: `${FU}の内訳`,
    fu: (fu: number | string) => `${fu}${FU}`,
    han: (han: number | string) => `${han}${HAN}`,
    roundUp: "切り上げ",
    discarder: (name: string) => `${name}が[放銃 ホウジュウ]`,
    pao: (name: string) => `パオ：${name}`,
    uraIndicators: "[裏ドラ表示牌 ウラドラヒョウジハイ]",
    winningTile: "アガリ牌",
    winners: "アガった人",
    draw: "[流局 リュウキョク]",
    tenpai: "テンパイ",
    noten: "ノーテン",
    stickIncluded: "リーチ棒 -1000を含む",
    calculation: "点数の計算",
    showTable: "卓を見る",
    replay: "この局を振り返る",
    toStandings: "最終順位へ",
    nextRound: "次局へ",
    abort: {
      kyuushu: "[九種九牌 キュウシュキュウハイ]",
      suuchaRiichi: "[四家リーチ スーチャリーチ]",
      sanchahou: "[三家和 サンチャホー]",
      suukansanra: "[四槓散了 スーカンサンラ]",
      suufonrenda: "[四風連打 スーフォンレンダ]",
    },
    nagashi: (names: string[]) => `${names.join("、")}の[流し満貫 ナガシマンガン]`,
    tenpaiCount: (count: number) => (count === 0 ? "全員ノーテン" : count === 4 ? "全員テンパイ" : `テンパイは${count}人です`),
    nagashiReason: `${MANGAN}のツモと同じ点数が動きます。子どうしは2000点、どちらかが親なら4000点です。`,
    noPayment: "全員が同じなので、点数は動きません。",
    notenPayment({ notenCount, payment, tenpaiCount, income }: { notenCount: number; payment: number; tenpaiCount: number; income: number }) {
      const each = (count: number) => (count > 1 ? "ずつ" : "");
      return `[ノーテン罰符 ノーテンバップ]は合計3000点です。ノーテンの${notenCount}人が${payment}点${each(notenCount)}払い、テンパイの${tenpaiCount}人が${income}点${each(tenpaiCount)}受け取ります。`;
    },
  },

  calc: {
    order: "計算の順番",
    failed: "この手の計算は表示できません。",
    tabs: { han: HAN, fu: FU, points: "点数", income: "受け取り" },
    hanAnswer: (han: number) => `${han}翻`,
    fuAnswer: (fu: number) => `${fu}符`,
    noFu: "なし",
    plus: " ＋ ",
    equals: " ＝ ",
    addHan: `役とドラの${HAN}を足します。`,
    yakumanHan: `${YAKUMAN}は点数が決まっているので、${HAN}やドラを数えません。`,
    yakumanFu: `${YAKUMAN}は点数が決まっているので、${FU}を数えません。`,
    calledHan: (closedHan: number) => `　鳴くと1${HAN}下がる（[門前 メンゼン]なら${closedHan}${HAN}）`,
    fuNames: {
      base: "[副底 フーテイ]",
      menzenRon: "[門前ロン メンゼンロン]",
      tsumo: "ツモ",
      openPinfuRon: "鳴いたピンフ形",
      chiitoi: "[七対子 チートイツ]",
      pair: "[雀頭 ジャントウ]",
      wait: "待ち",
      minko: MINKO,
      anko: ANKO,
      minkan: "[明槓 ミンカン]",
      ankan: ANKAN,
      runs: "[順子 シュンツ]",
    },
    fuReasons: {
      base: "アガった手に必ず付く",
      menzenRon: "鳴かずにロンすると付く",
      tsumo: "ツモでアガると付く",
      openPinfuRon: `ほかに${FU}が付かないので、30${FU}にそろえる`,
      pinfuTsumo: `ピンフのツモには、ツモの2${FU}を付けない決まり`,
      chiitoi: `手の形によらず25${FU}で決まり。10${FU}単位の切り上げもしない`,
      runs: "[順子 シュンツ]には付かない",
    },
    setReason({ isQuad, isYaochu, isClosed, isRonFinish }: { isQuad: boolean; isYaochu: boolean; isClosed: boolean; isRonFinish: boolean }) {
      const steps = [
        `[刻子 コーツ]の基本2${FU}`,
        ...(isQuad ? ["[槓子 カンツ]で4倍"] : []),
        ...(isYaochu ? ["[么九牌 ヤオチューハイ]（1・9・字牌）で2倍"] : []),
        ...(isClosed ? [`${isQuad ? ANKAN : ANKO}で2倍`] : []),
      ].join(" → ");
      return isRonFinish ? `${steps}。ロンでそろえたので${MINKO}` : steps;
    },
    pairReason(roles: ("dragon" | "round" | "seat")[]) {
      const names = roles.map((role) => ({ dragon: "[三元牌 サンゲンパイ]", round: "[場風 バカゼ]", seat: "[自風 ジカゼ]" })[role]);
      if (names.length === 0) return "[役牌 ヤクハイ]ではないので付かない";
      return names.length === 1 ? `${names[0]}の[雀頭 ジャントウ]に付く` : `${names.join("と")}を兼ねるので、2${FU}＋2${FU}`;
    },
    waitReason(wait: "ryanmen" | "shanpon" | "kanchan" | "penchan" | "tanki", hasFu: boolean) {
      const name = { ryanmen: "[両面 リャンメン]", shanpon: "シャンポン", kanchan: "カンチャン", penchan: "ペンチャン", tanki: "[単騎 タンキ]" }[wait];
      return `${name}待ちに${hasFu ? "付く" : "は付かない"}`;
    },
    fuRoundUp: (fu: number) => ` → 10${FU}単位に切り上げて ${fu}`,
    basePoints: "基本点",
    yakumanBase: (times: number) => `${YAKUMAN}の8000 × ${times}`,
    hanLimit: (han: number, limit: string) => `${han}${HAN}なので${limit}`,
    addTwo: "＋2",
    capped: (base: number) => ` → ${MANGAN}の${base}で止まる`,
    payment: { discarder: `${HOUJUUSHA}の支払い`, nonDealer: "子の支払い", dealer: "親の支払い" },
    roundUpPoints: " → 100点単位に切り上げ",
    sum: "合計",
    times: (points: number, count: number) => `${points}点${count > 1 ? ` × ${count}人` : ""}`,
    hanRange: (min: number, max: number | null) => (max === null ? `${min}翻以上` : max > min ? `${min}〜${max}翻` : `${min}翻`),
    formula: `基本点は、${FU}に2を（${HAN}＋2）回掛けた数です。`,
    baseReasons: {
      byHan: `5${HAN}以上は${HAN}だけで基本点が決まり、${FU}は点数に影響しません。`,
      mangan: `基本点が2000以上なら${MANGAN}です。6${HAN}になるまで、基本点は2000のままです。`,
      nearMangan: `2000に届かないので${MANGAN}ではありません。${MANGAN}への切り上げはしないルールです。`,
      double: `${HAN}が1つ増えるごとに、基本点は2倍になります。`,
    },
    shareReason(isDealer: boolean, isRon: boolean) {
      const tsumo = isDealer ? "親のツモは、子の3人が2倍ずつ払います。" : "子のツモは、子の2人が1倍ずつ、親が2倍を払います。";
      return isRon ? `${tsumo}ロンは、その合計の${isDealer ? 6 : 4}倍を1人で払います。` : tsumo;
    },
    handPoints: "手の点数",
    honbaDetail: (count: number, isSplit: boolean) => `${isSplit ? "100点 × 3人" : "300点"} × ${count}[本場 ホンバ]`,
    depositsDetail: (count: number, hasOwn: boolean) => `リーチ棒 1000点 × ${count}本${hasOwn ? "（自分の1本を含む）" : ""}`,
    stick: "リーチ棒",
    stickDetail: "リーチしたときに出した分",
    pao: "パオ",
    paoDetail: "もう1人のアガリへの支払い",
    change: "この局の増減",
    payers: (payers: { name: string; hand: number; honba: number }[]) =>
      `支払い：${payers.map(({ name, hand, honba }) => `${name} ${hand + honba}点${hand > 0 && honba > 0 ? `（${hand}＋${honba}）` : ""}`).join("、")}`,
    paoReason: (name: string, yaku: string, isTsumo: boolean) => `パオの${name}が、${yaku}の分を${isTsumo ? "全額" : `${HOUJUUSHA}と半分ずつ`}払います。`,
    doubleRon: `ダブロンの[本場 ホンバ]と[供託 キョウタク]は、${HOUJUUSHA}の次の番から数えて近い人が受け取ります。`,
  },

  standings: {
    title: "最終順位",
    place: (place: number) => `${place}着`,
    deposits: (points: number) => `1着の点数は、残った[供託 キョウタク]${points}点を含みます。`,
    chooseRound: "局を選んで振り返る",
    toTitle: "タイトルへ",
    again: "もう一度対局する",
  },
};

import type { Limit, TileFace } from "@contract";
import { tileText } from "../../explain/inline";
import type { ActionKind } from "../../table/types";
import { yakuTexts } from "./markup";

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
  computing: "計算中",
  explainFailed: "解説を計算できませんでした。",
  /** 単位を付けない点数。途中の計算にも使う */
  amount: (points: number) => `${points}`,
  points: (points: number) => `${points}点`,
  pointUnit: "点",

  menu: {
    start: "対局開始",
    mode: "対局の長さ",
    modes: { single: "[一局戦 イッキョクセン]", east: "[東風戦 トンプウセン]" },
    title: "メニュー",
    resume: "対局に戻る",
    ruby: (isOn: boolean) => `ふりがな：${isOn ? "オン" : "オフ"}`,
    effects: (isOn: boolean) => `効果音：${isOn ? "オン" : "オフ"}`,
    voice: (isOn: boolean) => `ボイス：${isOn ? "オン" : "オフ"}`,
    replayHands: (isOn: boolean) => `振り返りの相手の手：${isOn ? "オン" : "オフ"}`,
    estimateNote: "解説の確率と平均[打点 ダテン]は、このゲームの相手（CPU）と打つときの[推定 スイテイ]です。",
    language: "表示する言語",
    copy: "今の局面をコピー（C）",
    copied: "コピーしました",
    copyFailed: "コピーできませんでした",
    quit: "対局をやめる",
    quitNote: "やめると、この対局は再開できません。",
    source: "ソースコード",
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
    showHands: "相手の手を見る",
    hideHands: "相手の手を隠す",
    backToResult: "結果に戻る",
    answer: "解説",
    step: "前後へ",
    discard: "切る",
    cancel: "取消",
    compare: "見比べる",
    confirm: "決定",
  },
  /** 振り返りの途中の番から打ち直す */
  retry: { start: "ここから打つ", playing: "打ち直し中", stop: "やめる", back: "振り返りに戻る" },
  /** 振り返りで、鳴きやアガりを決めた番に出す札 */
  replayTurn: { label: "この番にできたこと", from: (name: string) => `${name}の`, own: "あなたの番", can: "できる", mine: "あなたの選択：" },
  marks: { use: "使う", discard: "切る", discarded: "切った牌" },

  answer: {
    rank: (rank: number) => `${rank}位`,
    /** スマホで牌やボタンの札に収まる短さにする */
    shortRank: (rank: number) => `${rank}位`,
    /** 狭い表の中での呼び名。牌の絵が横に付く */
    discardName: (face: TileFace, mode: "riichi" | "dama" | null) => `${tileOf(face)}切り${mode === "riichi" ? "リーチ" : mode === "dama" ? "（ダマ）" : ""}`,
    /** 点の分布の題。roughは、完成形がまだ決まらない手 */
    scores: "アガったときの点", pointRange: (low: number, high: number) => (low === high ? `${low}点` : `${low}〜${high}点`), rough: "目安",
    shape: { label: "手牌の形", set: "メンツ", head: "雀頭", left: "余る牌", waits: "待ち", needs: (names: string) => `${names}待ち`, and: "・", honors: ["東", "南", "西", "北", "白", "發", "中"] },
    danger: { label: "切るときの危険", safe: "安全", some: "少し危険", high: "危険", hits: "当たる形", suji: "当たるスジ", noHit: "当たりません" },
    basis: {
      open: "根拠を見る", close: "根拠を閉じる", title: "根拠",
      counted: "見えている牌から数えたもの", estimated: "推定したもの",
      toTenpai: "テンパイまで", waits: "待ちの牌", total: "合わせて", ronPoints: "ロンの点数", ifRiichi: "リーチした場合",
      noYaku: "役がなくロンできません", furiten: "フリテンでロンできません",
      threat: (name: string) => `${name}に当たる形`, safe: "現物なのでロンされません", noShape: "残っている形はありません",
      aims: "狙える役", undecided: "必要な牌がまだ多く、決まりません", dealIn: "この牌で放銃", top: "トップの確率",
      beforeKan: "カンの前", afterKan: "カンの後",
      footTiles: (wall: number) => `牌の横の数字は、まだ見えていない枚数です。相手の手にある牌も入っています。残りの牌山は${wall}枚です。`,
      footShapes: "当たる形の数は組み合わせの数で、確率ではありません。",
      footEstimated: "推定値は、人ではなくCPUと打つときの値です。推奨は、トップの確率に、2〜4着になる見込みまで合わせて決めます。",
    },
    /** リーチした人に残る両面の一覧。byは、両面を消した牌の種類 */
    read: {
      title: (name: string) => `${name}のリーチに残るスジ（両面待ち）`, suits: ["萬子", "筒子", "索子"],
      by: { own: "本人", passed: "通過", gone: "4枚" },
      legend: (name: string, hasGone: boolean) => `薄い字は消えたスジと、消した牌です。「本人」は${name}が自分で切った牌、「通過」はリーチの後に出て${name}がロンしなかった牌${hasGone ? "、「4枚」は全部見えていて形を作れない牌" : ""}です。`,
    },
    unsupported: "この行動の解説には、まだ対応していません。",
    absentSuffix: "なし",
    /** 用語の窓に出す役の翻数。calledは鳴いたときの翻数で、門前でしか付かない役はnull */
    yakuHan: (closed: number, called: number | null) => `${closed}翻${called === null ? "（門前だけ）" : called < closed ? `（鳴くと${called}翻）` : ""}`,
  },

  table: {
    loading: "卓を準備しています",
    noWebgl: "卓を表示できません。ブラウザの設定で、WebGL2とハードウェアアクセラレーションを有効にしてください。",
    noImages: "牌の画像を読み込めませんでした。通信を確かめて、もう一度読み込んでください。",
    reload: "もう一度読み込む",
    dora: "[ドラ表示牌 ドラヒョウジハイ]",
    honbaCount: (count: number) => `${count}本場`,
    depositPoints: (points: number) => `供託${points}`,
  },

  yaku: yakuTexts("ja"),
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
    replay: "この局を振り返る",
    toStandings: "最終順位へ",
    nextRound: "次局へ",
    again: "もう一局",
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

  history: {
    title: "対局の履歴",
    empty: "終わった対局は、ここから見返せます。",
    unfinished: "途中まで",
    chooseRound: "局を選んで振り返る",
    tsumo: (winner: string) => `${winner}のツモ`,
    ron: (winner: string, from: string) => `${winner}のロン（${from}が[放銃 ホウジュウ]）`,
    back: "戻る",
    toRounds: "一覧へ",
  },
};

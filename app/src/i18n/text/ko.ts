import type { TileFace } from "@contract";
import { glossaryOf, ROUND_TERMS_KO, type TermId } from "../../explain/glossary";
import { tileText, withCommas } from "../../explain/inline";
import { yakuRuby } from "../../explain/yaku";
import type { ActionKind } from "../../table/types";
import { resolveJosa } from "../josa";
import type { Text } from "../LangProvider";
import { markup, yakuTexts } from "./markup";

/** 解説と同じ用語表を使う */
const word = (id: TermId) => markup(glossaryOf("ko")[id]);
/** ふりがなを付けられない所に出す語 */
const plain = (id: TermId) => glossaryOf("ko")[id].text;
const round = (id: keyof typeof ROUND_TERMS_KO) => markup(ROUND_TERMS_KO[id]);
/** [은]のような印を、前の語の終声に合う助詞に変える */
const say = (strings: TemplateStringsArray, ...parts: (string | number)[]) => resolveJosa(String.raw({ raw: strings }, ...parts), "");
const tileOf = (face: TileFace) => tileText(face, "ko").text;

const actions: Record<ActionKind, string> = {
  riichi: "리치", ron: "론", tsumo: "쯔모", pon: "퐁", chi: "치", kan: "깡", kyuushu: round("kyuushu"), pass: "스루",
};
const ME = "나";
const subject = (name: string) => (name === ME ? "내가" : say`${name}[이]`);

const ANKO = round("anko");
const MINKO = round("minko");
const ANKAN = round("ankan");
const HONBA = round("honba");
const DEPOSITS = round("deposits");
const NOTEN = round("noten");
const STICK = plain("riichiStick");
const PAO = round("pao");
const BASE = "기본점";

/** 用語と文体はdocs/korean-style.mdに従う */
export const ko: Text = {
  winds: ["동", "남", "서", "북"],
  round: (wind, number) => `${"동남서북"[wind]}${number}국`,
  me: ME,
  close: "닫기",
  cancel: "취소",
  listDot: "·",
  computing: "계산 중",
  explainFailed: "해설을 계산하지 못했어요.",
  amount: withCommas,
  points: (points) => `${withCommas(points)}점`,
  pointUnit: "점",

  menu: {
    start: "대국 시작",
    mode: "대국 길이",
    modes: { single: round("ikkyokusen"), east: round("tonpuusen") },
    title: "메뉴",
    resume: "대국으로 돌아가기",
    ruby: (isOn) => `후리가나: ${isOn ? "켬" : "끔"}`,
    effects: (isOn) => `효과음: ${isOn ? "켬" : "끔"}`,
    voice: (isOn) => `목소리: ${isOn ? "켬" : "끔"}`,
    replayHands: (isOn) => `복기에서 상대 패 보기: ${isOn ? "켬" : "끔"}`,
    estimateNote: `해설의 확률과 평균 ${word("daten")}은 이 게임의 상대(CPU)와 둘 때의 추정값이에요.`,
    language: "화면 언어",
    copy: "지금 상황 복사 (C)",
    copied: "복사했어요",
    copyFailed: "복사하지 못했어요",
    quit: "대국 그만두기",
    quitNote: "그만두면 이 대국은 이어서 할 수 없어요.",
    source: "소스코드",
  },

  actions,
  discard: (face, isRiichi) => `${tileOf(face)} ${isRiichi ? "버리고 리치" : "버리기"}`,
  furiten: plain("furiten"),
  askDiscard: "어느 패를 버릴까요?",
  useName: (kind, faces) => `${actions[kind]}: ${faces.map(tileOf).join(", ")}`,
  tile: "패",

  controls: {
    replay: "복기",
    previous: "이전",
    next: "다음",
    showHands: "상대 패 보기",
    hideHands: "상대 패 가리기",
    backToResult: "결과로",
    answer: "해설",
    step: "이전/다음",
    discard: "버리기",
    cancel: "취소",
    compare: "다른 후보",
    confirm: "실행",
  },
  retry: { start: "여기부터 두기", playing: "다시 두는 중", stop: "그만두기", back: "복기로 돌아가기" },
  replayTurn: { label: "이번 차례에 할 수 있던 것", from: (name) => `${name}의`, own: "내 차례", can: "가능", mine: "내 선택:" },
  marks: { use: "사용", discard: "버리기", discarded: "버린 패" },

  answer: {
    rank: (rank) => `${rank}순위`,
    shortRank: (rank) => `${rank}`,
    discardName: (face, mode) => `${tileOf(face)} ${mode === "riichi" ? actions.riichi : mode === "dama" ? "다마텐" : "버리기"}`,
    /** 点の分布の題。roughは、完成形がまだ決まらない手 */
    scores: "날 때 점수", pointRange: (low, high) => (low === high ? `${withCommas(low)}점` : `${withCommas(low)}~${withCommas(high)}점`), rough: "어림",
    shape: { label: "손패의 모양", set: "몸통", head: "머리", left: "남는 패", waits: "대기", needs: (names) => `${names} 필요`, and: "·", honors: ["동", "남", "서", "북", "백", "발", "중"] },
    danger: { label: "버릴 때의 위험", safe: "안전", some: "조금 위험", high: "위험", hits: "쏘이는 모양", suji: "걸리는 스지", noHit: "안 쏘여요" },
    basis: {
      open: "근거 보기", close: "근거 닫기", title: "근거",
      counted: "보이는 패로 센 것", estimated: "추정한 것",
      toTenpai: "텐파이까지", waits: "기다리는 패", total: "모두", ronPoints: "론 점수", ifRiichi: "리치했을 때",
      noYaku: "역이 없어 론할 수 없어요", furiten: "후리텐이라 론할 수 없어요",
      threat: (name) => `${name}에게 쏘일 수 있는 모양`, safe: "현물이라 쏘이지 않아요", noShape: "남은 모양이 없어요",
      aims: "노릴 수 있는 역", undecided: "아직 필요한 패가 많아서 정해지지 않았어요", dealIn: "이 패로 쏘일 확률", top: "1위 확률",
      beforeKan: "깡하기 전", afterKan: "깡한 뒤",
      footTiles: (wall) => `패 옆 숫자는 아직 안 보이는 장수예요. 상대 손패에 있는 것도 들어가요. 남은 패산은 ${wall}장이에요.`,
      footShapes: "쏘일 수 있는 모양의 수는 가짓수이고, 확률이 아니에요.",
      footEstimated: "추정한 값은 사람이 아니라 CPU와 둘 때의 값이에요. 추천은 1위 확률에 2~4위가 될 가능성까지 합쳐서 정해요.",
    },
    read: {
      title: (name) => `${name}의 리치에 남은 스지(양면 대기)`, suits: ["만수", "통수", "삭수"],
      by: { own: "버림", passed: "통과", gone: "4장" },
      legend: (name, hasGone) => say`흐린 것은 막힌 스지와 그걸 막은 패예요. ‘버림’은 ${name}[이] 직접 버린 패, ‘통과’는 리치 뒤에 나왔는데 론하지 않은 패${hasGone ? ", ‘4장’은 다 보여서 모양을 만들 수 없는 패" : ""}예요.`,
    },
    unsupported: "이 행동은 아직 해설이 없어요.",
    absentSuffix: " 없음",
    yakuHan: (closed, called) => `${closed}판${called === null ? ` (${plain("menzen")}만)` : called < closed ? ` (울면 ${called}판)` : ""}`,
  },

  table: {
    loading: "탁자를 준비하고 있어요",
    noWebgl: "탁자를 표시할 수 없어요. 브라우저 설정에서 WebGL2와 하드웨어 가속을 켜 주세요.",
    noImages: "패 그림을 불러오지 못했어요. 통신 상태를 확인하고 다시 불러와 주세요.",
    reload: "다시 불러오기",
    dora: "도라 표시패",
    honbaCount: (count) => `${count}${ROUND_TERMS_KO.honba.text}`,
    depositPoints: (points) => `${ROUND_TERMS_KO.deposits.text} ${withCommas(points)}`,
  },

  yaku: yakuTexts("ko"),
  dora: { dora: round("dora"), red: round("akaDora"), ura: round("uraDora") },
  limits: { mangan: word("mangan"), haneman: word("haneman"), baiman: round("baiman"), sanbaiman: round("sanbaiman"), yakuman: word("yakuman") },
  countedYakuman: round("kazoeYakuman"),
  yakumanTimes: (times) => `${times}배 ${word("yakuman")}`,

  result: {
    title: "이번 국 결과",
    hiddenTile: "엎은 패",
    allPay: (points) => `${withCommas(points)}점 올`,
    split: (nonDealer, dealer) => `${word("oya")} ${withCommas(dealer)}점, 나머지 ${withCommas(nonDealer)}점씩`,
    fuHan: (fu, han) => `${han}판 ${fu}부`,
    gap: " ",
    honba: HONBA,
    deposits: DEPOSITS,
    income: "받는 점수",
    fuDetails: "부 내역",
    fu: (fu) => `${fu}부`,
    han: (han) => `${han}판`,
    roundUp: "올림",
    discarder: (name) => `${subject(name)} ${word("houjuu")}`,
    pao: (name) => `${PAO}: ${name}`,
    uraIndicators: `${round("uraDora")} 표시패`,
    winningTile: "화료패",
    winners: "화료한 사람",
    draw: round("ryuukyoku"),
    tenpai: word("tenpai"),
    noten: NOTEN,
    stickIncluded: `${STICK} -1,000 포함`,
    calculation: "점수 계산",
    replay: "이번 국 복기",
    toStandings: "최종 순위",
    nextRound: "다음 국",
    again: "한 판 더",
    abort: {
      kyuushu: actions.kyuushu,
      suuchaRiichi: round("suuchaRiichi"),
      sanchahou: round("sanchahou"),
      suukansanra: round("suukansanra"),
      suufonrenda: round("suufonrenda"),
    },
    nagashi: (names) => `${names.join(", ")} ${round("nagashiMangan")}`,
    tenpaiCount: (count) => (count === 0 ? `모두 ${NOTEN}` : count === 4 ? `모두 ${word("tenpai")}` : `${word("tenpai")} ${count}명`),
    nagashiReason: say`${word("mangan")} 쯔모와 똑같이 점수를 주고받아요. ${word("oya")}[이] 끼면 4,000점, 아니면 2,000점이에요.`,
    noPayment: "모두 같아서 점수는 움직이지 않아요.",
    notenPayment({ notenCount, payment, tenpaiCount, income }) {
      const each = (count: number) => (count > 1 ? "씩" : "을");
      return say`${word("notenBappu")}[은] 모두 3,000점이에요. ${NOTEN}인 ${notenCount}명이 ${withCommas(payment)}점${each(notenCount)} 내고, ${word("tenpai")}인 ${tenpaiCount}명이 ${withCommas(income)}점${each(tenpaiCount)} 받아요.`;
    },
  },

  calc: {
    order: "계산 순서",
    failed: "이 손패의 점수 계산은 보여 줄 수 없어요.",
    tabs: { han: "판", fu: "부", points: "점수", income: "받는 점수" },
    hanAnswer: (han) => `${han}판`,
    fuAnswer: (fu) => `${fu}부`,
    noFu: "없음",
    plus: " + ",
    equals: " = ",
    addHan: "역과 도라의 판수를 모두 더해요.",
    yakumanHan: say`${word("yakuman")}[은] 점수가 정해져 있어서 판이나 도라를 세지 않아요.`,
    yakumanFu: say`${word("yakuman")}[은] 점수가 정해져 있어서 부를 세지 않아요.`,
    calledHan: (closedHan) => ` 울어서 1판 낮다 (${word("menzen")}이면 ${closedHan}판)`,
    fuNames: {
      base: round("fuutei"),
      menzenRon: `${word("menzen")} 론`,
      tsumo: "쯔모",
      openPinfuRon: "울어서 만든 핑후 모양",
      chiitoi: yakuRuby("chiitoitsu", "ko").text,
      pair: word("jantou"),
      wait: "대기",
      minko: MINKO,
      anko: ANKO,
      minkan: round("minkan"),
      ankan: ANKAN,
      runs: word("shuntsu"),
    },
    fuReasons: {
      base: `${round("agari")}하면 무조건 붙는다`,
      menzenRon: "울지 않고 론하면 붙는다",
      tsumo: `쯔모로 ${round("agari")}하면 붙는다`,
      openPinfuRon: "더 붙는 부가 없으면 30부로 친다",
      pinfuTsumo: "핑후로 쯔모하면 쯔모의 2부는 붙지 않는다",
      chiitoi: "모양과 상관없이 25부. 10부 단위로 올리지도 않는다",
      runs: say`${word("shuntsu")}에는 붙지 않는다`,
    },
    setReason({ isQuad, isYaochu, isClosed, isRonFinish }) {
      const steps = [
        `${word("kootsu")}는 기본 2부`,
        ...(isQuad ? ["깡츠라서 4배"] : []),
        ...(isYaochu ? ["1·9·자패라서 2배"] : []),
        ...(isClosed ? [`${isQuad ? `${ANKAN}이라서` : `${ANKO}라서`} 2배`] : []),
      ].join(" → ");
      return isRonFinish ? `${steps}. 론으로 완성했으니 ${MINKO}로 친다` : steps;
    },
    pairReason(roles) {
      const names = roles.map((role) => ({ dragon: round("sangenpai"), round: round("bakaze"), seat: round("jikaze") })[role]);
      if (names.length === 0) return say`${word("yakuhai")}[이] 아니라서 붙지 않는다`;
      return names.length === 1 ? `${names[0]} ${word("jantou")}에 붙는다` : say`${names.join("이면서 ")}이라 2부 + 2부`;
    },
    waitReason: (wait, hasFu) => `${word(wait)} 대기에는 ${hasFu ? "붙는다" : "붙지 않는다"}`,
    fuRoundUp: (fu) => ` → 10부 단위로 올려서 ${fu}`,
    basePoints: BASE,
    yakumanBase: (times) => `${word("yakuman")} 8,000 × ${times}`,
    hanLimit: (han, limit) => `${han}판이라서 ${limit}`,
    addTwo: "+2",
    capped: (base) => ` → ${word("mangan")}이라 ${withCommas(base)}까지만`,
    payment: { discarder: "쏘인 사람이 냄", nonDealer: "나머지가 냄", dealer: say`${word("oya")}[이] 냄` },
    roundUpPoints: " → 100점 단위로 올림",
    sum: "합계",
    times: (points, count) => `${withCommas(points)}점${count > 1 ? ` × ${count}명` : ""}`,
    hanRange: (min, max) => (max === null ? `${min}판 이상` : max > min ? `${min}~${max}판` : `${min}판`),
    formula: `${BASE}은 부에 2를 (판수 + 2)번 곱한 값이에요.`,
    baseReasons: {
      byHan: `5판부터는 판수만으로 ${BASE}이 정해져요. 부가 달라도 점수는 같아요.`,
      mangan: say`${BASE}이 2,000 이상이면 ${word("mangan")}[이에요]. 6판이 되기 전까지는 ${BASE}이 2,000에서 더 오르지 않아요.`,
      nearMangan: say`2,000이 안 되니 ${word("mangan")}[이] 아니에요. 이 게임에는 ${word("mangan")}[으로] 올려 주는 규칙이 없어요.`,
      double: `판이 하나 늘 때마다 ${BASE}은 2배가 돼요.`,
    },
    shareReason(isDealer, isRon) {
      const tsumo = isDealer
        ? say`${word("oya")}[이] 쯔모하면 나머지 세 명이 ${BASE}의 2배씩 내요.`
        : say`${word("oya")}[이] 아닌 사람이 쯔모하면 ${word("oya")}[은] ${BASE}의 2배, 나머지 두 명은 1배씩 내요.`;
      return isRon ? `${tsumo} 론이면 이걸 모두 합친 ${isDealer ? 6 : 4}배를 쏘인 사람이 혼자 내요.` : tsumo;
    },
    handPoints: "화료 점수",
    honbaDetail: (count, isSplit) => `${isSplit ? "100점 × 3명" : "300점"} × ${count}${HONBA}`,
    depositsDetail: (count, hasOwn) => `${STICK} 1,000점 × ${count}개${hasOwn ? " (자기가 낸 1개 포함)" : ""}`,
    stick: STICK,
    stickDetail: "리치할 때 낸 점수",
    pao: PAO,
    paoDetail: "다른 사람의 화료에 낸 점수",
    change: "이번 국 증감",
    payers: (payers) =>
      `낸 사람: ${payers.map(({ name, hand, honba }) => `${name} ${withCommas(hand + honba)}점${hand > 0 && honba > 0 ? ` (${withCommas(hand)} + ${withCommas(honba)})` : ""}`).join(", ")}`,
    paoReason: (name, yaku, isTsumo) =>
      `${PAO}인 ${subject(name)} ${yaku} 점수를 ${isTsumo ? "전부 내요" : "쏘인 사람과 반씩 내요"}.`,
    doubleRon: say`더블론이면 ${HONBA}[과] ${DEPOSITS}[은] 쏘인 사람의 다음 차례부터 세어 가장 가까운 사람이 받아요.`,
  },

  standings: {
    title: "최종 순위",
    place: (place) => `${place}위`,
    deposits: (points) => `1위 점수에는 남은 ${DEPOSITS} ${withCommas(points)}점이 들어 있어요.`,
    chooseRound: "국을 골라 복기하기",
    toTitle: "타이틀로",
    again: "한 판 더",
  },

  history: {
    title: "대국 기록",
    empty: "끝난 대국은 여기에서 다시 볼 수 있어요.",
    unfinished: "중간까지",
    chooseRound: "국을 골라 복기하기",
    tsumo: (winner) => `${winner} 쯔모`,
    ron: (winner, from) => `${winner} 론 (${subject(from)} ${word("houjuu")})`,
    back: "뒤로",
    toRounds: "목록",
  },
};

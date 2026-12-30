import type { TileFace, YakuId } from "@contract";
import { glossaryOf, type TermId } from "../../explain/glossary";
import { plainText, tileText } from "../../explain/inline";
import { yakuName } from "../../explain/names";
import type { ActionKind } from "../../table/types";
import { resolveJosa } from "../josa";
import type { Text } from "../LangProvider";

/** 해설과 같은 용어표를 쓴다 */
const word = (id: TermId) => glossaryOf("ko")[id].text;
/** [은] 같은 표시를 앞말의 받침에 맞는 조사로 바꾼다 */
const say = (strings: TemplateStringsArray, ...parts: (string | number)[]) => resolveJosa(String.raw({ raw: strings }, ...parts), "");
const yaku = (id: YakuId) => plainText(yakuName(id, 0, 0, "ko"), "ko");
const tileOf = (face: TileFace) => tileText(face, "ko").text;

const actions: Record<ActionKind, string> = {
  riichi: "리치", ron: "론", tsumo: "쯔모", pon: "퐁", chi: "치", kan: "깡", kyuushu: "큐슈큐하이", pass: "스루",
};
const ME = "나";
const subject = (name: string) => (name === ME ? "내가" : say`${name}[이]`);

const ANKO = "안코";
const MINKO = "밍코";
const ANKAN = "안깡";
const HONBA = "혼바";
const DEPOSITS = "쿄타쿠";
const NOTEN = "노텐";
const STICK = "리치봉";
const PAO = "파오";
const BASE = "기본점";

/** 용어와 문체는 docs/korean-style.md를 따른다 */
export const ko: Text = {
  winds: ["동", "남", "서", "북"],
  round: (wind, number) => `${"동남서북"[wind]}${number}국`,
  me: ME,
  close: "닫기",
  cancel: "취소",
  listDot: "·",
  listComma: ", ",
  wordGap: " ",
  computing: "계산 중",
  explainFailed: "해설을 계산하지 못했어요.",
  merits: "장점",
  demerits: "단점",
  safety: "안전도",
  estimated: "추정",
  calculated: "계산값",
  waits: "대기",
  ukeire: word("ukeire"),
  tileCount: (count) => `${count}장`,
  points: (points) => `${points}점`,
  pointUnit: "점",

  menu: {
    start: "대국 시작",
    title: "메뉴",
    resume: "대국으로 돌아가기",
    ruby: (isOn) => `후리가나: ${isOn ? "켬" : "끔"}`,
    effects: (isOn) => `효과음: ${isOn ? "켬" : "끔"}`,
    voice: (isOn) => `목소리: ${isOn ? "켬" : "끔"}`,
    language: "화면 언어",
    quit: "대국 그만두기",
    quitNote: "그만두면 이 대국은 이어서 할 수 없어요.",
  },
  settings: {
    title: "성향 설정",
    levels: { low: "약하게", mid: "보통", high: "강하게" },
    axes: { firstPlaceDrive: say`${word("top")}[을] 노리기`, bigLossAversion: `큰 ${word("houjuu")} 피하기` },
    note: "추천 순위만 바뀌어요. 장수나 점수 같은 계산값은 그대로예요.",
  },

  actions,
  discard: (face, isRiichi) => `${tileOf(face)} ${isRiichi ? "버리고 리치" : "버리기"}`,
  furiten: word("furiten"),
  askDiscard: "어느 패를 버릴까요?",
  askUse: (kind) => `어느 패로 ${actions[kind]}할까요?`,
  tilesName: (faces) => faces.map(tileOf).join(", "),
  tile: "패",

  controls: {
    replay: "복기",
    previous: "이전",
    next: "다음",
    backToResult: "결과로",
    answer: "답지",
    peek: "+ 마우스",
    peekNote: "장점·단점",
    step: "이전/다음",
    pick: "고르기",
    discard: "버리기",
    cancel: "취소",
    closeAnswer: "답지 닫기",
    openAnswer: "답지 보기",
  },
  marks: { use: "사용", discard: "버림" },

  answer: {
    title: "답지",
    provisional: "순위는 잠정",
    cpuOnly: "CPU 상대 기준",
    chosen: "선택",
    now: "지금 국면",
    rank: (rank) => `${rank}순위`,
    reference: "참고",
    details: "자세한 이유",
    conditions: "추천이 바뀌는 조건",
    otherDiscards: "운 뒤에 버릴 다른 패",
    otherRanks: "다른 순위",
    otherCandidates: "다른 후보",
    unrated: say`${actions.kan}[과] ${actions.kyuushu}[은] 아직 순위에 넣지 않아요.`,
    riichiSuffix: " 리치",
    againstSuffix: "에게 ",
    combinations: (min, max) => ` ${min === max ? min : `${min}~${max}`}가지`,
  },
  forecast: {
    title: "예상",
    winRate: "화료율",
    averagePoints: `평균 ${word("daten")}`,
    risk: `이 패 ${word("houjuu")}률`,
    same: "같음",
    under: (percent) => `${percent}% 미만`,
    about: (percent) => `약 ${percent}%`,
    upTo: (percent) => `약 ${percent}% 이하`,
    between: (low, high) => `약 ${low}~${high}%`,
  },
  peek: {
    title: "장점과 단점",
    more: (count) => `나머지 ${count}개는 답지에서 볼 수 있어요`,
    byUse: "어느 패로 우는지에 따라 달라요",
    byDiscard: "버리는 패에 따라 달라요",
    chooseUse: (label) => say`${label}[을] 누르면 어느 패로 울지 고를 수 있어요. 그때 나오는 버튼을 길게 누르면 장단점이 보여요.`,
    counts: (isWait) => `버릴 패와 ${isWait ? "대기" : word("ukeire")} 장수`,
    withUse: (label) => `로 ${label}`,
    noYaku: `${word("yaku")} 없음`,
    noMerits: "눈에 띄는 장점은 없어요",
    noDemerits: "눈에 띄는 단점은 없어요",
    unsupported: "이 행동은 아직 해설이 없어요.",
  },
  overlay: { absentSuffix: " 없음", recommended: "추천", shortRank: (rank) => `${rank}` },

  table: {
    loading: "탁자를 준비하고 있어요",
    noWebgl: "탁자를 표시할 수 없어요. 브라우저 설정에서 WebGL2와 하드웨어 가속을 켜 주세요.",
    noImages: "패 그림을 불러오지 못했어요. 통신 상태를 확인하고 다시 불러와 주세요.",
    reload: "다시 불러오기",
    remaining: "남음",
    dora: "도라 표시패",
    doraName: "도라 표시패",
    honba: HONBA,
    deposits: DEPOSITS,
    called: "운",
  },

  yaku: {
    riichi: yaku("riichi"),
    doubleRiichi: yaku("doubleRiichi"),
    ippatsu: yaku("ippatsu"),
    menzenTsumo: yaku("menzenTsumo"),
    pinfu: yaku("pinfu"),
    tanyao: yaku("tanyao"),
    iipeikou: yaku("iipeikou"),
    yakuhaiSeat: "야쿠하이(자풍)",
    yakuhaiRound: "야쿠하이(장풍)",
    yakuhaiHaku: "야쿠하이(백)",
    yakuhaiHatsu: "야쿠하이(발)",
    yakuhaiChun: "야쿠하이(중)",
    rinshan: yaku("rinshan"),
    chankan: yaku("chankan"),
    haitei: yaku("haitei"),
    houtei: yaku("houtei"),
    chanta: yaku("chanta"),
    ittsuu: yaku("ittsuu"),
    sanshokuDoujun: yaku("sanshokuDoujun"),
    sanshokuDoukou: yaku("sanshokuDoukou"),
    sankantsu: yaku("sankantsu"),
    toitoi: yaku("toitoi"),
    sanankou: yaku("sanankou"),
    shousangen: yaku("shousangen"),
    honroutou: yaku("honroutou"),
    chiitoitsu: yaku("chiitoitsu"),
    junchan: yaku("junchan"),
    honitsu: yaku("honitsu"),
    ryanpeikou: yaku("ryanpeikou"),
    chinitsu: yaku("chinitsu"),
    tenhou: "텐호",
    chiihou: "치호",
    daisangen: "다이산겐",
    suuankou: "스안코",
    suuankouTanki: "스안코 단기",
    tsuuiisou: "츠이소",
    ryuuiisou: "류이소",
    chinroutou: "친로토",
    kokushi: "코쿠시무소",
    kokushi13: "코쿠시무소 13면 대기",
    daisuushi: "다이스시",
    shousuushi: "쇼스시",
    suukantsu: "스깡츠",
    chuuren: "추렌포토",
    chuuren9: "준세이 추렌포토",
  },
  dora: { dora: "도라", red: "적도라", ura: "우라도라" },
  limits: { mangan: word("mangan"), haneman: "하네만", baiman: "바이만", sanbaiman: "산바이만", yakuman: word("yakuman") },
  countedYakuman: "카조에역만",
  yakumanTimes: (times) => `${times}배 ${word("yakuman")}`,

  result: {
    title: "이번 국 결과",
    hiddenTile: "엎은 패",
    allPay: (points) => `${points}점 올`,
    split: (nonDealer, dealer) => `${word("oya")} ${dealer}점, 나머지 ${nonDealer}점씩`,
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
    uraIndicators: "우라도라 표시패",
    winningTile: "화료패",
    winners: "화료한 사람",
    draw: "류쿄쿠",
    tenpai: word("tenpai"),
    noten: NOTEN,
    stickIncluded: `${STICK} -1000 포함`,
    calculation: "점수 계산",
    showTable: "탁자 보기",
    replay: "이번 국 복기",
    toStandings: "최종 순위",
    nextRound: "다음 국",
    abort: {
      kyuushu: actions.kyuushu,
      suuchaRiichi: "스차리치",
      sanchahou: "산차호",
      suukansanra: "스깡산라",
      suufonrenda: "스폰렌다",
    },
    nagashi: (names) => `${names.join(", ")} 나가시만관`,
    tenpaiCount: (count) => (count === 0 ? `모두 ${NOTEN}` : count === 4 ? `모두 ${word("tenpai")}` : `${word("tenpai")} ${count}명`),
    nagashiReason: say`${word("mangan")} 쯔모와 똑같이 점수를 주고받아요. ${word("oya")}[이] 끼면 4000점, 아니면 2000점이에요.`,
    noPayment: "모두 같아서 점수는 움직이지 않아요.",
    notenPayment({ notenCount, payment, tenpaiCount, income }) {
      const each = (count: number) => (count > 1 ? "씩" : "을");
      return say`노텐밧푸는 모두 3000점이에요. ${NOTEN}인 ${notenCount}명이 ${payment}점${each(notenCount)} 내고, ${word("tenpai")}인 ${tenpaiCount}명이 ${income}점${each(tenpaiCount)} 받아요.`;
    },
  },

  calc: {
    order: "계산 순서",
    failed: "이 손의 점수 계산은 보여 줄 수 없어요.",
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
      base: "푸테이",
      menzenRon: `${word("menzen")} 론`,
      tsumo: "쯔모",
      openPinfuRon: "울어서 만든 핑후 모양",
      chiitoi: yaku("chiitoitsu"),
      pair: word("jantou"),
      wait: "대기",
      minko: MINKO,
      anko: ANKO,
      minkan: "밍깡",
      ankan: ANKAN,
      runs: word("shuntsu"),
    },
    fuReasons: {
      base: "화료하면 무조건 붙는다",
      menzenRon: "울지 않고 론하면 붙는다",
      tsumo: "쯔모로 화료하면 붙는다",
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
      const names = roles.map((role) => ({ dragon: "백·발·중", round: "장풍", seat: "자풍" })[role]);
      if (names.length === 0) return "야쿠하이가 아니라서 붙지 않는다";
      return names.length === 1 ? `${names[0]} ${word("jantou")}에 붙는다` : say`${names.join("이면서 ")}이라 2부 + 2부`;
    },
    waitReason: (wait, hasFu) => `${word(wait)} 대기에는 ${hasFu ? "붙는다" : "붙지 않는다"}`,
    fuRoundUp: (fu) => ` → 10부 단위로 올려서 ${fu}`,
    basePoints: BASE,
    yakumanBase: (times) => `${word("yakuman")} 8000 × ${times}`,
    hanLimit: (han, limit) => `${han}판이라서 ${limit}`,
    addTwo: "+2",
    capped: (base) => ` → ${word("mangan")}이라 ${base}까지만`,
    payment: { discarder: "쏘인 사람이 냄", nonDealer: "나머지가 냄", dealer: say`${word("oya")}[이] 냄` },
    roundUpPoints: " → 100점 단위로 올림",
    sum: "합계",
    times: (points, count) => `${points}점${count > 1 ? ` × ${count}명` : ""}`,
    hanRange: (min, max) => (max === null ? `${min}판 이상` : max > min ? `${min}~${max}판` : `${min}판`),
    formula: `${BASE}은 부에 2를 (판수 + 2)번 곱한 값이에요.`,
    baseReasons: {
      byHan: `5판부터는 판수만으로 ${BASE}이 정해져요. 부가 달라도 점수는 같아요.`,
      mangan: say`${BASE}이 2000 이상이면 ${word("mangan")}[이에요]. 6판이 되기 전까지는 ${BASE}이 2000에서 더 오르지 않아요.`,
      nearMangan: say`2000이 안 되니 ${word("mangan")}[이] 아니에요. 이 게임에는 ${word("mangan")}[으로] 올려 주는 규칙이 없어요.`,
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
    depositsDetail: (count, hasOwn) => `${STICK} 1000점 × ${count}개${hasOwn ? " (자기가 낸 1개 포함)" : ""}`,
    stick: STICK,
    stickDetail: "리치할 때 낸 점수",
    pao: PAO,
    paoDetail: "다른 사람의 화료에 낸 점수",
    change: "이번 국 증감",
    payers: (payers) =>
      `낸 사람: ${payers.map(({ name, hand, honba }) => `${name} ${hand + honba}점${hand > 0 && honba > 0 ? ` (${hand} + ${honba})` : ""}`).join(", ")}`,
    paoReason: (name, yaku, isTsumo) =>
      `${PAO}인 ${subject(name)} ${yaku} 점수를 ${isTsumo ? "전부 내요" : "쏘인 사람과 반씩 내요"}.`,
    doubleRon: say`더블론이면 ${HONBA}[과] ${DEPOSITS}[은] 쏘인 사람의 다음 차례부터 세어 가장 가까운 사람이 받아요.`,
  },

  standings: {
    title: "최종 순위",
    place: (place) => `${place}위`,
    deposits: (points) => `1위 점수에는 남은 ${DEPOSITS} ${points}점이 들어 있어요.`,
    chooseRound: "국을 골라 복기하기",
    toTitle: "타이틀로",
    again: "한 판 더",
  },
};

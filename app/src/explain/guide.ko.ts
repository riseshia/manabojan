import { faceOf, kindOf } from "../advisor/tiles";
import type { Cause, Metric, PickLabel, WaitShape } from "../advisor/types";
import type { Change, GuideBook, Subject } from "./guide";
import { join, kindList, koLine as line, num, term, tile, tiles } from "./inline";
import { shantenName, shapeName } from "./names";
import type { Inline } from "./types";

const METRICS: Record<Metric, Inline[]> = {
  win: [term("winChance")], points: [term("expectedPoints")], dealIn: line`쏘일 확률`, ukeire: [term("ukeire")], top: line`${term("top")} 확률`,
};
const SHAPES = { pair: "toitsu", triplet: "kootsu", run: "shuntsu", ryanmen: "ryanmen", kanchan: "kanchan", penchan: "penchan" } as const;
const CALLS = ["", "한 번", "두 번", "세 번", "네 번"];
const NOUNS = { pass: "스루", pon: "퐁", ron: "론", tsumo: "쯔모" } as const;
const YAKU = term("yaku");

const nounOf = (subject: Subject): Inline[] => {
  switch (subject.type) {
    case "discard": return [tile(subject.tile)];
    case "riichi": return subject.isTurned ? line`리치` : line`${tile(subject.tile)} 리치`;
    case "dama": return subject.isTurned ? [term("dama")] : line`${tile(subject.tile)} ${term("dama")}`;
    case "chi": return line`${tiles(subject.use)} 치`;
    default: return line`${NOUNS[subject.type]}`;
  }
};
/** 比べる相手としての行動。牌の名前だけでは、切るのか残すのかわからない */
const sideOf = (subject: Subject): Inline[] => (subject.type === "discard" ? line`${tile(subject.tile)}[을] 버리는 쪽` : nounOf(subject));
const whenOf = (subject: Subject): Inline[] => {
  switch (subject.type) {
    case "discard": return line`${tile(subject.tile)}[을] 버리면`;
    case "riichi": return subject.isTurned ? line`리치하면` : line`${tile(subject.tile)}[을] 버리고 리치하면`;
    case "dama": return subject.isTurned ? line`${term("dama")}[으로] 두면` : line`${tile(subject.tile)}[을] 버리고 ${term("dama")}[으로] 두면`;
    case "pass": return line`넘기면`;
    case "pon": return line`퐁하면`;
    case "chi": return line`${tiles(subject.use)}[으로] 치하면`;
    default: return line`${NOUNS[subject.type]}하면`;
  }
};
const evenIf = (subject: Subject): Inline[] => {
  switch (subject.type) {
    case "discard": return line`${tile(subject.tile)}[을] 버려도`;
    case "riichi": return subject.isTurned ? line`리치해도` : line`${tile(subject.tile)}[을] 버리고 리치해도`;
    case "dama": return subject.isTurned ? line`${term("dama")}[으로] 둬도` : line`${tile(subject.tile)}[을] 버리고 ${term("dama")}[으로] 둬도`;
    case "pass": return line`넘겨도`;
    case "chi": return line`${tiles(subject.use)}[으로] 치해도`;
    default: return line`${NOUNS[subject.type]}해도`;
  }
};
const more = (metric: Metric) => (metric === "dealIn" ? "낮" : "높");
const list = (metrics: Metric[]): Inline[] =>
  metrics.reduce<Inline[]>((said, metric) => (said.length === 0 ? METRICS[metric] : line`${said}[과] ${METRICS[metric]}`), []);
/** 「화료 확률이 늘고, 기대 점수가 줄」まで。語尾は呼ぶ側が付ける */
const turns = (changes: Change[], end: string): Inline[] => {
  const groups = [[changes.filter(({ isMore }) => isMore), "늘"], [changes.filter(({ isMore }) => !isMore), "줄"]] as const;
  const told = groups.filter(([group]) => group.length > 0);
  return join(told.map(([group, verb], index) => line`${list(group.map(({ metric }) => metric))}[이] ${verb}${index < told.length - 1 ? "고" : end}`), ", ");
};
const isRun = ({ shape }: { shape: WaitShape }) => shape === "kanchan" || shape === "penchan";

type Threat = Extract<Cause, { code: "THREAT" }>;
/** まだ当たりうる形: 「56통 또는 89통 양면」「13삭 간짱이나 2삭을 들고 기다리는 샨퐁, 단기」 */
function formsOf({ tile: risky, holds, shapes }: Threat): Inline[] {
  if (holds.length > 0) return line`${join(holds.map((hold) => [tiles(hold.map(faceOf))]), " 또는 ")} ${term("ryanmen")}`;
  const runs = join(shapes.filter(isRun).map((each) => line`${tiles(each.holds.map(faceOf))} ${shapeName(each.shape)}`), ", ");
  const pairs = join(shapes.filter((each) => !isRun(each)).map(({ shape }) => [shapeName(shape)]), ", ");
  if (pairs.length === 0) return runs;
  // 相手が持つのは、自分の赤い牌ではなく、同じ種類の牌
  const own = tile(faceOf(kindOf(risky)));
  return runs.length === 0 ? line`같은 패를 들고 기다리는 ${pairs}` : line`${runs}이나 ${own}[을] 들고 기다리는 ${pairs}`;
}
/** 両面には当たらない理由 */
function clearedBy({ cleared }: Threat): Inline[] | null {
  if (!cleared) return null;
  const { safe, gone } = cleared;
  if (gone.length === 0) return line`${kindList(safe, "ko")}[이] 안전해서`;
  return line`${safe.length > 0 ? line`${kindList(safe, "ko")}[이] 안전하고 ` : []}${kindList(gone, "ko")}[이] 다 보여서`;
}
const WINDS = ["동", "남", "서", "북"];

export const GUIDE_KO: GuideBook = {
  recommend(subject, { isFold, isCallChoice }) {
    const end = isFold ? "내리는 걸 추천해요." : "버리는 걸 추천해요.";
    switch (subject.type) {
      case "riichi": return line`${tile(subject.tile)}[을] 버리고 리치하는 걸 추천해요.`;
      case "dama": return line`${tile(subject.tile)}[을] 버리고 ${isFold ? end : line`${term("dama")}[으로] 두는 걸 추천해요.`}`;
      case "pon": return line`퐁하고 ${tile(subject.discard)}[을] ${isFold ? "버리면서 " : ""}${end}`;
      case "chi": return line`${tiles(subject.use)}[으로] 치하고 ${tile(subject.discard)}[을] ${isFold ? "버리면서 " : ""}${end}`;
      case "pass": return isFold ? line`${isCallChoice ? "울지 않고" : "넘기고"} ${end}` : line`${isCallChoice ? "울지 않는" : "넘기는"} 걸 추천해요.`;
      default: return isFold ? line`${nounOf(subject)}[을] 버리고 ${end}` : line`${nounOf(subject)}[을] ${subject.type === "discard" ? end : "추천해요."}`;
    }
  },
  aim: ([first, second]) => (second ? line`${first!}[과] ${second}[을] 노릴 수 있어요.` : line`${first!}[을] 노릴 수 있어요.`),
  loneHonor({ tile: face, seen, isWind, isSeat, isRound }, { seat, round }) {
    const isYaku = !isWind || isSeat || isRound;
    if (!isYaku) return line`${WINDS[round]!}장의 ${WINDS[seat]!}가라서, ${tile(face)}[을] ${num(3, "枚")} 모아도 ${YAKU}[이] 안 돼요.`;
    const why = [...(isRound ? [`${WINDS[round]!}장`] : []), ...(isSeat ? [`${WINDS[seat]!}가`] : [])].join("의 ");
    const own = isWind ? line`${why}[이라]서 ${tile(face)}[을] 모으면 ${YAKU}[이] 되지만, ` : line`${tile(face)}[은] `;
    const out = line`${own}이미 ${num(seen, "枚")} 나와서`;
    // 「南」と「남은(残りの)」が同じ音なので、風牌では「나머지」と言う
    if (seen === 1) return isWind ? line`${out} 나머지 ${num(2, "枚")}[을] 모으기 어려워요.` : line`${out}, 남은 ${num(2, "枚")}[을] 모아 ${YAKU}[을] 만들기 어려워요.`;
    return line`${out} ${seen === 2 ? "이제 머리로만 쓸 수 있어요." : "머리로도 쓸 수 없어요."}`;
  },
  win({ points, from, to, endsGame }) {
    const income = line`${num(points, "点")}[을] 얻`;
    if (endsGame) return line`${income}고 ${num(to, "着")}로 대국이 끝나요.`;
    return to < from ? line`${income}고 ${num(from, "着")}에서 ${num(to, "着")}로 올라가요.` : line`${income}어요.`;
  },
  usual(subject, waits) {
    const out = subject.type === "discard" || subject.type === "riichi" || subject.type === "dama" ? tile(subject.tile) : null;
    if (waits.length === 0) return line`보통은 ${out!}[을] 버려요.`;
    const how = subject.type === "riichi" ? "버리고 리치해서" : "버리고";
    return line`보통은 ${out!}[을] ${how} ${kindList(waits, "ko")}[을] 기다려요.`;
  },
  speed: (subject, { nearer, wider }) => (nearer > 0
    ? line`${whenOf(subject)} ${term("tenpai")}에 ${num(nearer, "枚")} 더 가까워요.` : line`${whenOf(subject)} ${term("ukeire")}[이] ${num(wider, "枚")} 더 많아요.`),
  gap: (metric, other, own, values, cause) =>
    line`${whenOf(other)} ${cause ? cause.why : []}${METRICS[metric]}[이] ${values.other}[이고], ${whenOf(own)} ${values.own}[이에요].`,
  threat(cause, subject, chance, { nameOf, isDealer }) {
    const { player, isRiichi, melds, tile: risky } = cause;
    const who = isDealer ? line`${term("oya")}인 ${nameOf(player)}` : nameOf(player);
    const did = isRiichi ? line`${who}[이] 리치했` : line`${who}[이] ${CALLS[melds]!} 울었`;
    const isCall = subject.type === "pon" || subject.type === "chi";
    const out = isCall ? line`${whenOf(subject)} 버릴 ${tile(risky)}` : [tile(risky)];
    const cleared = clearedBy(cause);
    return line`${did}고, ${cleared ? line`${cleared} ${out}[은] ${term("ryanmen")}에는 안 걸려도, ` : line`${out}[은] `}${formsOf(cause)}에 걸릴 수 있어서 ${METRICS.dealIn}[이] ${chance}[이에요].`;
  },
  risk: (subject, chance) => line`${whenOf(subject)} ${METRICS.dealIn}[이] ${chance}[이에요].`,
  cost: (subject, { end }) => line`${whenOf(subject)} ${end}`,
  but: (sentence) => line`그런데 ${sentence}`,
  cause(cause, { nameOf, yakuOf }) {
    switch (cause.code) {
      case "YAKU": {
        const name = yakuOf(cause.id);
        if (cause.id.startsWith("yakuhai")) return { why: line`${name}[을] ${YAKU}[으로] ${cause.isLost ? "쓸 수 없어서" : "만들기 어려워서"} `, end: line`${name}[을] ${YAKU}[으로] ${cause.isLost ? "쓸 수 없어요." : "만들기 어려워져요."}` };
        return cause.isLost ? { why: line`${name}[을] 노릴 수 없어서 `, end: line`${name}[을] 노릴 수 없어요.` } : { why: line`${name}[이] 붙기 어려워서 `, end: line`${name}[이] 붙기 어려워져요.` };
      }
      case "LEFT": { const left = line`${yakuOf(cause.id)}에 못 쓰는 ${tile(cause.tile)}`; return { why: line`${left}[이] 남아서 `, end: line`${left}[이] 남아요.` }; }
      case "DORA": return { why: line`도라가 빠져서 `, end: line`도라가 빠져요.` };
      case "BROKEN": {
        const { shape, tiles: faces } = cause;
        const [first] = faces;
        const what = shape === "triplet" ? line`모인 ${tile(first!)} ${num(faces.length, "枚")}[을]` : line`${shape === "pair" ? tile(first!) : tiles(faces)} ${term(SHAPES[shape])}[을]`;
        return { why: line`${what} 깨서 `, end: line`${what} 깨요.` };
      }
      case "TILES": { const lost = kindList(cause.kinds, "ko"); return { why: line`${lost}[을] 받을 수 없어서 `, end: line`${lost}[을] 받을 수 없게 돼요.` }; }
      case "FURITEN": return { why: line`${term("furiten")}이라 론할 수 없어서 `, end: line`${term("furiten")}이라 론할 수 없어요.` };
      case "NO_WAITS": return { why: line`기다리는 패가 남아 있지 않아서 `, end: line`기다리는 패가 남아 있지 않아요.` };
      case "NO_YAKU": return { why: line`${YAKU}[이] 없어 론할 수 없어서 `, end: line`${YAKU}[이] 없어 론할 수 없어요.` };
      case "FEWER": { const less = line`${term("ukeire")}[이] ${num(cause.count, "枚")} 적`; return { why: line`${less}어서 `, end: line`${less}어요.` }; }
      case "FARTHER": { const far = line`${term("tenpai")}까지 ${num(cause.count, "枚")}[이] 더 필요`; return { why: line`${far}해서 `, end: line`${far}해요.` }; }
      case "NARROW": { const few = line`${term("ukeire")}[이] ${num(cause.count, "枚")}뿐이`; return { why: line`${few}라 `, end: line`${few}에요.` }; }
      case "NO_OPEN_YAKU": return { why: line`만들 수 있는 ${YAKU}[이] 거의 없어서 `, end: line`만들 수 있는 ${YAKU}[이] 거의 없어요.` };
      case "LATER_WAITS": return { why: line`${term("tenpai")}했을 때 대기가 더 적어서 `, end: line`${term("tenpai")}했을 때 대기가 더 적어요.` };
      case "PON": return { why: line`${tile(cause.tile)}[을] 퐁해서 ${YAKU}[을] 만들 수 없게 돼서 `, end: line`${tile(cause.tile)}[을] 퐁해서 ${YAKU}[을] 만들 수 없게 돼요.` };
      case "THREAT": {
        const cleared = clearedBy(cause);
        return { why: [], end: cleared
          ? line`${nameOf(cause.player)}에게는 ${cleared} ${tile(cause.tile)}[은] ${term("ryanmen")}에는 안 걸려도, ${formsOf(cause)}에 걸릴 수 있어요.`
          : line`${nameOf(cause.player)}에게 ${formsOf(cause)}[으로] 쏘일 수 있어요.` };
      }
      case "NO_RIICHI": return { why: line`리치할 수 없게 돼서 `, end: line`리치할 수 없게 돼요.` };
      case "STAYS": return { why: line`${shantenName(cause.shanten, "ko")} 그대로라 `, end: line`${shantenName(cause.shanten, "ko")} 그대로예요.` };
      case "LOCKED": return { why: [], end: line`나중에 내릴 수 없어요.` };
      case "STICK_PLACE": return { why: [], end: line`${term("riichiStick")} 때문에 바로 ${num(cause.place, "着")}로 내려가요.` };
      case "ENDS_GAME": return { why: [], end: line`${num(cause.place, "着")}로 대국이 끝나요.` };
      case "MISS_WIN": return { why: [], end: line`지금 얻을 수 있는 ${num(cause.points, "点")}[을] 놓쳐요.` };
    }
  },
  priced: (metric, { why }, { from, to }, isMore) => line`${why}${METRICS[metric]}[이] ${from}에서 ${to}[으로] ${isMore ? "늘" : "줄"}어요.`,
  closing(closing, other, own) {
    switch (closing.code) {
      case "ALIKE": return closing.more ? line`${METRICS[closing.more]}[은] ${sideOf(other)}[이] 더 ${more(closing.more)}지만, ${METRICS.top}[은] 거의 같아요.` : line`${METRICS.top}[은] 거의 같아요.`;
      case "TRADE": return line`${METRICS[closing.more]}[은] ${sideOf(other)}[이] 더 ${more(closing.more)}지만, ${METRICS.top}[은] ${sideOf(own)}[이] 더 높아요.`;
      case "ALL_PLACES": return line`${METRICS.top}만 보면 ${sideOf(other)}[이] 더 높지만, 2~4위까지 합치면 ${sideOf(own)}[이] 나아요.`;
      case "SAME_WAITS": return line`기다리는 패는 똑같이 ${num(closing.count, "枚")} 남아 있어요.`;
      case "FAR": {
        const far = line`${closing.isOther ? line`${evenIf(other)} ` : []}${term("tenpai")}까지 ${closing.draws === null ? "아직 " : ""}${num(closing.shanten, "枚")}[이] 더 필요`;
        return closing.draws === null ? line`${far}해서, 위험을 감수할 만한 손은 아니에요.` : line`${far}한데 쯔모할 기회는 ${closing.draws}번쯤이라, 화료하기 어려워요.`;
      }
    }
  },
  even: (other) => line`${evenIf(other)} ${METRICS.top}[은] 거의 같아요.`,
  topOnly: (own) => line`${METRICS.top}[은] ${sideOf(own)}[이] 더 높아요.`,
  verdict(verdict, labels, subject, best) {
    const seen: Record<PickLabel, Inline[]> = { balance: [], highPoints: [term("highPoints")], highChance: [term("winChance")] };
    switch (verdict) {
      case "pick": return line`${subject.type === "discard" ? line`${tile(subject.tile)}[을] 버리는 건` : line`${nounOf(subject)}[은]`} ${labels.map((label) => seen[label]).reduce((a, b) => line`${a}[과] ${b}`)}[을] 먼저 볼 때 추천해요.`;
      case "alike": return line`${best.type === "discard" ? line`${tile(best.tile)}[을] 버리는 것` : nounOf(best)}[과] 거의 같아요.`;
      case "topOnly": return line`${METRICS.top}[은] 더 높지만, 2~4위까지 합치면 손해예요.`;
      case "loss": return line`${whenOf(subject)} 손해예요.`;
    }
  },
  farther: (count) => line`${term("tenpai")}까지 ${num(count, "枚")}[이] 더 필요해요.`,
  changes(best, gains, losses) {
    const than = best ? line`${best.type === "discard" ? line`${tile(best.tile)}[을] 버릴 때` : nounOf(best)}보다 ` : gains.length === 0 ? "다만 " : "";
    if (gains.length === 0) return line`${than}${turns(losses, "어요.")}`;
    return losses.length === 0 ? line`${than}${turns(gains, "어요.")}` : line`${than}${turns(gains, "지만")}, ${turns(losses, "어요.")}`;
  },
  label: { balance: term("balance"), highPoints: term("highPoints"), highChance: term("highChance") },
  aimed: (name, win, points) => line`${name} ${win}(${points})`,
  overall: (win, points) => line`전체 ${METRICS.win} ${win}, ${METRICS.points} ${points}`,
  kan({ before, after, losesRiichi }) {
    const isSame = after.shanten === before.shanten;
    const [from, to] = [num(before.ukeire.total, "枚"), num(after.ukeire.total, "枚")];
    const what = after.shanten === 0 ? line`기다리는 패` : [term("ukeire")];
    return [
      line`깡은 추천을 계산하지 않아요.`,
      !isSame ? line`깡하면 손이 ${shantenName(before.shanten, "ko")}에서 ${shantenName(after.shanten, "ko")}[으로] ${after.shanten > before.shanten ? "멀어져요" : "가까워져요"}.`
        : before.ukeire.total === after.ukeire.total ? line`깡해도 ${what}[은] ${to} 그대로예요.` : line`깡하면 ${what}[이] ${from}에서 ${to}[으로] ${after.ukeire.total > before.ukeire.total ? "늘어요" : "줄어요"}.`,
      ...(losesRiichi ? [line`손을 공개하니 리치할 수 없게 돼요.`] : []),
    ];
  },
};

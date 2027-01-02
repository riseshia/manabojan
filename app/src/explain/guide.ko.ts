import type { PlayerIndex, TileFace } from "@contract";
import { isSameForms, worstOf } from "../advisor/danger";
import { sujiOf } from "../advisor/ryanmen";
import { faceOf, isHonor, kindOf } from "../advisor/tiles";
import type { Danger, FastReason, HighReason, Safety, Threat, WaitShape, WinReason, Narrowing, Remake } from "../advisor/types";
import type { Clause, GuideBook, Names, Path, Subject } from "./guide";
import { join, kindList, koLine as line, num, term, tile, tiles } from "./inline";
import { placeName, shapeName } from "./names";
import type { Inline } from "./types";

const SHAPES = { pair: "toitsu", triplet: "kootsu", run: "mentsu", ryanmen: "ryanmen", kanchan: "kanchan", penchan: "penchan" } as const;
/** 親と子の、いちばん安いロンのうち高いほう */
const CHEAPEST = 1500;
const CALLS = ["", "한 번", "두 번", "세 번", "네 번"];
const NOUNS = { pass: "스루", pon: "퐁", ron: "론", tsumo: "쯔모" } as const;
const YAKU = term("yaku");
const POINTS = term("expectedPoints");
const nounOf = (subject: Subject): Inline[] => {
  switch (subject.type) {
    case "discard": return [tile(subject.tile)];
    case "riichi": return subject.isTurned ? line`리치` : line`${tile(subject.tile)} 리치`;
    case "dama": return subject.isTurned ? [term("dama")] : line`${tile(subject.tile)} ${term("dama")}`;
    case "chi": return line`${tiles(subject.use)} 치`;
    default: return line`${NOUNS[subject.type]}`;
  }
};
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
/** テンパイまでに要る枚数は、遠い、近いと言わず、この主語に前と後の枚数を続ける */
const needs = line`${term("tenpai")}까지 필요한 패`;
const isTriplet = (faces: TileFace[]) => new Set(faces.map(kindOf)).size === 1;
function remade(remake: Remake): Inline[] {
  if (remake.code === "VALUE") return line`${tile(remake.tile)}[을] 머리로 쓰면 ${YAKU}[이] 안 되고`;
  return line`${remake.code === "HEAD" ? "머리를" : "몸통을"} 다시 만들어야 하고`;
}
/** 確率の文の前に置く理由 */
function because(reason: WinReason | null, { playerOf }: Names): Inline[] {
  switch (reason?.code) {
    case undefined: return [];
    case "DISTANCE": return line`${term("tenpai")}까지 ${num(reason.count, "枚")}이 더 필요해서 `;
    case "DRAWS": return line`패를 ${reason.count}번쯤만 더 뽑을 수 있어서 `;
    case "RIICHI": return reason.player === null ? line`리치한 사람들이 먼저 날 수도 있어서 ` : line`리치한 ${playerOf(reason.player)}[이] 먼저 날 수도 있어서 `;
    case "TILES": {
      const what = reason.isWait ? line`기다리는 패` : [term("ukeire")];
      return reason.isMany ? line`${what}가 ${num(reason.count, "枚")}으로 많아서 ` : line`${what}가 ${num(reason.count, "枚")}밖에 ${reason.isWait ? "안 남아서" : "없어서"} `;
    }
  }
}
/** 語幹に「고」「지만」を付け、言い切りはそのまま使う */
const clause = (before: Inline[], stem: string, end: string): Clause => ({ and: line`${before}${stem}고, `, but: line`${before}${stem}지만, `, end: line`${before}${end}.` });
const isRun = ({ shape }: { shape: WaitShape }) => shape === "kanchan" || shape === "penchan";

/** まだ当たりうる形: 「25통 또는 58통 양면 대기」「13삭 간짱·샨퐁·단기」 */
const formsOf = ({ holds, shapes }: Threat): Inline[] => (holds.length > 0
  ? line`${join(holds.map((hold) => [tiles(sujiOf(hold).map(faceOf))]), " 또는 ")} ${term("ryanmen")} 대기`
  : join(shapes.map((each) => (isRun(each) ? line`${tiles(each.holds.map(faceOf))} ${shapeName(each.shape)}` : [shapeName(each.shape)])), "·"));
/** 当たりうる二人以上の呼び方 */
const everyone = ({ hits }: Danger, { playerOf }: Names): Inline[] => (hits.length > 2 ? line`세 사람 모두`
  : line`${playerOf(hits[0]!.player)}[과] ${playerOf(hits[1]!.player)} 둘 다`);
/** 当たりうる人の全員と、いちばん当たりやすい形 */
function exposedTo(danger: Danger, names: Names): Inline[] {
  const { hits } = danger;
  const spots = hits.map((hit) => line`${names.playerOf(hit.player)}의 ${formsOf(hit)}`);
  if (hits.length === 1) return line`${spots[0]!}에 쏘일 수 있어요.`;
  if (isSameForms(danger)) return line`${hits.length > 2 ? line`세 사람 모두` : line`${names.playerOf(hits[0]!.player)}[과] ${names.playerOf(hits[1]!.player)}`}의 ${formsOf(hits[0]!)}에 쏘일 수 있어요.`;
  const worst = worstOf(danger);
  if (worst) return line`${everyone(danger, names)}에게 쏘일 수 있고, ${names.playerOf(worst.player)}의 ${formsOf(worst)}[이] 가장 위험해요.`;
  return hits.length === 2 && hits.every(({ holds }) => holds.length > 0) ? line`${spots[0]!}[과] ${spots[1]!}에 쏘일 수 있어요.` : line`${everyone(danger, names)}에게 쏘일 수 있어요.`;
}
/** 両面には当たらない理由 */
function clearedBy({ cleared }: Threat): Inline[] | null {
  if (!cleared) return null;
  const { safe, gone } = cleared;
  if (gone.length === 0) return line`${kindList(safe, "ko")}[이] 안전해서`;
  return line`${safe.length > 0 ? line`${kindList(safe, "ko")}[이] 안전하고 ` : []}${kindList(gone, "ko")}[이] 다 보여서`;
}
const SUITS = ["만수", "통수", "삭수"];
const WINDS = ["동", "남", "서", "북"];
/** 「1삭·8만」。同じ種類が続けば「4·8만」 */
const namesOf = (faces: TileFace[]): Inline[] => (new Set(faces).size === 1 ? [tile(faces[0]!)] : join([...new Set(faces)].map((face) => [tile(face)]), "·"));
/** 切る牌と同じ牌がまだ残るときは、残りのほうだと分かるように呼ぶ */
const restOf = (faces: TileFace[], discard: TileFace | null): Inline[] => {
  const others = faces.filter((face) => face !== discard);
  if (others.length === faces.length) return namesOf(faces);
  return others.length === 0 ? line`나머지 ${tile(discard!)}` : line`${namesOf(others)}[과] 나머지 ${tile(discard!)}`;
};
const shapeOf = ({ shape, tiles: faces }: { shape: keyof typeof SHAPES; tiles: TileFace[] }): Inline[] =>
  shape === "triplet" ? line`모인 ${tile(faces[0]!)} ${num(faces.length, "枚")}` : line`${shape === "pair" ? tile(faces[0]!) : tiles(faces)} ${term(SHAPES[shape])}`;

const narrowed = (why: Narrowing | null): Inline[] => {
  switch (why?.code) {
    case "NO_HEAD": return line`몸통 후보 네 개는 찼는데 머리가 없어서, `;
    case "BROKEN": return line`${shapeOf(why)}[이] 깨져서, `;
    case "SHARED": return line`${why.isCut ? "남은 " : ""}${tile(why.tile)}[을] 두 모양에 같이 써서, `;
    default: return [];
  }
};

/** 「~하는」。二つの道を並べるときの呼び方 */
const sideOf = (subject: Subject): Inline[] => {
  switch (subject.type) {
    case "discard": return line`${tile(subject.tile)}[을] 버리는`;
    case "riichi": return subject.isTurned ? line`리치하는` : line`${tile(subject.tile)}[을] 버리고 리치하는`;
    case "dama": return subject.isTurned ? line`${term("dama")}[으로] 두는` : line`${tile(subject.tile)}[을] 버리고 ${term("dama")}[으로] 두는`;
    case "pass": return line`넘기는`;
    case "chi": return line`${tiles(subject.use)}[으로] 치하는`;
    default: return line`${NOUNS[subject.type]}하는`;
  }
};
const ROADS = { fast: "빨리 나고 싶다면", high: "높은 점수를 노린다면", even: "속도와 점수를 고루 본다면" } as const;
function fastGain(reason: FastReason | null, { percent, from }: Path): { end: Inline[]; but: Inline[] } {
  const [said, end, but] = ((): [Inline[], string, string] => {
    switch (reason?.code) {
      case undefined: return [line`날 확률이 ${from.percent}%에서 ${percent}%쯤으로 `, "올라요.", "오르지만"];
      case "MELD": return [line`몸통이 하나 `, "완성돼요.", "완성되지만"];
      case "NEARER": return [line`${needs}가 ${num(reason.from - reason.to, "枚")} `, "적어요.", "적지만"];
      case "WIDER": case "WAITS": return [line`${reason.code === "WAITS" ? line`기다리는 패` : [term("ukeire")]}가 ${num(reason.to - reason.from, "枚")} 더 `, "많아요.", "많지만"];
    }
  })();
  return { end: line`${said}${end}`, but: line`${said}${but}` };
}
function highBecause(reason: HighReason | null, { yakuOf }: Names): Inline[] {
  switch (reason?.code) {
    case undefined: return [];
    case "YAKU": return line`${yakuOf(reason.id)}[을] 노릴 수 있어서 `;
    case "DORA": return line`도라 ${tile(reason.tile)}[을] 쓸 수 있어서 `;
    case "RIICHI": return line`리치도 ${YAKU}[으로] 붙어서 `;
    case "MENZEN": return line`리치할 수 있어서 `;
  }
}
/** 比べる道では、その点数の元がなくなること */
function lowBecause(reason: HighReason | null, { yakuOf }: Names): Inline[] {
  switch (reason?.code) {
    case undefined: return [];
    case "YAKU": return line`${yakuOf(reason.id)}[이] 붙기 어려워서 `;
    case "DORA": return line`도라 ${tile(reason.tile)}[을] 쓸 수 없어서 `;
    case "RIICHI": return line`리치가 ${YAKU}[으로] 안 붙어서 `;
    case "MENZEN": return line`리치할 수 없어서 `;
  }
}

export const GUIDE_KO: GuideBook = {
  player: (name, isDealer) => (isDealer ? line`${term("oya")}인 ${name}` : line`${name}`),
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
  when: (subject, withDiscard) => (withDiscard && (subject.type === "pon" || subject.type === "chi")
    ? line`${subject.type === "chi" ? line`${tiles(subject.use)}[으로] 치하고` : line`퐁하고`} ${tile(subject.discard)}[을] 버리면` : whenOf(subject)),
  loneHonor({ tile: face, seen, isWind, isSeat, isRound }, { seat, round }) {
    const isYaku = !isWind || isSeat || isRound;
    if (!isYaku) return line`${WINDS[round]!}장의 ${WINDS[seat]!}가라서, ${tile(face)}[을] ${num(3, "枚")} 모아도 ${YAKU}[이] 안 돼요.`;
    if (seen >= 3) return line`${tile(face)}[은] ${num(seen + 1, "枚")}이 다 보여서 더는 쓸 수 없어요.`;
    const why = [...(isRound ? [`${WINDS[round]!}장`] : []), ...(isSeat ? [`${WINDS[seat]!}가`] : [])].join("의 ");
    const own = isWind ? line`${why}[이라]서 ${tile(face)}[을] 모으면 ${YAKU}[이] 되지만, ` : line`${tile(face)}[은] `;
    const out = line`${own}이미 ${num(seen, "枚")} 나와서`;
    // 「南」と「남은(残りの)」が同じ音なので、風牌では「나머지」と言う
    if (seen === 1) return isWind ? line`${out} 나머지 ${num(2, "枚")}[을] 모으기 어려워요.` : line`${out}, 남은 ${num(2, "枚")}[을] 모아 ${YAKU}[을] 만들기 어려워요.`;
    return line`${out} 이제 머리로만 쓸 수 있어요.`;
  },
  why(why, { playerOf, yakuOf }) {
    switch (why.code) {
      case "WIN": {
        const income = line`${num(why.points, "点")}[을] 얻`;
        if (why.endsGame) return line`${income}고 ${num(why.to, "着")}로 대국이 끝나요.`;
        return why.to < why.from ? line`${income}고 ${num(why.from, "着")}에서 ${num(why.to, "着")}로 올라가요.` : line`${income}어요.`;
      }
      case "FAR": return line`${num(why.shanten, "枚")}이 더 와야 ${term("tenpai")}라서, ${why.player === null ? [] : line`${playerOf(why.player)}의 `}리치에 맞설 만한 손패가 아니에요.`;
      case "COSTLY": return why.isTenpai ? line`${term("tenpai")}로 두려면 쏘이기 쉬운 ${tile(why.tile)}[을] 버려야 해요.` : line`손패를 완성해 가려면 쏘이기 쉬운 ${tile(why.tile)}[을] 버려야 해요.`;
      case "UNLIKELY": return line`날 확률에 비해 쏘일 위험이 커요.`;
      case "CALL": {
        const made = line`${isTriplet(why.meld) ? tile(why.meld[0]!) : tiles(why.meld)} ${term("mentsu")}[이] ${why.to === 0 ? "" : "바로 "}완성돼`;
        const nearer = why.to === 0 ? line`바로 ${term("tenpai")}예요.` : line`${needs}가 ${num(why.from, "枚")}에서 ${num(why.to, "枚")}으로 줄어요.`;
        if (!why.yaku) return line`${made}서, ${nearer}`;
        return why.to < why.from ? line`퐁한 ${yakuOf(why.yaku)}[이] ${YAKU}[이] 되고, ${nearer}` : line`퐁한 ${yakuOf(why.yaku)}[이] ${YAKU}[이] 돼요.`;
      }
      case "ONLY_RIICHI": return line`${YAKU}[이] 없어서, 리치해야 론할 수 있어요.`;
      case "RIICHI_POINTS": return line`리치하면 ${POINTS}가 ${num(why.from, "点")}에서 ${num(why.to, "点")}으로 높아져요.`;
      case "WAITS": return line`안 보이는 ${kindList(why.kinds, "ko")} ${num(why.count, "枚")}[을] 기다려요.`;
      case "LINKS": return line`남는 패 ${namesOf([why.tile, ...why.others])} 중에서 ${tile(why.tile)}[이] 이어질 패가 가장 적어요.`;
      case "DISTANCE": return line`${term("tenpai")}까지 ${num(why.shanten, "枚")}[이] 더 필요한 손패예요.`;
      case "SPARE": return why.isPairs ? line`${tile(why.tile)}[은] 짝이 없는 패라, 버려도 모은 또이츠는 그대로 남아요.` : line`${tile(why.tile)}[이] 빠져도 몸통과 머리가 될 모양은 그대로 남아요.`;
    }
  },
  rival(other, wider, cause, metric, names) {
    const but = wider && (wider === "tenpai" ? line`바로 ${term("tenpai")}지만, ` : wider === "nearer" ? line`${needs}는 더 적지만, ` : wider === "waits" ? line`기다리는 패는 더 많지만, ` : line`${term("ukeire")}는 더 많지만, `);
    if (Array.isArray(cause)) return line`${whenOf(other)} ${but ?? []}${cause}`;
    if (cause?.code === "STAYS") return line`${evenIf(other)} ${GUIDE_KO.cause(cause, names).end}`;
    const turn = metric === "win" ? "날 확률이 낮아져요." : metric === "points" ? line`${POINTS}가 낮아져요.` : metric === "dealIn" ? "쏘일 위험이 커져요." : null;
    if (!cause) return turn ? line`${whenOf(other)} ${but ?? []}${turn}` : line`${whenOf(other)} ${but ?? []}날 확률과 ${POINTS}는 크게 다르지 않아요.`;
    const said = GUIDE_KO.cause(cause, names);
    // 鳴けば必ず面前は崩れるので、それで何が下がるのかまで言う
    return cause.code === "NO_RIICHI" && turn ? line`${whenOf(other)} ${but ?? []}${said.and}${turn}` : line`${whenOf(other)} ${but ?? []}${said.end}`;
  },
  alike: (other) => line`${evenIf(other)} 날 확률과 ${POINTS}는 거의 비슷해요.`,
  balance: (other, isClose) => (isClose ? line`${evenIf(other)} 이번 국에서 따는 점수와 잃는 점수를 합친 평균은 거의 같아요.`
    : line`${whenOf(other)} 따는 점수에서 잃는 점수를 뺀 이번 국 평균이 낮아져요.`),
  road(road, subject, isRiskier) {
    const way = subject.type === "pon" ? line`퐁하고 ${tile(subject.discard)}` : subject.type === "chi" ? line`${tiles(subject.use)}[으로] 치하고 ${tile(subject.discard)}` : line`${sideOf(subject)} 쪽`;
    return line`${ROADS[road]} ${way}${isRiskier ? "인데, 쏘일 위험도 커져요." : "[이에요]."}`;
  },
  gain(path, names) {
    const risk = "쏘일 위험도 커져요.";
    if (path.road === "fast") {
      const { end, but } = fastGain(path.reason, path);
      return path.isRiskier ? line`${but}, ${risk}` : end;
    }
    return line`${highBecause(path.reason, names)}${num(path.from.points, "点")}이 ${num(path.points, "点")}쯤으로 ${path.isRiskier ? line`오르지만, ${risk}` : "올라요."}`;
  },
  costlyRoad({ road, percent, points, from, isRiskier }, subject) {
    const chance = line`날 확률은 ${from.percent}%에서 ${percent}%`;
    const score = line`점수는 ${num(from.points, "点")}에서 ${num(points, "点")}`;
    const [up, down] = road === "fast" ? [chance, score] : [score, chance];
    return line`${ROADS[road]} ${sideOf(subject)} 길도 있어요. ${up}${road === "fast" ? "로" : "으로"} 오르지만, ${down}쯤으로 ${isRiskier ? "줄고 쏘일 위험도 커져요." : "줄어요."}`;
  },
  place({ by, place, otherIs, reason, lead }, other, names) {
    const now = lead ? line`지금 ${placeName(2)}와 ${num(lead.gap, "点")} 차로 ${placeName(1)}예요. ${lead.isEnough ? line`싸게 나도 ${placeName(1)}로 끝나요. ` : []}` : [];
    const but = otherIs === "fast" && by !== "win" ? "날 확률은 올라도, " : otherIs === "high" && by !== "points" ? "점수는 올라도, " : null;
    const goal = place === 1 ? line`${placeName(1)} 하기는` : place === 2 ? line`${placeName(2)} 안에 들기는` : line`${placeName(4)}를 피하기는`;
    const loss = { points: line`${but ? [] : lowBecause(reason, names)}필요한 점수에는 닿기 어려워져요.`, win: line`날 확률이 낮아져요.`, dealIn: line`쏘여서 순위가 내려가기 쉬워져요.`, place: line`${goal} 더 어려워져요.`, even: line`몇 위로 끝날지는 거의 비슷해요.` }[by];
    return line`${now}${whenOf(other)} ${but ?? []}${loss}`;
  },
  chase({ place, ron, direct, reach, usual, isTsumoEnough, isDirectEnough, isAny, tsumo }, isDealer) {
    const rank = placeName(place);
    if (ron === null) return direct === null ? line`한 번 나는 것만으로는 ${rank}까지 못 올라가요.` : line`${rank}를 하려면 지금 ${rank}에게 ${num(direct, "点")} 이상으로 론해야 해요.`;
    if (isAny && ron <= CHEAPEST) return line`싸게 나도 ${rank}로 끝나요.`;
    const need = line`${rank}를 하려면 론으로 ${num(ron, "点")} 이상이 필요해요.`;
    if (reach === null) return need;
    if (reach === "sure" || reach === "often") return line`${need} 이 손패로 나면 대개 ${rank}예요.`;
    if (isTsumoEnough) return line`${need} 쯔모면 합계 ${num(tsumo!, "点")}부터 돼요.`;
    if (isDirectEnough) return line`${need} 지금 ${rank}에게 론하면 ${num(direct!, "点")}부터 돼요.`;
    const hand = line`${need} 이 손패는 ${usual !== null && usual < ron ? line`보통 ${num(usual, "点")}쯤이라 ` : []}`;
    if (isDealer) return line`${hand}부족해도, 나면 ${term("oya")}[을] 이어 가요.`;
    return line`${hand}${reach === "rare" ? "도라나 역이 더 붙어야 해요." : "부족해요."}`;
  },
  merit(merit, { yakuOf }) {
    switch (merit.code) {
      case "HONOR": {
        const { tile: face, seen, isWind, isSeat, isRound } = merit.honor;
        if (isWind && !isSeat && !isRound) return clause(line`${tile(face)}[은] 모아도 ${YAKU}[이] 안 `, "되", "돼요");
        if (seen >= 3) return clause(line`${tile(face)}[은] ${num(seen + 1, "枚")}이 다 보여서 더는 쓸 수 `, "없", "없어요");
        if (seen === 1) return { and: line`${tile(face)}[은] 이미 ${num(1, "枚")} 나와서 모으기 어렵고, `, but: line`${tile(face)}[은] 이미 ${num(1, "枚")} 나와서 모으기 어렵지만, `, end: line`${tile(face)}[은] 이미 ${num(1, "枚")} 나와서 모으기 어려워요.` };
        return clause(line`${tile(face)}[은] 이미 ${num(seen, "枚")} 나와서 머리로만 쓸 수 `, "있", "있어요");
      }
      case "VALUE_KEPT": return merit.isMade ? clause(line`${tile(merit.yaku)}[으로] ${YAKU}[이] 이미 있어서 울어도 날 수 `, "있", "있어요") : clause(line`남은 ${tile(merit.yaku)}[을] 퐁하면 ${YAKU}[이] `, "되", "돼요");
      case "ISOLATED": return clause(line`다른 패와 안 이어진 패라 버려도 모양이 `, "안 깨지", "안 깨져요");
      case "WIDEST": return clause(line`${term("ukeire")} ${num(merit.count, "枚")}[을] 그대로 받을 수 `, "있", "있어요");
      case "WAITS": return clause(line`안 보이는 ${kindList(merit.kinds, "ko")} ${num(merit.count, "枚")}[을] `, "기다리", "기다려요");
      case "WIDER": return clause(line`${term("ukeire")}가 ${num(merit.from, "枚")}에서 ${num(merit.to, "枚")}으로 `, "늘", "늘어요");
      case "NEARER": return clause(line`${needs}가 추천보다 ${num(merit.count, "枚")} `, "적", "적어요");
      case "YAKU_MADE": return clause(line`퐁한 ${yakuOf(merit.id)}[이] ${YAKU}[이] `, "되", "돼요");
    }
  },
  cause(cause, { yakuOf }) {
    switch (cause.code) {
      case "YAKU": return cause.isLost ? clause(line`${yakuOf(cause.id)}[은] 노릴 수 `, "없", "없어요") : clause(line`${yakuOf(cause.id)}[이] 붙기 `, "어려워지", "어려워져요");
      case "LEFT": return clause(line`${yakuOf(cause.id)}에 못 쓰는 ${tile(cause.tile)}[이] `, "남", "남아요");
      case "DORA": return clause(line`도라 ${tile(cause.tile)}[을] 쓸 수 `, "없", "없어요");
      case "TILES": return clause(line`${kindList(cause.kinds, "ko")}[을] 받을 수 없게 `, "되", "돼요");
      case "FURITEN": return clause(line`${term("furiten")}이라 론할 수 `, "없", "없어요");
      case "NO_WAITS": return clause(line`기다리는 패가 하나도 안 `, "남", "남아요");
      case "NO_YAKU": return clause(line`${YAKU}[이] 없어서 론할 수 `, "없", "없어요");
      case "LATER_WAITS": return clause(line`${term("tenpai")}했을 때 기다리는 패가 `, "적어지", "적어져요");
      case "FEWER": return clause(line`${narrowed(cause.why)}${cause.isWait ? line`기다리는 패` : [term("ukeire")]}[이] ${num(cause.from, "枚")}에서 ${num(cause.to, "枚")}으로 `, "줄", "줄어요");
      case "FARTHER": {
        const lost = cause.broken && (cause.remake?.code === "SET" && cause.broken.shape === "run" ? tiles(cause.broken.tiles) : shapeOf(cause.broken));
        const why = !lost ? [] : cause.remake ? line`${lost}[이] 깨져 ${remade(cause.remake)}, ` : line`${lost}[이] 깨져서, `;
        return cause.from === 0 ? clause(line`${why}${term("tenpai")}가 `, "무너지", "무너져요")
          : clause(line`${why}${needs}가 ${num(cause.from, "枚")}에서 ${num(cause.to, "枚")}으로 `, "늘", "늘어요");
      }
      case "BROKEN": return clause(line`${shapeOf(cause)}[이] `, "깨지", "깨져요");
      case "NARROW": return clause(line`${term("ukeire")}가 ${num(cause.count, "枚")}밖에 `, "없", "없어요");
      case "NO_OPEN_YAKU": return clause(line`만들 수 있는 ${YAKU}[이] 거의 `, "없", "없어요");
      case "PON": return clause(line`${tile(cause.tile)}[을] 퐁해서 ${YAKU}[을] 만들 수 없게 `, "되", "돼요");
      case "NO_RIICHI": return clause(line`${term("menzen")}이 깨져서 리치할 수 `, "없", "없어요");
      case "STAYS": return { and: line`${needs}가 ${num(cause.shanten, "枚")} 그대로고, `, but: line`${needs}가 ${num(cause.shanten, "枚")} 그대로지만, `, end: line`${needs}가 ${num(cause.shanten, "枚")} 그대로예요.` };
      case "LAST": return clause(line`${tile(cause.tile)}[이] ${cause.count === 0 ? "더는 안" : line`${num(cause.count, "枚")}밖에 안`} `, "남", "남아요");
      case "LOCKED": return clause(line`나중에 내릴 수 `, "없", "없어요");
      case "STICK_PLACE": return clause(line`${term("riichiStick")} 때문에 바로 ${num(cause.place, "着")}로 `, "내려가", "내려가요");
      case "ENDS_GAME": return clause(line`${num(cause.place, "着")}로 대국이 `, "끝나", "끝나요");
      case "MISS_WIN": return clause(line`지금 얻을 수 있는 ${num(cause.points, "点")}[을] `, "놓치", "놓쳐요");
    }
  },
  risk(risk, best, names) {
    const listOf = (players: PlayerIndex[]) => join(players.map((player) => names.playerOf(player)), "·");
    if (risk.code === "SAFE") {
      const [{ player, by }, ...others] = risk.safe as [Safety, ...Safety[]];
      const all = others.length > 0 ? line`리치한 사람 모두에게` : line`${names.playerOf(player)}에게도`;
      // 字牌は、四枚見えていれば、だれが切ったかに関わらず国士無双にしか当たらない
      const isGone = risk.safe.every((each) => each.by === "NO_SHAPE") || (isHonor(kindOf(risk.tile)) && risk.safe.some((each) => each.by === "NO_SHAPE"));
      if (isGone) return line`${tile(risk.tile)} ${num(4, "枚")}이 다 보${isHonor(kindOf(risk.tile)) ? "여서" : "이고 이어질 모양도 안 남아서"}, ${risk.canBeKokushi ? line`국사무쌍이 아니면 ` : []}${others.length > 0 ? line`리치한 사람 누구에게도` : line`${names.playerOf(player)}에게`} 안 쏘여요.`;
      if (others.length > 0) return line`${all} 안전한 패예요.`;
      return by === "OWN" ? line`${names.playerOf(player)}[이] 이미 버린 패라 안 쏘여요.` : line`리치 뒤에 나왔는데 안 쏘인 패라, ${all} 안전해요.`;
    }
    const isSafeTo = risk.safe.length > 0 && line`${listOf(risk.safe.map(({ player }) => player))}에게는 안전`;
    const worse = best && line`${best.type === "discard" ? [tile(best.tile)] : nounOf(best)}보다 더 위험해요.`;
    const [hit, ...others] = risk.hits as [Threat, ...Threat[]];
    if (others.length > 0) {
      if (!risk.isLeast) return line`${isSafeTo ? line`${isSafeTo}하지만, ` : []}${exposedTo(risk, names)}`;
      return line`${isSafeTo ? line`${isSafeTo}하고, ` : []}${everyone(risk, names)}에게 쏘일 수 있지만, 손패 중에서는 가장 덜 위험해요.`;
    }
    const who = names.playerOf(hit.player);
    if (risk.crowd) {
      const { suit, waits, gone, few, safe } = risk.crowd;
      const namesOfSuits = (suits: number[]) => suits.map((each) => SUITS[each]).join("·");
      const blocked = few.length === 0 ? line`${namesOfSuits(gone)}[은] 다 막혀서` : gone.length === 0 ? line`${namesOfSuits(few)}[은] 거의 막혀서` : line`${namesOfSuits(gone)}[은] 다, ${namesOfSuits(few)}[은] 거의 막혀서`;
      const left = few.length === 0 ? line`${SUITS[suit]!}뿐이에요.` : line`대부분 ${SUITS[suit]!}예요.`;
      const hits = line`${join(waits.map((each) => [tiles(each.map(faceOf))]), " · ")}에 걸`;
      const contrast = best?.type === "discard" && safe ? line`리지만, ${tile(best.tile)}[은] ${safe === "OWN" ? line`${who}[이] 버린 패라` : "리치 뒤에 통과된 패라"} 안전해요.` : worse ? line`려서 ${worse}` : "려요.";
      return line`${blocked}, ${who}에게 남은 ${term("ryanmen")} 대기는 ${left} ${tile(risk.tile)}[은] ${hits}${contrast}`;
    }
    const cleared = clearedBy(hit);
    if (isSafeTo && cleared && !risk.isLeast && hit.isRiichi) return line`${isSafeTo}하고, ${who}에게는 ${cleared} ${term("ryanmen")}에는 안 쏘여도, ${formsOf(hit)}에는 쏘일 수 있어요.`;
    const lead = isSafeTo ? line`${isSafeTo}하${risk.isLeast ? "고" : "지만"}, ` : [];
    const spot = line`${lead}${hit.isRiichi ? line`${who}의 ${formsOf(hit)}에` : line`${CALLS[hit.melds]!} 운 ${who}[은] ${term("tenpai")}일 수 있고, ${formsOf(hit)}에`}`;
    if (risk.isLeast) return line`${spot}${cleared || isSafeTo ? "는" : ""} 쏘일 수 있지만, 손패 중에서는 가장 덜 위험해요.`;
    if (cleared && !isSafeTo) return worse ? line`${cleared} ${term("ryanmen")}에는 안 쏘여도, ${spot}는 쏘일 수 있어서 ${worse}` : line`${spot}는 쏘일 수 있지만, ${cleared} ${term("ryanmen")}에는 안 쏘여요.`;
    return worse ? line`${spot}${isSafeTo ? "는 쏘일 수 있어서 " : " 쏘일 수 있고, "}${worse}` : line`${spot}${isSafeTo ? "는" : ""} 쏘일 수 있어요.`;
  },
  risky: line`쏘일 위험이 커요.`,
  exposed: (danger, names) => exposedTo(danger, names),
  noDiscard: line`이번 차례에는 패를 안 버려서, 쏘일 일이 없어요.`,
  safeLeft: (count) => line`이 뒤에 버릴 안전한 패도 ${num(count, "枚")} 있어요.`,
  hopes(hopes, discard) {
    const listOf = (each: typeof hopes) => join(each.map(({ name }) => name), "·");
    if (hopes.every(({ isSure }) => isSure)) return clause(line`${listOf(hopes)}[이] `, "붙", "붙어요");
    const [free, blocked] = [hopes.filter(({ blockers }) => blockers.length === 0), hopes.filter(({ blockers }) => blockers.length > 0)];
    const ready = free.length > 0 ? line`${listOf(free)}[을] ` : [];
    if (blocked.length === 0) return clause(line`${ready}노릴 수 `, "있", "있어요");
    const also = line`${restOf(blocked.flatMap(({ blockers }) => blockers), discard)}까지 버리면 ${listOf(blocked)}도 노릴 수 `;
    return clause(free.length > 0 ? line`${ready}노릴 수 있고, ${also}` : also, "있", "있어요");
  },
  chance({ than, points, reason }, percent, best, isMoved, names) {
    if (than === "fold") return line`그다음부터는 내리는 쪽이 나아요.`;
    const turn = points && (points === "more" ? "높아져요." : "낮아져요.");
    if (than === "same") {
      const alike = line`날 확률은 ${best.type === "discard" ? line`${tile(best.tile)}[을] 버릴 때` : nounOf(best)}[과] 비슷`;
      return turn ? line`${alike}하지만 ${POINTS}가 ${turn}` : line`${alike}해요.`;
    }
    if (percent === 0) return line`날 확률은 1%도 안 돼요.`;
    if (than === "own") return line`${because(reason, names)}이번 국에 날 확률은 ${percent}%쯤이에요.`;
    const [verb, isUp] = than === "more" ? ["높아", true] : ["낮아", false];
    const spot = isMoved ? line`날 확률은 ${percent}%쯤으로 ` : line`날 확률은 조금 `;
    if (!points) return line`${spot}${verb}져요.`;
    return isUp === (points === "more") ? line`${spot}${verb}지고, ${POINTS}도 ${turn!}` : line`${spot}${verb}지지만, ${POINTS}는 ${turn!}`;
  },
  label: { balance: term("balance"), highPoints: term("highPoints"), highChance: term("highChance") },
  kan({ before, after, losesRiichi }) {
    const isSame = after.shanten === before.shanten;
    const [from, to] = [num(before.ukeire.total, "枚"), num(after.ukeire.total, "枚")];
    const what = after.shanten === 0 ? line`기다리는 패` : [term("ukeire")];
    return [
      line`깡은 추천을 계산하지 않아요.`,
      !isSame ? after.shanten === 0 ? line`깡하면 바로 ${term("tenpai")}예요.`
        : before.shanten === 0 ? line`깡하면 ${term("tenpai")}가 깨져서 ${num(after.shanten, "枚")}이 더 필요해져요.`
        : line`깡하면 ${needs}가 ${num(before.shanten, "枚")}에서 ${num(after.shanten, "枚")}으로 ${after.shanten > before.shanten ? "늘어요" : "줄어요"}.`
        : before.ukeire.total === after.ukeire.total ? line`깡해도 ${what}[은] ${to} 그대로예요.` : line`깡하면 ${what}[이] ${from}에서 ${to}[으로] ${after.ukeire.total > before.ukeire.total ? "늘어요" : "줄어요"}.`,
      ...(losesRiichi ? [line`손패를 공개하니 리치할 수 없게 돼요.`] : []),
    ];
  },
};

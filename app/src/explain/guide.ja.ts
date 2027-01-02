import type { PlayerIndex, TileFace } from "@contract";
import { isSameForms, worstOf } from "../advisor/danger";
import { sujiOf } from "../advisor/ryanmen";
import { faceOf, isHonor, kindOf } from "../advisor/tiles";
import type { Danger, FastReason, HighReason, Remake, Safety, Threat, WaitShape, WinReason, Narrowing } from "../advisor/types";
import type { Clause, GuideBook, Names, Path, Subject } from "./guide";
import { join, kindList, line, num, term, tile, tiles } from "./inline";
import { placeName, shapeName } from "./names";
import type { Inline } from "./types";

const SHAPES = { pair: "toitsu", triplet: "kootsu", run: "mentsu", ryanmen: "ryanmen", kanchan: "kanchan", penchan: "penchan" } as const;
/** 親と子の、いちばん安いロンのうち高いほう */
const CHEAPEST = 1500;
const CALLS = ["", "一度", "二度", "三度", "四度"];
const NOUNS = { pass: "スルー", pon: "ポン", ron: "ロン", tsumo: "ツモ" } as const;
const YAKU = term("yaku");
const POINTS = term("expectedPoints");
const nounOf = (subject: Subject): Inline[] => {
  switch (subject.type) {
    case "discard": return line`${tile(subject.tile)}切り`;
    case "riichi": return subject.isTurned ? line`リーチ` : line`${tile(subject.tile)}切りリーチ`;
    case "dama": return subject.isTurned ? [term("dama")] : line`${tile(subject.tile)}切りの${term("dama")}`;
    case "chi": return line`${tiles(subject.use)}のチー`;
    default: return line`${NOUNS[subject.type]}`;
  }
};
const whenOf = (subject: Subject): Inline[] => {
  switch (subject.type) {
    case "discard": return line`${tile(subject.tile)}を切ると`;
    case "riichi": return subject.isTurned ? line`リーチすると` : line`${tile(subject.tile)}を切ってリーチすると`;
    case "dama": return subject.isTurned ? line`${term("dama")}にすると` : line`${tile(subject.tile)}を切って${term("dama")}にすると`;
    case "chi": return line`${tiles(subject.use)}でチーすると`;
    default: return line`${NOUNS[subject.type]}すると`;
  }
};
const evenIf = (subject: Subject): Inline[] => {
  switch (subject.type) {
    case "discard": return line`${tile(subject.tile)}を切っても`;
    case "riichi": return subject.isTurned ? line`リーチしても` : line`${tile(subject.tile)}を切ってリーチしても`;
    case "dama": return subject.isTurned ? line`${term("dama")}にしても` : line`${tile(subject.tile)}を切って${term("dama")}にしても`;
    case "chi": return line`${tiles(subject.use)}でチーしても`;
    default: return line`${NOUNS[subject.type]}しても`;
  }
};
/** 動詞の「ます」の前までと、続けるときの形。「増え」なら、増え、増えますが、増えます。 */
const verb = (before: Inline[], stem: string, and = stem): Clause => ({ and: line`${before}${and}、`, but: line`${before}${stem}ますが、`, end: line`${before}${stem}ます。` });
/** 「〜できない」のように、ませんで終わる形 */
const cannot = (before: Inline[], stem: string): Clause => ({ and: line`${before}${stem}ず、`, but: line`${before}${stem}ませんが、`, end: line`${before}${stem}ません。` });
const isRun = ({ shape }: { shape: WaitShape }) => shape === "kanchan" || shape === "penchan";

/** まだ当たりうる形。「25筒か58筒の両面待ち」「13索のカンチャン・シャンポン・単騎」 */
const formsOf = ({ holds, shapes }: Threat): Inline[] => (holds.length > 0
  ? line`${join(holds.map((hold) => [tiles(sujiOf(hold).map(faceOf))]), "か")}の${term("ryanmen")}待ち`
  : join(shapes.map((each) => (isRun(each) ? line`${tiles(each.holds.map(faceOf))}の${shapeName(each.shape)}` : [shapeName(each.shape)])), "・"));
/** 当たりうる二人以上の呼び方 */
const everyone = ({ hits }: Danger, { playerOf }: Names): Inline[] => (hits.length > 2 ? line`3人全員`
  : line`${playerOf(hits[0]!.player)}と${playerOf(hits[1]!.player)}の両方`);
/** 当たりうる人の全員と、いちばん当たりやすい形 */
function exposedTo(danger: Danger, names: Names): Inline[] {
  const { hits } = danger;
  const spots = hits.map((hit) => line`${names.playerOf(hit.player)}の${formsOf(hit)}`);
  if (hits.length === 1) return line`${spots[0]!}に当たることがあります。`;
  if (isSameForms(danger)) return line`${hits.length > 2 ? "3人全員" : line`${names.playerOf(hits[0]!.player)}と${names.playerOf(hits[1]!.player)}`}の${formsOf(hits[0]!)}に当たることがあります。`;
  const worst = worstOf(danger);
  if (worst) return line`${everyone(danger, names)}に当たることがあり、${names.playerOf(worst.player)}の${formsOf(worst)}が最も危険です。`;
  return hits.length === 2 && hits.every(({ holds }) => holds.length > 0) ? line`${spots[0]!}と、${spots[1]!}に当たることがあります。` : line`${everyone(danger, names)}に当たることがあります。`;
}
/** 両面には当たらない理由 */
function clearedBy({ cleared }: Threat): Inline[] | null {
  if (!cleared) return null;
  const { safe, gone } = cleared;
  if (gone.length === 0) return line`${kindList(safe, "ja")}が安全なので、`;
  return line`${safe.length > 0 ? line`${kindList(safe, "ja")}が安全で、` : []}${kindList(gone, "ja")}がすべて見えているので、`;
}
/** テンパイまでに要る枚数は、遠い、近いと言わず、この主語に前と後の枚数を続ける */
const needs = line`${term("tenpai")}までに必要な牌`;
const isTriplet = (faces: TileFace[]) => new Set(faces.map(kindOf)).size === 1;
function remade(remake: Remake): Inline[] {
  if (remake.code === "VALUE") return line`、${tile(remake.tile)}を${term("jantou")}にすると${YAKU}にならず`;
  return line`${remake.code === "HEAD" ? term("jantou") : term("mentsu")}を作り直すことになり`;
}
/** 確率の文の前に置く理由 */
function because(reason: WinReason | null, { playerOf }: Names): Inline[] {
  switch (reason?.code) {
    case undefined: return [];
    case "DISTANCE": return line`${term("tenpai")}まであと${num(reason.count, "枚")}必要なので、`;
    case "DRAWS": return line`ツモがあと${reason.count}回くらいしかないので、`;
    case "RIICHI": return line`${reason.player === null ? "リーチした人たち" : line`リーチした${playerOf(reason.player)}`}が先にアガることもあるので、`;
    case "TILES": {
      const what = reason.isWait ? line`待ちの牌` : [term("ukeire")];
      return reason.isMany ? line`${what}が${num(reason.count, "枚")}と多いので、` : line`${what}が${num(reason.count, "枚")}しかないので、`;
    }
  }
}
const SUITS = ["萬子", "筒子", "索子"];
const WINDS = ["東", "南", "西", "北"];
/** 「1索・8萬」 */
const namesOf = (faces: TileFace[]): Inline[] => join([...new Set(faces)].map((face) => [tile(face)]), "・");
/** 切る牌と同じ牌がまだ残るときは、残りのほうだと分かるように呼ぶ */
const restOf = (faces: TileFace[], discard: TileFace | null): Inline[] => {
  const others = faces.filter((face) => face !== discard);
  if (others.length === faces.length) return namesOf(faces);
  return others.length === 0 ? line`残りの${tile(discard!)}` : line`${namesOf(others)}と残りの${tile(discard!)}`;
};
const shapeOf = ({ shape, tiles: faces }: { shape: keyof typeof SHAPES; tiles: TileFace[] }): Inline[] =>
  shape === "triplet" ? line`そろった${tile(faces[0]!)}${num(faces.length, "枚")}` : line`${shape === "pair" ? tile(faces[0]!) : tiles(faces)}の${term(SHAPES[shape])}`;

const narrowed = (why: Narrowing | null): Inline[] => {
  switch (why?.code) {
    case "NO_HEAD": return line`${term("mentsu")}の候補は四つあっても${term("jantou")}がないので、`;
    case "BROKEN": return line`${shapeOf(why)}が崩れて、`;
    case "SHARED": return line`${why.isCut ? "残る" : ""}${tile(why.tile)}を二つの形で同時に使うので、`;
    default: return [];
  }
};

const sideOf = (subject: Subject): Inline[] => {
  switch (subject.type) {
    case "discard": return line`${tile(subject.tile)}を切る`;
    case "riichi": return subject.isTurned ? line`リーチする` : line`${tile(subject.tile)}を切ってリーチする`;
    case "dama": return subject.isTurned ? line`${term("dama")}にする` : line`${tile(subject.tile)}を切って${term("dama")}にする`;
    case "pass": return line`見送る`;
    case "chi": return line`${tiles(subject.use)}でチーする`;
    default: return line`${NOUNS[subject.type]}する`;
  }
};
const ROADS = { fast: "早くアガりたいなら", high: "高い点数を狙うなら", even: "速さと点数の両方を見るなら" } as const;
function fastGain(reason: FastReason | null, { percent, from }: Path): Inline[] {
  switch (reason?.code) {
    case undefined: return line`アガれる確率が${from.percent}%から${percent}%くらいに上がります`;
    case "MELD": return line`${term("mentsu")}が一つできます`;
    case "NEARER": return line`${needs}が${num(reason.from - reason.to, "枚")}少なくなります`;
    case "WIDER": case "WAITS": return line`${reason.code === "WAITS" ? line`待ちの牌` : [term("ukeire")]}が${num(reason.to - reason.from, "枚")}多くなります`;
  }
}
function highBecause(reason: HighReason | null, { yakuOf }: Names): Inline[] {
  switch (reason?.code) {
    case undefined: return [];
    case "YAKU": return line`${yakuOf(reason.id)}を狙えるので、`;
    case "DORA": return line`ドラの${tile(reason.tile)}を使えるので、`;
    case "RIICHI": return line`リーチも${YAKU}に付くので、`;
    case "MENZEN": return line`リーチできるので、`;
  }
}
/** 比べる道では、その点数の元がなくなること */
function lowBecause(reason: HighReason | null, { yakuOf }: Names): Inline[] {
  switch (reason?.code) {
    case undefined: return [];
    case "YAKU": return line`${yakuOf(reason.id)}が付きにくく、`;
    case "DORA": return line`ドラの${tile(reason.tile)}を使えず、`;
    case "RIICHI": return line`リーチが${YAKU}に付かず、`;
    case "MENZEN": return line`リーチできず、`;
  }
}

export const GUIDE_JA: GuideBook = {
  player: (name, isDealer) => (isDealer ? line`${term("oya")}の${name}` : line`${name}`),
  recommend(subject, { isFold, isCallChoice }) {
    const fold = line`${term("ori")}るのがおすすめです。`;
    switch (subject.type) {
      case "riichi": return line`${tile(subject.tile)}切りリーチを推奨します。`;
      case "dama": return line`${tile(subject.tile)}を切って${isFold ? fold : line`${term("dama")}にするのがおすすめです。`}`;
      case "pon": return line`ポンして${tile(subject.discard)}を${isFold ? line`切り、${fold}` : "切るのがおすすめです。"}`;
      case "chi": return line`${tiles(subject.use)}でチーして${tile(subject.discard)}を${isFold ? line`切り、${fold}` : "切るのがおすすめです。"}`;
      case "pass": return isFold ? line`${isCallChoice ? "鳴かずに" : "見送って"}${fold}` : line`${isCallChoice ? "鳴かない" : "見送る"}のがおすすめです。`;
      default: return isFold && subject.type === "discard" ? line`${tile(subject.tile)}を切って${fold}` : line`${nounOf(subject)}を推奨します。`;
    }
  },
  when: (subject, withDiscard) => (withDiscard && (subject.type === "pon" || subject.type === "chi")
    ? line`${subject.type === "chi" ? line`${tiles(subject.use)}でチーして` : line`ポンして`}${tile(subject.discard)}を切ると` : whenOf(subject)),
  loneHonor({ tile: face, seen, isWind, isSeat, isRound }, { seat, round }) {
    const isYaku = !isWind || isSeat || isRound;
    if (!isYaku) return line`${WINDS[round]!}場の${WINDS[seat]!}家なので、${tile(face)}は${num(3, "枚")}集めても${YAKU}になりません。`;
    if (seen >= 3) return line`${tile(face)}は${num(seen + 1, "枚")}とも見えていて、もう使えません。`;
    const why = [...(isRound ? [`${WINDS[round]!}場`] : []), ...(isSeat ? [`${WINDS[seat]!}家`] : [])].join("の");
    const out = line`${isWind ? line`${why}なので${tile(face)}は集めれば${YAKU}になりますが、` : line`${tile(face)}は`}すでに${num(seen, "枚")}出ていて、`;
    if (seen === 1) return line`${out}残りの${num(2, "枚")}を集め${isWind ? "" : line`て${YAKU}にす`}るのは難しいです。`;
    return line`${out}もう雀頭にしか使えません。`;
  },
  why(why, { playerOf, yakuOf }) {
    switch (why.code) {
      case "WIN": {
        const income = line`${num(why.points, "点")}を得`;
        if (why.endsGame) return line`${income}て、${num(why.to, "着")}で対局が終わります。`;
        return why.to < why.from ? line`${income}て、${num(why.from, "着")}から${num(why.to, "着")}に上がります。` : line`${income}ます。`;
      }
      case "FAR": return line`${term("tenpai")}まであと${num(why.shanten, "枚")}必要なので、${why.player === null ? [] : line`${playerOf(why.player)}の`}リーチに向かえる手牌ではありません。`;
      case "COSTLY": return why.isTenpai ? line`${term("tenpai")}を保つには、危ない${tile(why.tile)}を切らなければなりません。` : line`手牌をそろえていくには、危ない${tile(why.tile)}を切らなければなりません。`;
      case "UNLIKELY": return line`アガれる確率に比べて、${term("houjuu")}の危険が大きすぎます。`;
      case "CALL": {
        const made = line`${isTriplet(why.meld) ? tile(why.meld[0]!) : tiles(why.meld)}の${term("mentsu")}が${why.to === 0 ? "" : "すぐに"}そろい`;
        const nearer = why.to === 0 ? line`すぐに${term("tenpai")}です。` : line`${needs}が${num(why.from, "枚")}から${num(why.to, "枚")}に減ります。`;
        if (!why.yaku) return line`${made}、${nearer}`;
        return why.to < why.from ? line`ポンした${yakuOf(why.yaku)}が${YAKU}になり、${nearer}` : line`ポンした${yakuOf(why.yaku)}が${YAKU}になります。`;
      }
      case "ONLY_RIICHI": return line`${YAKU}がないので、リーチしないとロンできません。`;
      case "RIICHI_POINTS": return line`リーチすると、${POINTS}が${num(why.from, "点")}から${num(why.to, "点")}に上がります。`;
      case "WAITS": return line`見えていない${kindList(why.kinds, "ja")}${num(why.count, "枚")}を待ちます。`;
      case "LINKS": return line`余っている${namesOf([why.tile, ...why.others])}のうち、つながる牌が最も少ないのは${tile(why.tile)}です。`;
      case "DISTANCE": return line`${term("tenpai")}まであと${num(why.shanten, "枚")}必要な手牌です。`;
      case "SPARE": return why.isPairs ? line`${tile(why.tile)}は対になっていないので、切っても集めた${term("toitsu")}はそのまま残ります。` : line`${tile(why.tile)}がなくても、${term("mentsu")}と${term("jantou")}になる形はそのまま残ります。`;
    }
  },
  rival(other, wider, cause, metric, names) {
    const but = wider && (wider === "tenpai" ? line`すぐに${term("tenpai")}ですが、` : wider === "nearer" ? line`${needs}は少なくなりますが、` : wider === "waits" ? line`待ちの牌は多くなりますが、` : line`${term("ukeire")}は多くなりますが、`);
    const lead = line`${whenOf(other)}、${but ?? []}`;
    if (Array.isArray(cause)) return line`${lead}${cause}`;
    if (cause?.code === "STAYS") return line`${evenIf(other)}、${GUIDE_JA.cause(cause, names).end}`;
    const turn = metric === "win" ? "アガれる確率が下がります。" : metric === "points" ? line`${POINTS}が下がります。` : metric === "dealIn" ? line`${term("houjuu")}しやすくなります。` : null;
    if (!cause) return line`${lead}${turn ?? line`アガれる確率と${POINTS}は大きく変わりません。`}`;
    const said = GUIDE_JA.cause(cause, names);
    // 鳴けば必ず面前は崩れるので、それで何が下がるのかまで言う
    return cause.code === "NO_RIICHI" && turn ? line`${lead}${said.and}${turn}` : line`${lead}${said.end}`;
  },
  alike: (other) => line`${evenIf(other)}、アガれる確率と${POINTS}はほとんど同じです。`,
  balance: (other, isClose) => (isClose ? line`${evenIf(other)}、この局で得る点と失う点を合わせた平均はほとんど同じです。`
    : line`${whenOf(other)}、得る点から失う点を引いたこの局の平均が下がります。`),
  road(road, subject, isRiskier) {
    const way = subject.type === "pon" ? line`ポンして${tile(subject.discard)}` : subject.type === "chi" ? line`${tiles(subject.use)}でチーして${tile(subject.discard)}` : nounOf(subject);
    return line`${ROADS[road]}、${way}です${isRiskier ? line`が、${term("houjuu")}もしやすくなります。` : "。"}`;
  },
  gain(path, names) {
    const said = path.road === "fast" ? fastGain(path.reason, path) : line`${highBecause(path.reason, names)}${num(path.from.points, "点")}が${num(path.points, "点")}くらいに上がります`;
    return line`${said}${path.isRiskier ? line`が、${term("houjuu")}もしやすくなります。` : "。"}`;
  },
  costlyRoad({ road, percent, points, from, isRiskier }, subject) {
    const chance = line`アガれる確率は${from.percent}%から${percent}%`;
    const score = line`点数は${num(from.points, "点")}から${num(points, "点")}`;
    const [up, down] = road === "fast" ? [chance, score] : [score, chance];
    return line`${ROADS[road]}、${sideOf(subject)}道もあります。${up}に上がりますが、${down}くらいに下が${isRiskier ? line`り、${term("houjuu")}もしやすくなります。` : "ります。"}`;
  },
  place({ by, place, otherIs, reason, lead }, other, names) {
    const now = lead ? line`いま${num(2, "着")}と${num(lead.gap, "点")}差の${placeName(1)}です。${lead.isEnough ? line`安くアガっても${placeName(1)}で終わります。` : []}` : [];
    const but = otherIs === "fast" && by !== "win" ? "アガれる確率は上がっても、" : otherIs === "high" && by !== "points" ? "点数は上がっても、" : null;
    const goal = place === 1 ? line`${placeName(1)}は取りにくく` : place === 2 ? line`${num(2, "着")}以内に入りにくく` : line`${num(4, "着")}を避けにくく`;
    const loss = { points: line`${but ? [] : lowBecause(reason, names)}必要な点数に届きにくくなります。`, win: line`アガれる確率が下がります。`, dealIn: line`${term("houjuu")}して着順を落としやすくなります。`, place: line`${goal}なります。`, even: line`何着で終わるかは、ほとんど変わりません。` }[by];
    return line`${now}${whenOf(other)}、${but ?? []}${loss}`;
  },
  chase({ place, ron, direct, reach, usual, isTsumoEnough, isDirectEnough, isAny, tsumo }, isDealer) {
    const rank = placeName(place);
    if (ron === null) return direct === null ? line`一度アガるだけでは、${rank}まで上がれません。` : line`${rank}になるには、いま${rank}の人から${num(direct, "点")}以上のロンが必要です。`;
    if (isAny && ron <= CHEAPEST) return line`安くアガっても${rank}で終わります。`;
    const need = line`${rank}になるには、ロンで${num(ron, "点")}以上が必要です。`;
    if (reach === null) return need;
    if (reach === "sure" || reach === "often") return line`${need}この手がアガれば、たいてい${rank}です。`;
    if (isTsumoEnough) return line`${need}ツモなら合計${num(tsumo!, "点")}から届きます。`;
    if (isDirectEnough) return line`${need}いま${rank}の人からのロンなら、${num(direct!, "点")}から届きます。`;
    const hand = line`${need}この手は${usual !== null && usual < ron ? line`ふつう${num(usual, "点")}くらいなので、` : []}`;
    if (isDealer) return line`${hand}足りなくても、アガれば${term("oya")}を続けられます。`;
    return line`${hand}${reach === "rare" ? line`ドラや${YAKU}がもっと必要です。` : "足りません。"}`;
  },
  merit(merit, { yakuOf }) {
    switch (merit.code) {
      case "HONOR": {
        const { tile: face, seen, isWind, isSeat, isRound } = merit.honor;
        if (isWind && !isSeat && !isRound) return cannot(line`${tile(face)}は集めても${YAKU}に`, "なり");
        if (seen >= 3) return cannot(line`${tile(face)}は${num(seen + 1, "枚")}とも見えていて、もう`, "使え");
        const out = line`${tile(face)}はもう${num(seen, "枚")}出ていて、`;
        if (seen === 1) return { and: line`${out}集めにくく、`, but: line`${out}集めにくい牌ですが、`, end: line`${out}集めにくい牌です。` };
        return cannot(line`${out}${term("jantou")}にしか`, "使え");
      }
      case "VALUE_KEPT": return merit.isMade ? verb(line`${tile(merit.yaku)}で${YAKU}がもうあるので、鳴いても`, "アガれ") : verb(line`残る${tile(merit.yaku)}はポンすれば${YAKU}に`, "なり");
      case "ISOLATED": return cannot(line`ほかの牌とつながっていないので、切っても形は`, "崩れ");
      case "WIDEST": return { and: line`${term("ukeire")}は${num(merit.count, "枚")}のままで、`, but: line`${term("ukeire")}は${num(merit.count, "枚")}のままですが、`, end: line`${term("ukeire")}は${num(merit.count, "枚")}のままです。` };
      case "WAITS": return verb(line`見えていない${kindList(merit.kinds, "ja")}${num(merit.count, "枚")}を`, "待ち");
      case "WIDER": return verb(line`${term("ukeire")}が${num(merit.from, "枚")}から${num(merit.to, "枚")}に`, "増え");
      case "NEARER": return { and: line`${needs}が推奨より${num(merit.count, "枚")}少なく、`, but: line`${needs}は推奨より${num(merit.count, "枚")}少ないですが、`, end: line`${needs}が推奨より${num(merit.count, "枚")}少なくなります。` };
      case "YAKU_MADE": return verb(line`ポンした${yakuOf(merit.id)}が${YAKU}に`, "なり");
    }
  },
  cause(cause, { yakuOf }) {
    switch (cause.code) {
      case "YAKU": return cause.isLost ? cannot(line`${yakuOf(cause.id)}は`, "狙え") : verb(line`${yakuOf(cause.id)}が付きにくく`, "なり");
      case "LEFT": return verb(line`${yakuOf(cause.id)}に使えない${tile(cause.tile)}が`, "残り");
      case "DORA": return cannot(line`ドラの${tile(cause.tile)}を`, "使え");
      case "TILES": return cannot(line`${kindList(cause.kinds, "ja")}を`, "受け入れられ");
      case "FURITEN": return cannot(line`${term("furiten")}でロン`, "でき");
      case "NO_WAITS": return { and: line`待ちの牌が一枚も残っておらず、`, but: line`待ちの牌が一枚も残っていませんが、`, end: line`待ちの牌が一枚も残っていません。` };
      case "NO_YAKU": return cannot(line`${YAKU}がないのでロン`, "でき");
      case "LATER_WAITS": return verb(line`${term("tenpai")}したときの待ちが少なく`, "なり");
      case "FEWER": return verb(line`${narrowed(cause.why)}${cause.isWait ? line`待ちの牌` : [term("ukeire")]}が${num(cause.from, "枚")}から${num(cause.to, "枚")}に`, "減り");
      case "FARTHER": {
        const lost = cause.broken && (cause.remake?.code === "SET" && cause.broken.shape === "run" ? tiles(cause.broken.tiles) : shapeOf(cause.broken));
        const why = lost ? line`${lost}が崩れて${cause.remake ? remade(cause.remake) : ""}、` : [];
        return cause.from === 0 ? verb(line`${why}${term("tenpai")}では`, "なくなり")
          : verb(line`${why}${needs}が${num(cause.from, "枚")}から${num(cause.to, "枚")}に`, "増え");
      }
      case "BROKEN": return verb(line`${shapeOf(cause)}が`, "崩れ");
      case "NARROW": return { and: line`${term("ukeire")}が${num(cause.count, "枚")}しかなく、`, but: line`${term("ukeire")}が${num(cause.count, "枚")}しかありませんが、`, end: line`${term("ukeire")}が${num(cause.count, "枚")}しかありません。` };
      case "NO_OPEN_YAKU": return { and: line`作れる${YAKU}がほとんどなく、`, but: line`作れる${YAKU}がほとんどありませんが、`, end: line`作れる${YAKU}がほとんどありません。` };
      case "PON": return cannot(line`${tile(cause.tile)}をポンして${YAKU}を`, "作れ");
      case "NO_RIICHI": return cannot(line`${term("menzen")}が崩れてリーチ`, "でき");
      case "STAYS": return { and: line`${needs}は${num(cause.shanten, "枚")}のままで、`, but: line`${needs}は${num(cause.shanten, "枚")}のままですが、`, end: line`${needs}は${num(cause.shanten, "枚")}のままです。` };
      case "LAST": {
        const left = line`${tile(cause.tile)}は${cause.count === 0 ? "もう一枚も" : line`あと${num(cause.count, "枚")}しか`}`;
        return { and: line`${left}残っておらず、`, but: line`${left}残っていませんが、`, end: line`${left}残っていません。` };
      }
      case "LOCKED": return cannot(line`後で${term("ori")}`, "られ");
      case "STICK_PLACE": return verb(line`${term("riichiStick")}を出すので、すぐに${num(cause.place, "着")}に`, "下がり");
      case "ENDS_GAME": return verb(line`${num(cause.place, "着")}で対局が`, "終わり");
      case "MISS_WIN": return verb(line`今もらえる${num(cause.points, "点")}を`, "逃し");
    }
  },
  risk(risk, best, names) {
    const listOf = (players: PlayerIndex[]) => join(players.map((player) => names.playerOf(player)), "・");
    if (risk.code === "SAFE") {
      const [{ player, by }, ...others] = risk.safe as [Safety, ...Safety[]];
      const all = others.length > 0 ? line`リーチした人全員に` : line`${names.playerOf(player)}に`;
      // 字牌は、四枚見えていれば、だれが切ったかに関わらず国士無双にしか当たらない
      const isGone = risk.safe.every((each) => each.by === "NO_SHAPE") || (isHonor(kindOf(risk.tile)) && risk.safe.some((each) => each.by === "NO_SHAPE"));
      if (isGone) return line`${tile(risk.tile)}は${num(4, "枚")}とも見えてい${isHonor(kindOf(risk.tile)) ? "るので" : "て、つながる形も残っていないので"}、${risk.canBeKokushi ? line`国士無双でなければ` : []}${others.length > 0 ? "リーチした人のだれにも" : all}当たりません。`;
      if (others.length > 0) return line`${all}安全な牌です。`;
      return by === "OWN" ? line`${names.playerOf(player)}がすでに切った牌なので、当たりません。` : line`リーチの後に出て当たらなかった牌なので、${all}安全です。`;
    }
    const isSafeTo = risk.safe.length > 0 && line`${listOf(risk.safe.map(({ player }) => player))}には安全で`;
    const worse = best && line`${best.type === "discard" ? [tile(best.tile)] : nounOf(best)}より危険です。`;
    const [hit, ...others] = risk.hits as [Threat, ...Threat[]];
    if (others.length > 0) {
      if (!risk.isLeast) return line`${isSafeTo ? line`${isSafeTo}すが、` : []}${exposedTo(risk, names)}`;
      return line`${isSafeTo ? line`${isSafeTo}、` : []}${everyone(risk, names)}に当たることがありますが、手牌の中ではいちばん危険の小さい牌です。`;
    }
    const who = names.playerOf(hit.player);
    if (risk.crowd) {
      const { suit, waits, gone, few, safe } = risk.crowd;
      const namesOfSuits = (suits: number[]) => suits.map((each) => SUITS[each]).join("・");
      const blocked = few.length === 0 ? `${namesOfSuits(gone)}は全部消えていて` : gone.length === 0 ? `${namesOfSuits(few)}はほとんど消えていて` : `${namesOfSuits(gone)}は全部、${namesOfSuits(few)}はほとんど消えていて`;
      const left = few.length === 0 ? `${SUITS[suit]}だけです。` : `大半が${SUITS[suit]}です。`;
      const hits = line`${join(waits.map((each) => [tiles(each.map(faceOf))]), " ・ ")}に当た`;
      const contrast = best?.type === "discard" && safe ? line`りますが、${tile(best.tile)}は${safe === "OWN" ? line`${who}が切った牌` : "リーチの後に通った牌"}なので安全です。` : worse ? line`り、${worse}` : "ります。";
      return line`${blocked}、${who}に残る${term("ryanmen")}待ちは${left}${tile(risk.tile)}は${hits}${contrast}`;
    }
    const cleared = clearedBy(hit);
    if (isSafeTo && cleared && !risk.isLeast && hit.isRiichi) return line`${isSafeTo}、${who}には、${cleared}${term("ryanmen")}には当たりませんが、${formsOf(hit)}には当たることがあります。`;
    const lead = isSafeTo ? line`${isSafeTo}${risk.isLeast ? "、" : "すが、"}` : [];
    const spot = line`${lead}${hit.isRiichi ? line`${who}の${formsOf(hit)}に` : line`${CALLS[hit.melds]!}鳴いた${who}は${term("tenpai")}かもしれず、${formsOf(hit)}に`}`;
    if (risk.isLeast) return line`${spot}${cleared ? "は" : ""}当たることがありますが、手牌の中ではいちばん危険の小さい牌です。`;
    if (cleared && !isSafeTo) return worse ? line`${cleared}${term("ryanmen")}には当たりませんが、${spot}は当たることがあり、${worse}` : line`${spot}は当たることがありますが、${cleared}${term("ryanmen")}には当たりません。`;
    return worse ? line`${spot}当たることがあり、${worse}` : line`${spot}当たることがあります。`;
  },
  risky: line`${term("houjuu")}の危険が大きくなります。`,
  exposed: (danger, names) => exposedTo(danger, names),
  noDiscard: line`この番は牌を切らないので、当たることはありません。`,
  safeLeft: (count) => line`この後に切れる安全な牌も、${num(count, "枚")}あります。`,
  hopes(hopes, discard) {
    const listOf = (each: typeof hopes) => join(each.map(({ name }) => name), "・");
    if (hopes.every(({ isSure }) => isSure)) return verb(line`${listOf(hopes)}が`, "付き");
    const [free, blocked] = [hopes.filter(({ blockers }) => blockers.length === 0), hopes.filter(({ blockers }) => blockers.length > 0)];
    const ready = free.length > 0 ? line`${listOf(free)}を` : [];
    if (blocked.length === 0) return verb(ready, "狙え");
    const also = line`${restOf(blocked.flatMap(({ blockers }) => blockers), discard)}も切れば${listOf(blocked)}も`;
    return verb(free.length > 0 ? line`${ready}狙え、${also}` : also, "狙え");
  },
  chance({ than, points, reason }, percent, best, isMoved, names) {
    if (than === "fold") return line`その後はオリるほうがよい手になります。`;
    const turn = points && (points === "more" ? "上がります。" : "下がります。");
    if (than === "same") {
      const alike = line`アガれる確率は${best.type === "discard" ? line`${tile(best.tile)}を切るとき` : nounOf(best)}と同じくらい`;
      return turn ? line`${alike}ですが、${POINTS}が${turn}` : line`${alike}です。`;
    }
    if (percent === 0) return line`アガれる確率は1%もありません。`;
    if (than === "own") return line`${because(reason, names)}この局でアガれる確率は${percent}%くらいです。`;
    const isUp = than === "more";
    const spot = isMoved ? line`アガれる確率は${percent}%くらいに` : line`アガれる確率は少し`;
    if (!points) return line`${spot}${isUp ? "上がります。" : "下がります。"}`;
    return isUp === (points === "more") ? line`${spot}${isUp ? "上がり" : "下がり"}、${POINTS}も${turn!}` : line`${spot}${isUp ? "上がりますが" : "下がりますが"}、${POINTS}は${turn!}`;
  },
  label: { balance: term("balance"), highPoints: term("highPoints"), highChance: term("highChance") },
  kan({ before, after, losesRiichi }) {
    const isSame = after.shanten === before.shanten;
    const [from, to] = [num(before.ukeire.total, "枚"), num(after.ukeire.total, "枚")];
    const what = after.shanten === 0 ? line`待ちの牌` : [term("ukeire")];
    return [
      line`カンの推奨は計算していません。`,
      !isSame ? after.shanten === 0 ? line`カンすると、すぐに${term("tenpai")}です。`
        : before.shanten === 0 ? line`カンすると、${term("tenpai")}が崩れて、あと${num(after.shanten, "枚")}必要になります。`
        : line`カンすると、${needs}が${num(before.shanten, "枚")}から${num(after.shanten, "枚")}に${after.shanten > before.shanten ? "増えます" : "減ります"}。`
        : before.ukeire.total === after.ukeire.total ? line`カンしても、${what}は${to}のままです。` : line`カンすると、${what}が${from}から${to}に${after.ukeire.total > before.ukeire.total ? "増えます" : "減ります"}。`,
      ...(losesRiichi ? [line`手牌を公開するので、リーチできなくなります。`] : []),
    ];
  },
};

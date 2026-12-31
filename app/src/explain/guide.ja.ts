import { faceOf, kindOf } from "../advisor/tiles";
import type { Cause, Metric, PickLabel, WaitShape } from "../advisor/types";
import type { Change, GuideBook, Subject } from "./guide";
import { join, kindList, line, num, term, tile, tiles } from "./inline";
import { shantenName, shapeName } from "./names";
import type { Inline } from "./types";

const METRICS: Record<Metric, Inline[]> = {
  win: [term("winChance")], points: [term("expectedPoints")], dealIn: line`${term("houjuu")}の確率`, ukeire: [term("ukeire")], top: line`${term("top")}の確率`,
};
const SHAPES = { pair: "toitsu", triplet: "kootsu", run: "shuntsu", ryanmen: "ryanmen", kanchan: "kanchan", penchan: "penchan" } as const;
const CALLS = ["", "一度", "二度", "三度", "四度"];
const NOUNS = { pass: "スルー", pon: "ポン", ron: "ロン", tsumo: "ツモ" } as const;
const YAKU = term("yaku");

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
const list = (metrics: Metric[]): Inline[] => join(metrics.map((metric) => METRICS[metric]), "と");
/** 確率と点数は上がり下がり、枚数は増え減りで言う */
const turns = (changes: Change[], isEnd: boolean): Inline[] => {
  const isCount = ({ metric }: Change) => metric === "ukeire";
  const groups = [
    [changes.filter((each) => !isCount(each) && each.isMore), "上がり"], [changes.filter((each) => !isCount(each) && !each.isMore), "下がり"],
    [changes.filter((each) => isCount(each) && each.isMore), "増え"], [changes.filter((each) => isCount(each) && !each.isMore), "減り"],
  ] as const;
  const told = groups.filter(([group]) => group.length > 0);
  return join(told.map(([group, verb], index) => line`${list(group.map(({ metric }) => metric))}が${verb}${index < told.length - 1 ? "" : isEnd ? "ます。" : "ますが"}`), "、");
};
const isRun = ({ shape }: { shape: WaitShape }) => shape === "kanchan" || shape === "penchan";

type Threat = Extract<Cause, { code: "THREAT" }>;
/** まだ当たりうる形。「56筒か89筒の両面」「13索のカンチャンや、2索を持って待つシャンポン・単騎」 */
function formsOf({ tile: risky, holds, shapes }: Threat): Inline[] {
  if (holds.length > 0) return line`${join(holds.map((hold) => [tiles(hold.map(faceOf))]), "か")}の${term("ryanmen")}`;
  const runs = join(shapes.filter(isRun).map((each) => line`${tiles(each.holds.map(faceOf))}の${shapeName(each.shape)}`), "・");
  const pairs = join(shapes.filter((each) => !isRun(each)).map(({ shape }) => [shapeName(shape)]), "・");
  if (pairs.length === 0) return runs;
  // 相手が持つのは、自分の赤い牌ではなく、同じ種類の牌
  const own = tile(faceOf(kindOf(risky)));
  return runs.length === 0 ? line`同じ牌を持って待つ${pairs}` : line`${runs}や、${own}を持って待つ${pairs}`;
}
/** 両面には当たらない理由 */
function clearedBy({ cleared }: Threat): Inline[] | null {
  if (!cleared) return null;
  const { safe, gone } = cleared;
  if (gone.length === 0) return line`${kindList(safe, "ja")}が安全なので、`;
  return line`${safe.length > 0 ? line`${kindList(safe, "ja")}が安全で、` : []}${kindList(gone, "ja")}がすべて見えているので、`;
}
const WINDS = ["東", "南", "西", "北"];

export const GUIDE_JA: GuideBook = {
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
  aim: (names) => line`${join(names, "と")}を狙えます。`,
  loneHonor({ tile: face, seen, isWind, isSeat, isRound }, { seat, round }) {
    const isYaku = !isWind || isSeat || isRound;
    if (!isYaku) return line`${WINDS[round]!}場の${WINDS[seat]!}家なので、${tile(face)}は${num(3, "枚")}集めても${YAKU}になりません。`;
    const why = [...(isRound ? [`${WINDS[round]!}場`] : []), ...(isSeat ? [`${WINDS[seat]!}家`] : [])].join("の");
    const out = line`${isWind ? line`${why}なので${tile(face)}は集めれば${YAKU}になりますが、` : line`${tile(face)}は`}すでに${num(seen, "枚")}出ていて、`;
    if (seen === 1) return line`${out}残りの${num(2, "枚")}を集め${isWind ? "" : line`て${YAKU}にす`}るのは難しいです。`;
    return line`${out}${seen === 2 ? "もう雀頭にしか使えません。" : "雀頭にも使えません。"}`;
  },
  win({ points, from, to, endsGame }) {
    const income = line`${num(points, "点")}を得`;
    if (endsGame) return line`${income}て、${num(to, "着")}で対局が終わります。`;
    return to < from ? line`${income}て、${num(from, "着")}から${num(to, "着")}に上がります。` : line`${income}ます。`;
  },
  usual(subject, waits) {
    const out = subject.type === "discard" || subject.type === "riichi" || subject.type === "dama" ? tile(subject.tile) : null;
    if (waits.length === 0) return line`普通は${out!}を切ります。`;
    const how = subject.type === "riichi" ? "切ってリーチし、" : "切って";
    return line`普通は${out!}を${how}${kindList(waits, "ja")}を待ちます。`;
  },
  speed: (subject, { nearer, wider }) => (nearer > 0
    ? line`${whenOf(subject)}、${term("tenpai")}に${num(nearer, "枚")}ぶん近づきます。` : line`${whenOf(subject)}、${term("ukeire")}が${num(wider, "枚")}多くなります。`),
  gap: (metric, other, own, values, cause) =>
    line`${whenOf(other)}${cause ? cause.why : "、"}${METRICS[metric]}は${values.other}ですが、${whenOf(own)}${values.own}です。`,
  threat(cause, subject, chance, { nameOf, isDealer }) {
    const { player, isRiichi, melds, tile: risky } = cause;
    const who = isDealer ? line`${term("oya")}の${nameOf(player)}` : nameOf(player);
    const did = isRiichi ? line`${who}がリーチしていて` : line`${who}が${CALLS[melds]!}鳴いていて`;
    const isCall = subject.type === "pon" || subject.type === "chi";
    const out = isCall ? line`${whenOf(subject)}切る${tile(risky)}` : [tile(risky)];
    const cleared = clearedBy(cause);
    return line`${did}、${cleared ? line`${cleared}${out}は${term("ryanmen")}には当たらなくても、` : line`${out}は`}${formsOf(cause)}に当たることがあり、${METRICS.dealIn}は${chance}です。`;
  },
  risk: (subject, chance) => line`${whenOf(subject)}、${METRICS.dealIn}は${chance}です。`,
  cost: (subject, { end }) => line`${whenOf(subject)}、${end}`,
  but: (sentence) => line`でも、${sentence}`,
  cause(cause, { nameOf, yakuOf }) {
    switch (cause.code) {
      case "YAKU": {
        const name = yakuOf(cause.id);
        if (cause.id.startsWith("yakuhai")) return cause.isLost ? { why: line`${name}を${YAKU}にできず、`, end: line`${name}を${YAKU}にできません。` } : { why: line`${name}を${YAKU}にしにくく、`, end: line`${name}を${YAKU}にしにくくなります。` };
        return cause.isLost ? { why: line`${name}を狙えず、`, end: line`${name}を狙えません。` } : { why: line`${name}が付きにくく、`, end: line`${name}が付きにくくなります。` };
      }
      case "LEFT": { const left = line`${yakuOf(cause.id)}に使えない${tile(cause.tile)}`; return { why: line`${left}が残り、`, end: line`${left}が残ります。` }; }
      case "DORA": return { why: line`ドラが減り、`, end: line`ドラが減ります。` };
      case "BROKEN": {
        const { shape, tiles: faces } = cause;
        const [first] = faces;
        const what = shape === "triplet" ? line`そろった${tile(first!)}${num(faces.length, "枚")}を` : line`${shape === "pair" ? tile(first!) : tiles(faces)}の${term(SHAPES[shape])}を`;
        return { why: line`${what}崩すので、`, end: line`${what}崩します。` };
      }
      case "TILES": { const lost = kindList(cause.kinds, "ja"); return { why: line`${lost}を受け入れられず、`, end: line`${lost}を受け入れられなくなります。` }; }
      case "FURITEN": return { why: line`${term("furiten")}でロンできず、`, end: line`${term("furiten")}でロンできません。` };
      case "NO_WAITS": return { why: line`待ちの牌が残っておらず、`, end: line`待ちの牌が残っていません。` };
      case "NO_YAKU": return { why: line`${YAKU}がなくロンできず、`, end: line`${YAKU}がなくロンできません。` };
      case "FEWER": { const less = line`${term("ukeire")}が${num(cause.count, "枚")}少な`; return { why: line`${less}く、`, end: line`${less}くなります。` }; }
      case "FARTHER": { const far = line`${term("tenpai")}まであと${num(cause.count, "枚")}多く必要`; return { why: line`${far}で、`, end: line`${far}です。` }; }
      case "NARROW": { const few = line`${term("ukeire")}が${num(cause.count, "枚")}しかな`; return { why: line`${few}く、`, end: line`${few}くなります。` }; }
      case "NO_OPEN_YAKU": return { why: line`作れる${YAKU}がほとんどなく、`, end: line`作れる${YAKU}がほとんどありません。` };
      case "LATER_WAITS": return { why: line`${term("tenpai")}したときの待ちが少なく、`, end: line`${term("tenpai")}したときの待ちが少なくなります。` };
      case "PON": return { why: line`${tile(cause.tile)}をポンして${YAKU}を作れなくなり、`, end: line`${tile(cause.tile)}をポンして${YAKU}を作れなくなります。` };
      case "THREAT": {
        const [cleared, who] = [clearedBy(cause), nameOf(cause.player)];
        return { why: [], end: cleared
          ? line`${who}に対しては、${cleared}${tile(cause.tile)}は${term("ryanmen")}には当たらなくても、${formsOf(cause)}に当たることがあります。`
          : line`${who}${cause.holds.length > 0 ? "の" : "が"}${formsOf(cause)}に当たることがあります。` };
      }
      case "NO_RIICHI": return { why: line`リーチできなくなり、`, end: line`リーチできなくなります。` };
      case "STAYS": return { why: line`${shantenName(cause.shanten, "ja")}のままで、`, end: line`${shantenName(cause.shanten, "ja")}のままです。` };
      case "LOCKED": return { why: [], end: line`後で${term("ori")}られません。` };
      case "STICK_PLACE": return { why: [], end: line`${term("riichiStick")}を出すので、すぐに${num(cause.place, "着")}に下がります。` };
      case "ENDS_GAME": return { why: [], end: line`${num(cause.place, "着")}で対局が終わります。` };
      case "MISS_WIN": return { why: [], end: line`今もらえる${num(cause.points, "点")}を逃します。` };
    }
  },
  priced: (metric, { why }, { from, to }, isMore) => line`${why}${METRICS[metric]}が${from}から${to}に${isMore ? "上がります" : "下がります"}。`,
  closing(closing, other, own) {
    const high = (metric: Metric) => (metric === "dealIn" ? "低い" : "高い");
    switch (closing.code) {
      case "ALIKE": return closing.more ? line`${METRICS[closing.more]}は${nounOf(other)}のほうが${high(closing.more)}ですが、${METRICS.top}はほぼ同じです。` : line`${METRICS.top}はほぼ同じです。`;
      case "TRADE": return line`${METRICS[closing.more]}は${nounOf(other)}のほうが${high(closing.more)}ですが、${METRICS.top}は${nounOf(own)}のほうが高いです。`;
      case "ALL_PLACES": return line`${METRICS.top}だけなら${nounOf(other)}のほうが高いですが、2〜4着まで合わせると${nounOf(own)}が上です。`;
      case "SAME_WAITS": return line`待ちの牌は、どちらも同じ${num(closing.count, "枚")}が残っています。`;
      case "FAR": {
        const far = line`${closing.isOther ? line`${evenIf(other)}、` : []}${term("tenpai")}まであと${num(closing.shanten, "枚")}必要`;
        return closing.draws === null ? line`${far}なので、危険を冒すほどの手ではありません。` : line`${far}なのに、ツモは残り${closing.draws}回ほどなので、アガるのは難しいです。`;
      }
    }
  },
  even: (other) => line`${evenIf(other)}、${METRICS.top}はほぼ同じです。`,
  topOnly: (own) => line`${METRICS.top}は${nounOf(own)}のほうが高いです。`,
  verdict(verdict, labels, subject, best) {
    const seen: Record<PickLabel, Inline[]> = { balance: [], highPoints: [term("highPoints")], highChance: [term("winChance")] };
    switch (verdict) {
      case "pick": return line`${nounOf(subject)}は、${join(labels.map((label) => seen[label]), "と")}を優先するなら推奨します。`;
      case "alike": return line`${nounOf(best)}とほぼ同じです。`;
      case "topOnly": return line`${METRICS.top}は推奨より高いですが、2〜4着まで合わせると損です。`;
      case "loss": return line`${whenOf(subject)}損です。`;
    }
  },
  farther: (count) => line`${term("tenpai")}まで、もう${num(count, "枚")}必要です。`,
  changes(best, gains, losses) {
    const than = best ? line`${nounOf(best)}より` : gains.length === 0 ? "ただ、" : "";
    if (gains.length === 0) return line`${than}${turns(losses, true)}`;
    return losses.length === 0 ? line`${than}${turns(gains, true)}` : line`${than}${turns(gains, false)}、${turns(losses, true)}`;
  },
  label: { balance: term("balance"), highPoints: term("highPoints"), highChance: term("highChance") },
  aimed: (name, win, points) => line`${name} ${win}（${points}）`,
  overall: (win, points) => line`全体の${METRICS.win} ${win}、${METRICS.points} ${points}`,
  kan({ before, after, losesRiichi }) {
    const isSame = after.shanten === before.shanten;
    const [from, to] = [num(before.ukeire.total, "枚"), num(after.ukeire.total, "枚")];
    const what = after.shanten === 0 ? line`待ちの牌` : [term("ukeire")];
    return [
      line`カンの推奨は計算していません。`,
      !isSame ? line`カンすると、手が${shantenName(before.shanten, "ja")}から${shantenName(after.shanten, "ja")}に${after.shanten > before.shanten ? "遠ざかります" : "近づきます"}。`
        : before.ukeire.total === after.ukeire.total ? line`カンしても、${what}は${to}のままです。` : line`カンすると、${what}が${from}から${to}に${after.ukeire.total > before.ukeire.total ? "増えます" : "減ります"}。`,
      ...(losesRiichi ? [line`手を公開するので、リーチできなくなります。`] : []),
    ];
  },
};

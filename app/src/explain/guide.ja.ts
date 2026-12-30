import type { TileFace, TileKind } from "@contract";
import { DANGER_GAP, FAR_SHANTEN } from "../advisor/constants";
import type { Point, PointsGap } from "../advisor/types";
import type { GuideBook, Subject, Told } from "./guide";
import { join, kindList, line, num, term, tile, tiles } from "./inline";
import { faceOf } from "../advisor/tiles";
import { shantenName } from "./names";
import type { Inline } from "./types";

type Safety = Extract<Point, { code: "SAFETY" }>;
/** 両面に当たらない理由。用語で済ませず、何が捨てられたか、何が見え切ったかを言う */
const blockReason = ({ block, basis }: Safety, who: Inline[]): Inline[] => {
  const by = kindList(block?.by ?? [], "ja");
  if (basis === "kabe") return line`${by}が四枚とも見えているので、`;
  return block?.isOwn ? line`${who}が${by}を捨てているので、` : line`${by}が${who}のリーチ後に通っているので、`;
};
const isHalfSafe = ({ riskyLabel }: Safety) => riskyLabel === "suji" || riskyLabel === "kabe";
const mayHit = (point: Safety, who: Inline[]): Inline[] => !point.isRiichi ? line`${who}への${term("houjuu")}が増えます。`
  : isHalfSafe(point) ? line`${who}が両面以外の形で待っていれば、当たるかもしれません。` : line`${who}に当たるかもしれません。`;
/** 「45筒」「34筒や67筒」 */
const holdList = ({ block }: Safety): Inline[] => join((block?.holds ?? []).map((holds) => [tiles(holds.map(faceOf))]), "や");
const told = (link: Inline[], end: Inline[]): Told => ({ link, end });
const about = (points: number) => num(Math.max(500, Math.round(points / 500) * 500), "点");
/** 差が小さいときは100点単位まで出す。500点に丸めると、差そのものが消える */
const average = (value: number, { points }: PointsGap) => { const step = points >= 1000 ? 500 : 100; return num(Math.round(value / step) * step, "点"); };
const percent = (chance: number) => `${Math.max(1, Math.round(chance * 100))}%`;
const shanten = (count: number) => shantenName(count, "ja");
const widthOf = (count: number): Inline[] => (count === 1 ? line`${term("tenpai")}する牌` : [term("ukeire")]);
const CALLS = ["", "一度", "二度", "三度", "四度"];
const SHAPES = { pair: "toitsu", triplet: "kootsu", run: "shuntsu", ryanmen: "ryanmen", kanchan: "kanchan", penchan: "penchan" } as const;
const shapeOf = (shape: keyof typeof SHAPES, faces: TileFace[]): Inline[] =>
  line`${shape === "pair" || shape === "triplet" ? tile(faces[0]!) : tiles(faces)}の${term(SHAPES[shape])}`;
const dropOf = (ratio: number) => (ratio < 0.4 ? "大きく下がります" : ratio < 0.65 ? "半分ほどに下がります" : "下がります");
const NOUNS = { riichi: "リーチ", dama: term("dama"), pon: "ポン", pass: "スルー", ron: "ロン", tsumo: "ツモ" } as const;
const nounOf = (subject: Subject): Inline[] => subject.type === "discard" ? line`${tile(subject.tile)}切り`
  : subject.type === "chi" ? (subject.isOnly ? line`チー` : line`${tiles(subject.use)}のチー`) : line`${NOUNS[subject.type]}`;
const whenOf = (subject: Subject): Inline[] => {
  switch (subject.type) {
    case "discard": return line`${tile(subject.tile)}を切ると、`;
    case "dama": return line`${term("dama")}にすると、`;
    case "chi": return subject.isOnly ? line`チーすると、` : line`${tiles(subject.use)}でチーすると、`;
    default: return line`${NOUNS[subject.type]}すると、`;
  }
};
const isCalling = ({ type }: Subject) => type === "pon" || type === "chi";
const isTile = ({ type }: Subject) => type === "discard";
const nameOnly = (subject: Subject): Inline[] => (subject.type === "discard" ? [tile(subject.tile)] : nounOf(subject));
const even = (subject: Subject) => subject.type === "discard" ? line`${tile(subject.tile)}を切っても` : line`${nounOf(subject)}でも`;

const fall = (gap: PointsGap, isMain: boolean): Inline[] => isMain
  ? line`${term("daten")}が平均約${average(gap.other, gap)}から約${average(gap.own, gap)}に下がります。` : line`${term("daten")}が平均約${average(gap.points, gap)}下がります。`;
const rise = (gap: PointsGap, isPlain: boolean, isMain: boolean): Inline[] => isPlain ? line`${term("daten")}は高いですが`
  : isMain ? line`${term("daten")}は平均約${average(gap.own, gap)}から約${average(gap.other, gap)}に上がりますが` : line`${term("daten")}は平均約${average(gap.other, gap)}と高いですが`;
const big = ({ kinds }: { kinds: TileKind[] }, isEnd = false): Inline[] => kinds.length > 0
  ? line`${kindList([...new Set(kinds)], "ja")}のツモで跳満になり${isEnd ? "ます。" : "ますが、"}` : line`跳満まで狙え${isEnd ? "ます。" : "ますが、"}`;

export const GUIDE_JA: GuideBook = {
  loss(point, { nameOf, yakuOf, subject, isNamed, isPlain, isShort, isSlight, isMain, hasGain }) {
    switch (point.code) {
      case "SHANTEN": {
        if (subject.type === "pass") return isNamed ? line`${shanten(point.to)}のままです。` : line`鳴けば${shanten(point.from)}ですが、スルーすると${shanten(point.to)}のままです。`;
        const back = line`${shanten(point.from)}から${shanten(point.to)}に戻ります。`;
        return point.broken && !isShort ? line`${shapeOf(point.broken.shape, point.broken.tiles)}を崩して、${back}` : back;
      }
      case "WIDTH": {
        const what = widthOf(point.shanten);
        // 遠い手では、差が小さくても枚数だけは大きく出て、言葉と食い違って見える。
        if (isSlight && point.shanten >= FAR_SHANTEN) return line`手が少し遅くなります。`;
        if (isShort) return line`${what}が${num(point.own, "枚")}に減ります。`;
        return isPlain ? line`${what}が減ります。` : line`${what}が${num(point.count, "枚")}減ります。`;
      }
      case "WAITS": return isPlain ? line`待ちが減ります。` : line`待ちが${num(point.count, "枚")}減ります。`;
      case "LATER_WAITS": return line`${term("tenpai")}しても待ちが悪くなります。`;
      case "WIN": return isMain ? line`アガリ率が約${percent(point.other)}から約${percent(point.own)}に下がります。` : isPlain || isSlight ? line`アガリ率が${isSlight ? "少し" : ""}下がります。` : line`アガリ率が約${percent(point.own)}に下がります。`;
      case "NOT_CLOSER": return line`鳴いても${shanten(point.shanten)}のままです。`;
      case "ENDS_GAME": return line`${num(point.place, "着")}で対局が終わります。`;
      case "MISS_WIN": return line`今もらえる${num(point.points, "点")}を逃します。`;
      case "FURITEN": return hasGain ? line`${term("furiten")}なので、ツモでしかアガれません。` : line`${term("furiten")}で、アガリ率が${dropOf(point.ratio)}。`;
      case "NO_YAKU": if (point.ratio < 0.05) return line`${term("yaku")}がなくて、このままではアガれません。`;
        return line`${term("yaku")}がなくてロンできず、アガリ率が${dropOf(point.ratio)}。`;
      case "YAKUHAI_PAIR": return isNamed ? line`${tile(point.tile)}をポンしてアガる道がなくなります。` : line`ポンすれば${term("yaku")}になる${term("toitsu")}なので、切るとアガる道が一つ減ります。`;
      case "DORA": return isShort ? line`アガっても平均約${average(point.own, point)}どまりです。` : isPlain ? line`ドラが減って${term("daten")}が下がります。` : line`ドラが減って、${fall(point, isMain)}`;
      case "YAKU": if (isShort && !point.isOnly) return line`アガっても平均約${average(point.own, point)}どまりです。`;
        return point.isOnly ? line`ただ一つの${term("yaku")}の${yakuOf(point.id)}が消えて、アガれなくなります。` : line`${yakuOf(point.id)}が遠のいて、${isPlain ? line`${term("daten")}が下がります。` : fall(point, isMain)}`;
      case "POINTS": if (isShort) return line`アガっても平均約${average(point.own, point)}どまりです。`;
        if (isMain && point.dama) return line`${point.dama.yaku ? line`${yakuOf(point.dama.yaku)}で` : "ロンで"}アガれますが${num(point.dama.own, "点")}で、リーチすれば${num(point.dama.riichi, "点")}からです。`;
        return isPlain ? line`${term("daten")}が下がります。` : fall(point, isMain);
      case "SAFETY": {
        const who = nameOf(point.player);
        // 前の「〜を切ると」は危ないほうの牌の話なので、安全なほうの理由を続けると主語がずれる。
        if (hasGain && isNamed && point.isSmall && point.safer) return line`そのぶん${tile(point.safer)}のほうが少し安全です。`;
        if (point.isSmall && point.safer) {
          const safer = tile(point.safer);
          switch (point.basis) {
            case "river": return line`${safer}は${who}がすでに切っているので、少し安全です。`;
            case "passed": return line`${safer}は${who}のリーチ後に通っているので、少し安全です。`;
            case "suji": return line`${safer}は${blockReason(point, who)}少し安全です。`;
            case "kabe": return line`${safer}は${blockReason(point, who)}少し安全です。`;
            case "seen": return line`${safer}はもう何枚も見えているので、少し安全です。`;
            case "other": return line`${safer}のほうが、${term("houjuu")}率が少し低くなります。`;
          }
        }
        if (isShort) return line`この牌で放銃する確率は約${percent(point.chance)}です。`;
        if (isCalling(subject)) return point.chance >= DANGER_GAP ? line`危ない${tile(point.risky)}を切ることになります。` : line`約${percent(point.chance)}で放銃する${tile(point.risky)}を切ることになります。`;
        // 一枚の評価では、比べた相手の安全さではなく、その牌自身の危なさを言う。
        if (point.safer && point.isRiichi && isNamed && !hasGain) {
          const safer = tile(point.safer);
          if (point.basis === "suji" || point.basis === "kabe") return line`${safer}は${blockReason(point, who)}両面待ちには当たりません。`;
          if (point.basis === "seen") return line`${safer}はもう何枚も見えているので、危険が小さくなります。`;
          if (point.basis === "other") return line`${who}への${term("houjuu")}が増えます。`;
        }
        if (!point.isRiichi) return point.melds > 0 ? line`${CALLS[point.melds]!}鳴いた${who}への${term("houjuu")}が増えます。` : line`${who}への${term("houjuu")}が増えます。`;
        if (isHalfSafe(point)) return line`${who}が両面以外の形で待っていれば、当たるかもしれません。`;
        return line`${who}のリーチに通っていないので、当たるかもしれません。`;
      }
      case "SAFE_TURNS": return line`次に切る${term("anzenpai")}が減ります。`;
      case "KEEP": if (isNamed) return point.use === "yakuhai" ? line`ポンで${term("yaku")}を狙う機会がなくなります。` : point.use === "safe" ? line`あとで使う${term("anzenpai")}が一つ減ります。` : line`ドラを生かす道が減ります。`;
        return point.use === "yakuhai" ? line`もう一枚来れば、ポンで${term("yaku")}を狙えます。` : point.use === "safe" ? line`あとで${term("anzenpai")}として使える牌です。` : line`ドラを生かせる牌です。`;
      case "LOCKED": return isShort || point.hasRiichi ? line`あとでオリられません。` : line`あとで誰かがリーチしてもオリられません。`;
      case "OVERALL": return line`小さな差が重なって、少しずつ損です。`;
      case "STICK_PLACE": return isMain ? line`${num(point.place, "着")}と${num(point.lead, "点")}差なので、リーチ棒を出した時点で${num(point.place, "着")}に落ちます。` : line`リーチ棒を出した時点で${num(point.place, "着")}に落ちます。`;
    }
  },
  gain(point, { nameOf, yakuOf, subject, isPlain, isShort, isMain, points }) {
    switch (point.code) {
      case "SHANTEN": if (points !== null) return told([], line`${shanten(point.from)}で、アガれば平均約${about(points)}です。`);
        return isCalling(subject)
        ? told(line`${shanten(point.from)}にはなりますが、`, line`すぐ${shanten(point.from)}になります。`)
        : told(line`${shanten(point.from)}は保てますが、`, line`${shanten(point.from)}を保てます。`);
      case "WIDTH": {
        const what = widthOf(point.shanten);
        if (isShort) return told([], line`${what}が${num(point.other, "枚")}あります。`);
        return isPlain ? told(line`${what}は多いですが、`, line`${what}が多くなります。`) : told(line`${what}は${num(point.count, "枚")}多いですが、`, line`${what}が${num(point.count, "枚")}多くなります。`);
      }
      case "WAITS": return isPlain ? told(line`待ちは多いですが、`, line`待ちが多くなります。`) : told(line`待ちは${num(point.count, "枚")}多いですが、`, line`待ちが${num(point.count, "枚")}多くなります。`);
      case "LATER_WAITS": return told(line`${term("tenpai")}したときの待ちは良いですが、`, line`${term("tenpai")}したときの待ちが良くなります。`);
      case "WIN": return told(line`アガリ率は高いですが、`, line`アガリ率が高くなります。`);
      case "NOT_CLOSER": return told(line`鳴かなくても${shanten(point.shanten)}のままですが、`, line`鳴かなくても${shanten(point.shanten)}のままです。`);
      case "ENDS_GAME": return told(line`上の着順を狙えますが、`, line`上の着順を狙えます。`);
      case "MISS_WIN": return told(line`すぐアガれますが、`, line`すぐアガれます。`);
      case "FURITEN": case "NO_YAKU": return told(line`ロンもできてアガリ率は高いですが、`, line`ロンもできて、アガリ率が高くなります。`);
      case "YAKUHAI_PAIR": return told(line`${tile(point.tile)}のポンは狙えますが、`, line`${tile(point.tile)}をポンしてアガる道が残ります。`);
      case "DORA": if (point.haneman) return told(big(point.haneman), big(point.haneman, true));
        return told(line`ドラが残って${rise(point, isPlain, isMain)}、`, isShort ? line`ドラが残って、平均約${average(point.other, point)}です。` : line`ドラが残って、${term("daten")}が高くなります。`);
      case "YAKU": if (point.haneman && !isShort) return told(big(point.haneman), big(point.haneman, true));
        return told(line`${yakuOf(point.id)}を狙えて${rise(point, isPlain, isMain)}、`, line`${yakuOf(point.id)}を狙えて、平均約${average(point.other, point)}です。`);
      case "POINTS": if (point.haneman && !isShort) return told(big(point.haneman), big(point.haneman, true));
        return told(line`${rise(point, isPlain, isMain)}、`, line`アガれば平均約${average(point.other, point)}です。`);
      case "SAFETY": {
        if (!point.safer) return told(line`危ない牌を切らずに済みますが、`, line`危ない牌を切らずに済みます。`);
        const who = nameOf(point.player);
        const only = point.isForAll ? [] : line`${who}には`;
        if (point.isRiichi && point.players.length > 1 && (point.basis === "river" || point.basis === "passed")) return told(line`${join(point.players.map(nameOf), "、")}の全員がロンできませんが、`, line`${join(point.players.map(nameOf), "、")}の全員がロンできません。`);
        if (point.isRiichi && point.basis === "river") {
          return told(line`${who}がすでに切った牌で、${only}ロンされませんが、`, isShort ? line`${who}にはロンされません。` : line`${who}がすでに切った牌で、${only}ロンされません。`);
        }
        if (point.isRiichi && point.basis === "passed") return told(line`${who}のリーチ後に通っていて、${only}ロンされませんが、`, isShort ? line`${who}にはロンされません。` : line`${who}のリーチ後に通っていて、${only}ロンされません。`);
        if (point.basis === "river") return told(line`${who}がすでに切った牌で安全ですが、`, line`${who}がすでに切った牌なので、より安全です。`);
        if (point.basis === "suji" || point.basis === "kabe") return told(line`${blockReason(point, who)}両面待ちには当たりませんが、`, isShort ? line`両面待ちには当たりません。` : line`${blockReason(point, who)}両面待ちには当たりません。`);
        return told(line`${term("houjuu")}の危険は小さいですが、`, line`${term("houjuu")}の危険が小さくなります。`);
      }
      case "SAFE_TURNS": return told(line`次に切る${term("anzenpai")}は多く残りますが、`, line`次に切る${term("anzenpai")}が多く残ります。`);
      case "KEEP": return told(line`${tile(point.tile)}は残せますが、`, line`${tile(point.tile)}を残せます。`);
      case "LOCKED": return point.hasRiichi ? told(line`リーチしなければあとでオリられますが、`, line`リーチしなければあとでオリられます。`) : told(line`誰かがリーチしたらオリられますが、`, line`誰かがリーチしたらオリられます。`);
      case "OVERALL": return told(line`全体では少し良いですが、`, line`全体では少し良くなります。`);
      case "STICK_PLACE": return told(line`リーチ棒を出さずに着順は守れますが、`, line`リーチ棒を出さずに着順を守れます。`);
    }
  },
  verdict(subject, grade) {
    const noun = nounOf(subject);
    if (grade === "same") return line`${noun}でも同じです。`;
    if (grade === "near") return line`${noun}もほぼ互角です。`;
    if (grade === "weaker") return line`${noun}は少し損です。`;
    return subject.type === "discard" ? line`${tile(subject.tile)}は切らないほうがいいです。` : line`${noun}はしないほうがいいです。`;
  },
  but: (reason) => line`ただ、${reason}`,
  action(candidate, plan) {
    const [first, second] = candidate.steps;
    switch (first.type) {
      case "ron": return line`ロンします。`;
      case "tsumo": return line`ツモでアガります。`;
      case "pass": return plan === "skipWin" ? line`ロンせずにスルーします。` : line`鳴かずにスルーします。`;
      case "pon": return line`ポンして${tile(second!.tile)}を切ります。`;
      case "chi": return line`${tiles(first.use)}でチーして${tile(second!.tile)}を切ります。`;
      case "discard": {
        const out = tile(first.tile);
        const risky = plan === "push" ? "危険でも" : "";
        if (first.riichi) return line`${risky}${out}を切ってリーチします。`;
        if (plan === "foldTwice") return line`もう一枚あって次の番も安全な${out}を切ってオリます。`;
        return plan === "fold" ? line`${out}を切ってオリます。` : plan === "dama" ? line`${out}を切って${term("dama")}で待ちます。` : line`${risky}${out}を切ります。`;
      }
      default: return line`カンします。`;
    }
  },
  when: whenOf,
  whenSafer: (subject) => line`より安全な${whenOf(subject)}`,
  risk(point, context) {
    const { who, risky } = { who: context.nameOf(point.player), risky: tile(point.risky) };
    if (point.isRiichi && point.safer && ["suji", "kabe", "seen"].includes(point.basis)) return line`${risky}は当たるかもしれませんが、${GUIDE_JA.loss(point, context)}`;
    if (point.isRiichi && point.basis !== "other") return line`${risky}は${who}のリーチに通っていないので、当たるかもしれません。`;
    return line`${risky}は${GUIDE_JA.loss(point, context)}`;
  },
  threat(point, { nameOf }, isDealer) {
    const name = nameOf(point.player);
    const who = isDealer ? line`${term("oya")}の${name}` : name;
    const safer = tile(point.safer);
    const only = point.isRiichi && point.isForAll ? [] : line`${name}には`;
    const called = line`${CALLS[point.melds]!}`;
    if (point.basis === "other") return point.isRiichi ? line`${who}がリーチしました。` : line`${who}が${called}鳴いていて、${term("tenpai")}が近いかもしれません。`;
    if (point.isRiichi && point.players.length > 1) return line`${join(point.players.map(nameOf), "、")}がリーチしましたが、${safer}は全員が切ったか、リーチ後に通っている牌なので、ロンされません。`;
    const declared = point.isRiichi ? line`${who}がリーチしましたが、` : line`${who}が${called}鳴いていますが、`;
    switch (point.basis) {
      case "river": return line`${declared}${safer}は本人がすでに切った牌なので、${only}ロンされません。`;
      case "passed": return line`${declared}${safer}はリーチ後に出てもロンしなかった牌なので、${only}ロンされません。`;
      case "suji": return point.block!.isOwn
        ? line`${declared}${kindList(point.block!.by, "ja")}をすでに切っているので、${safer}を${holdList(point)}で待つロンはありません。`
        : line`${declared}${kindList(point.block!.by, "ja")}が通っているので、${safer}を${holdList(point)}で待つロンはありません。`;
      case "kabe": return line`${declared}${safer}は${blockReason(point, name)}両面待ちには当たりません。`;
      case "seen": return line`${declared}${safer}はもう何枚も見えているので、当たりにくいです。`;
    }
  },
  handFirst: (rival, point, { nameOf }) => line`手だけを見れば${tile(rival)}切りですが、${point.basis === "other" ? line`${tile(point.safer!)}のほうが当たりにくいです。` : mayHit(point, nameOf(point.player))}`,
  handFirstNote: (rival, point, { nameOf }) => [line`手だけを見れば${tile(rival)}切りで合っています。`, line`でも、${point.isRiichi && !isHalfSafe(point) ? line`${nameOf(point.player)}のリーチに通っていないので、当たるかもしれません。` : mayHit(point, nameOf(point.player))}`],
  both(speed, { isPlain }) {
    const counted = !isPlain && (speed.code === "WIDTH" || speed.code === "WAITS") ? line`${num(speed.count, "枚")}` : [];
    const slower = speed.code === "WIDTH" ? line`${widthOf(speed.shanten)}が${counted}減り` : speed.code === "WAITS" ? line`待ちが${counted}減り`
      : speed.code === "LATER_WAITS" ? line`${term("tenpai")}しても待ちが悪く` : line`アガリ率が下がり`;
    return line`${slower}、${term("daten")}も下がります。`;
  },
  notCloser: (count, reason) => line`${shanten(count)}のまま、${reason}`,
  foldReason(point, { nameOf }) {
    const [who, safer, risky] = [nameOf(point.player), tile(point.safer), tile(point.risky)];
    const only = point.isForAll ? [] : line`${who}には`;
    if (point.players.length > 1) return line`${safer}は${join(point.players.map(nameOf), "、")}の全員がロンできませんが、${risky}は当たるかもしれません。`;
    return line`${safer}は${point.basis === "river" ? line`${who}がすでに切った牌で` : line`${who}のリーチ後に通っていて`}、${only}ロンされませんが、${risky}は当たるかもしれません。`;
  },
  slight: (subject, reason) => line`${even(subject)}ほぼ同じですが、${reason}`,
  equalHand: (subject, reason) => line`${even(subject)}速さと${term("daten")}は同じですが、${reason}`,
  push(why, count, nameOf) {
    const hand = shanten(count);
    switch (why.code) {
      case "RON": return line`${hand}のうえ、ロンなら${num(why.min, "点")}${why.max > why.min ? "以上" : ""}なので、勝負する価値があります。`;
      case "AVERAGE": return line`${hand}のうえ、アガれば平均約${about(why.points)}なので、勝負する価値があります。`;
      case "LAST_CHANCE": return line`最後の局なので、オリると今の${num(why.place, "着")}で終わります。`;
      case "NO_RYANMEN": return line`${why.basis === "kabe" ? line`${kindList(why.block?.by ?? [], "ja")}が四枚とも見えているので` : why.block?.isOwn ? line`${nameOf(why.player)}が${kindList(why.block.by, "ja")}をすでに切っているので` : line`${kindList(why.block?.by ?? [], "ja")}が${nameOf(why.player)}のリーチ後に通っているので`}、両面待ちには当たらず、手は${hand}です。`;
      case "NO_SAFE_TILE": return line`確実に安全な牌がないので、オリるより${hand}を生かすほうが得です。`;
      case "WIDE_WAIT": return line`待ちが${num(why.count, "枚")}も残っていて、先にアガれる見込みが大きいです。`;
      case "FEW_DRAWS": return line`この局はもうすぐ終わるので、${hand}を保てばノーテン罰符を払わずに済みます。`;
      case "LIKELY_WIN": return line`${hand}で、この局にアガる確率は約${percent(why.chance)}です。`;
      case "LOW_RISK": return line`この牌で${term("houjuu")}する確率は約${percent(why.chance)}と低く、手は${hand}です。`;
    }
  },
  next(next, yakuOf) {
    switch (next.code) {
      case "WIN_NOW": {
        const points = num(next.points, "点");
        if (next.endsGame) return line`${points}をもらって、${num(next.to, "着")}で対局が終わります。`;
        return next.to < next.from ? line`${points}をもらって、${num(next.from, "着")}から${num(next.to, "着")}に上がります。` : line`${points}です。`;
      }
      case "ADVANCE": return line`${kindList(next.kinds, "ja")}の${num(next.count, "枚")}のどれかが来れば${term("tenpai")}です。`;
      case "STEP_UP": return line`${shantenName(next.shanten, "ja")}になる牌は${num(next.count, "枚")}あります。`;
      case "PON": return line`${tile(next.tile)}が出たら、ポンしても${term("tenpai")}です。`;
      case "CALL_KEEPS": return next.yaku ? line`${yakuOf(next.yaku)}があるので、鳴いても${term("daten")}はほぼ変わりません。` : line`鳴いても${term("daten")}はほぼ変わりません。`;
      case "WAIT": if (next.endsFirst && !next.isFuriten) return line`${kindList(next.kinds, "ja")}でアガれば、点数にかかわらず${term("top")}で終わります。`;
        return next.isFuriten ? line`${kindList(next.kinds, "ja")}をツモればアガリです。` : line`${kindList(next.kinds, "ja")}待ちで、残りは${num(next.count, "枚")}です。`;
      case "SAFE_NEXT": return next.isSame ? line`${tile(next.tile)}がもう一枚あるので、次の番も安全です。` : line`次は${tile(next.tile)}が${next.everyone ? "リーチした全員に" : ""}安全です。`;
    }
  },
  splitHead: (axis) => axis === "place" ? line`着順を守るか、${term("top")}だけを狙うかで分かれます。`
    : axis === "risk" ? line`安全にいくか、危険でも勝負するかで分かれます。` : line`差は大きくありません。何を取るかで分かれます。`,
  trait: { fast: "安くても速く", big: "遅くても高く", safe: "安全に行くなら", push: "危険でも勝負するなら", steady: "着順を安定して守るなら", first: "トップ以外に意味がないなら" },
  instead: (cost) => line`その代わり、${cost}`,
  same: (subjects, isExact) => subjects.length === 2
    ? line`${nameOnly(subjects[0]!)}と${nameOnly(subjects[1]!)}、どちら${subjects.every(isTile) ? "を切って" : "で"}も${isExact ? "" : "ほぼ"}同じです。`
    : line`${join(subjects.map(nameOnly), "、")}、どれ${subjects.every(isTile) ? "を切って" : "で"}も${isExact ? "" : "ほぼ"}同じです。`,
  callFirst: ({ steps: [first] }) => first.type === "chi" ? line`${tiles(first.use)}でチーします。` : line`ポンします。`,
  sameAfterCall: (subjects, isExact) => line`切る牌は${subjects.length === 2 ? line`${nameOnly(subjects[0]!)}と${nameOnly(subjects[1]!)}、どちら` : line`${join(subjects.map(nameOnly), "、")}、どれ`}でも${isExact ? "" : "ほぼ"}同じです。`,
  longShot: (points, chance) => line`${term("daten")}は平均約${about(points)}低いですが、どちらもアガリ率が${Math.max(1, Math.ceil(chance * 100))}%以下なので、差は小さいです。`,
  common(trait, count, nameOf) {
    const all = count === 2 ? "どちらも" : "どれも";
    switch (trait.code) {
      case "IDLE_HONORS": return line`${all}自分には${term("yaku")}にならない、孤立した${term("jihai")}です。`;
      case "ISOLATED": return line`${all}隣につながる牌がない、孤立した牌です。`;
      case "SAFE": return trait.isRiver ? line`${all}${join(trait.players.map(nameOf), "、")}がすでに切った牌なので、ロンされません。`
        : line`${all}${join(trait.players.map(nameOf), "、")}${trait.players.length > 1 ? "の全員に" : "に"}ロンされない牌です。`;
      case "WAITS": return line`${all}待ちが同じ${num(trait.count, "枚")}残ります。`;
      case "WIDTH": return line`${all}${widthOf(trait.shanten)}が同じ${num(trait.count, "枚")}残ります。`;
    }
  },
};

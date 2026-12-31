import type { Level, TileFace, TileKind } from "@contract";
import { faceOf } from "../advisor/tiles";
import type { Confidence, DangerShape } from "../advisor/types";
import { join, kindList, line, num, term, tile, tiles } from "./inline";
import { placeName, shantenName, shapeName } from "./names";
import type { CheapWin, PlanVerdict, Phrasebook, Rest, RouteFacts } from "./phrasebook";
import type { Inline } from "./types";

const PATTERN_NOTE = line`（${term("houjuu")}率ではありません）`;

const pictures = (kinds: TileKind[]): Inline => tiles(kinds.map(faceOf));

/** 56筒の両面待ちや34筒の両面待ち */
function ryanmenList(blocked: TileKind[][]): Inline[] {
  return join(blocked.map((holds) => line`${pictures(holds)}の${term("ryanmen")}待ち`), "や");
}

/** 68筒のカンチャン、89筒のペンチャン、シャンポン、単騎 */
function remainingList(remaining: DangerShape[]): Inline[] {
  return join(remaining.map(({ shape, holds }) =>
    shape === "shanpon" || shape === "tanki" ? [shapeName(shape)] : line`${pictures(holds)}の${shapeName(shape)}`,
  ), "、");
}

function patterns(combinations: number): Inline[] {
  return line`当たるパターンは${num(combinations, "通り")}です${PATTERN_NOTE}。`;
}

/** スジや壁で両面が消えたあとに残る待ちを伝える */
function stillDangerous({ level, shapes, combinations }: Rest): Inline[] {
  if (level === "none") return line`残る待ちの形もありません。`;
  if (level === "pairOnly") return line`当たるのは${remainingList(shapes)}だけです。${patterns(combinations)}`;
  return line`ただし、${remainingList(shapes)}には当たることがあります。${patterns(combinations)}`;
}

const SHAPE_PHRASES = {
  pair: (faces: TileFace[]) => line`${tile(faces[0]!)}の${term("toitsu")}`,
  triplet: (faces: TileFace[]) => line`${tile(faces[0]!)}の${term("kootsu")}`,
  run: (faces: TileFace[]) => line`${tiles(faces)}の${term("shuntsu")}`,
  ryanmen: (faces: TileFace[]) => line`${tiles(faces)}の${term("ryanmen")}ターツ`,
  kanchan: (faces: TileFace[]) => line`${tiles(faces)}のカンチャンターツ`,
  penchan: (faces: TileFace[]) => line`${tiles(faces)}のペンチャンターツ`,
};

function pointsRange(min: number, max: number): Inline[] {
  return min === max ? [num(max, "点")] : line`${min}〜${num(max, "点")}`;
}

const CONFIDENCE_LABELS: Record<Confidence, string> = {
  clear: "この一手", close: "微差", split: "意見が分かれる",
};
const LEVEL_WORDS: Record<Level, string> = { low: "弱める", mid: "普通にする", high: "強める" };
const PLAN_LABELS: Record<PlanVerdict, Inline[]> = {
  push: [term("oshi")], detour: [term("mawashi")], fold: [term("ori")], win: line`アガリ`,
  split: line`意見が分かれる`,
};

const gap = (points: number): Inline[] => (points === 0 ? line`同点` : line`${num(points, "点")}差`);

function cheapWin(cheap: CheapWin | null): Inline[] {
  switch (cheap?.type) {
    case undefined: return [];
    case "stays": return line`安いアガリでは${placeName(cheap!.place)}のまま終わります。`;
    case "dealerContinues": return line`安いアガリでは${term("oya")}が続き、対局は終わりません。`;
    case "continues": return line`安いアガリでは30000点に届かず、次の局に続きます。`;
  }
}

function routePhrase({ method, seat, points, payment }: RouteFacts): Inline[] {
  if (method === "ron") return line`${seat!}から${num(points, "点")}以上のロン`;
  const paid = payment!.fromDealer === null ? `${payment!.fromNonDealer}点オール` : `${payment!.fromNonDealer}・${payment!.fromDealer}`;
  return line`${paid}以上のツモ`;
}

export const ja: Phrasebook = {
  basis: { calculated: "計算値", estimated: "推定" },
  reasons: {
    ukeire: ({ kinds, kindCount, count }) => {
      const amount = line`${num(kindCount, "種")}${num(count, "枚")}`;
      return { line: line`受け入れは${amount}`, body: line`受け入れは${kinds ? line`${kindList(kinds)}の` : []}${amount}です。` };
    },
    ukeireLess: ({ kindCount, count, diff, top }) => ({
      line: line`受け入れが${num(count, "枚")}に減る`,
      body: line`受け入れは${num(kindCount, "種")}${num(count, "枚")}で、${top}より${num(diff, "枚")}少なくなります。`,
    }),
    ukeireMore: ({ kindCount, count, diff, top }) => ({
      line: line`受け入れは${top}より${num(diff, "枚")}多い`,
      body: line`受け入れは${num(kindCount, "種")}${num(count, "枚")}で、${top}より${num(diff, "枚")}多くなります。`,
    }),
    waitLost: ({ kinds, kindCount }) => {
      const all = kinds ? kindList(kinds) : line`${num(kindCount, "種")}の牌`;
      return { line: line`${all}では待てなくなる`, body: line`切ると、${all}では待てなくなります。` };
    },
    ukeireLost: ({ kinds, kindCount, count }) => {
      const all = kinds ? kindList(kinds) : line`${num(kindCount, "種")}の牌`;
      return {
        line: line`${all}（${num(count, "枚")}）を受け入れられなくなる`,
        body: line`切ると、${all}の${num(count, "枚")}を受け入れられなくなります。`,
      };
    },
    worthUnavoidable: ({ shanten }) => ({
      line: line`進み具合を保つなら、どれを切っても形が崩れる`,
      body: line`${shantenName(shanten)}を保つには、何かの形を崩すしかありません。`,
    }),
    worthValue: ({ other, max, otherMax }) => ({
      line: line`${other}より高い手を狙える`,
      body: line`ロンは最大${num(max, "点")}で、${other}の最大${num(otherMax, "点")}より高い手を狙えます。`,
    }),
    worthGrowth: ({ other, count, otherCount }) => ({
      line: line`受け入れをさらに広げられる牌が多い`,
      body: line`受け入れをさらに広げられる牌は${num(count, "枚")}で、${other}の${num(otherCount, "枚")}より多くなります。`,
    }),
    worthWidth: ({ other, count, otherCount, backTo }) => ({
      line: line`${backTo === null ? "" : line`${shantenName(backTo)}に戻るが、`}受け入れは${other}より${num(count - otherCount, "枚")}多い`,
      body: line`受け入れは${num(count, "枚")}で、${other}の${num(otherCount, "枚")}より広くなります。`,
    }),
    shantenKept: ({ shanten }) => ({ line: line`${shantenName(shanten)}のまま`, body: line`${shantenName(shanten)}のままです。` }),
    winPassed: ({ to }) => ({ line: line`アガリを見送ることになる`, body: line`ツモアガリを見送って、${shantenName(to)}に戻ります。` }),
    tenpaiBroken: ({ to }) => ({ line: line`テンパイが崩れる`, body: line`テンパイを崩して、${shantenName(to)}に戻ります。` }),
    shantenBack: ({ from, to }) => ({
      line: line`${shantenName(to)}に戻る`, body: line`${shantenName(from)}から${shantenName(to)}に戻ります。`,
    }),
    shantenAdvanced: ({ from, to }) => ({
      line: line`${shantenName(to)}に進む`, body: line`${shantenName(from)}から${shantenName(to)}に進みます。`,
    }),
    farFromWin: ({ shanten }) => ({
      line: line`まだ${shantenName(shanten)}で、必要な牌が多い`, body: line`自分はまだ${shantenName(shanten)}です。`,
    }),

    wait: ({ shape, kinds, kindCount, count }) => {
      const wait = shape === "kanchan" || shape === "penchan"
        ? line`${shape === "kanchan" ? "カン" : "ペン"}${kindList(kinds)}待ち`
        : shape === "multi" ? line`${kindList(kinds)}待ち`
        : line`${kindList(kinds)}の${shapeName(shape)}待ち`;
      const amount = line`${kindCount === null ? "" : num(kindCount, "種")}${num(count, "枚")}`;
      return { line: line`${wait}、${amount}`, body: line`${wait}で、${amount}あります。` };
    },
    waitLess: ({ kinds, count, diff, top }) => ({
      line: line`待ちが${num(count, "枚")}に減る`,
      body: line`${kinds.length > 0 ? line`待ちは${kindList(kinds)}の` : "残りの待ちは"}${num(count, "枚")}で、${top}より${num(diff, "枚")}少なくなります。`,
    }),
    waitValues: ({ isRiichi, values }) => {
      const all = join(values.map(({ tile: face, ron, detail }) => {
        if (ron === null) return line`${tile(face)}は${term("yaku")}なし`;
        return line`${tile(face)}は${num(ron, "点")}${detail ? line`（${num(detail.fu, "符")}${num(detail.han, "翻")}）` : []}`;
      }), "、");
      return {
        line: line`${isRiichi ? "リーチ" : "ダマ"}のロンで${all}`,
        body: line`${isRiichi ? "リーチしてロンなら、" : "リーチせずにロンなら、"}${all}です。`,
      };
    },
    valueRange: ({ min, max, isRiichi }) => {
      const value = line`${isRiichi ? "リーチしてロンなら" : "ロンなら"}${pointsRange(min, max)}`;
      return { line: value, body: line`最短でアガったときの${term("daten")}は、${value}です。` };
    },
    valueLess: ({ top, max, topMax }) => ({
      line: line`${term("daten")}が下がる`,
      body: line`${top}より${term("daten")}が下がり、ロンは最大${num(max, "点")}です（${top}は最大${num(topMax, "点")}）。`,
    }),
    valueMore: ({ top, max, topMax }) => ({
      line: line`${top}より${term("daten")}が高くなる可能性がある`,
      body: line`ロンは最大${num(max, "点")}で、${top}の最大${num(topMax, "点")}より高くなります。`,
    }),
    riichiGivesYaku: () => ({
      line: line`リーチなら${term("yaku")}が付き、ロンできる`, body: line`リーチすれば${term("yaku")}が付き、ロンでもアガれます。`,
    }),
    riichiRaisesValue: ({ from, to }) => ({
      line: line`リーチで${term("daten")}が上がる`,
      body: line`リーチすると、ロンの最大が${num(from, "点")}から${num(to, "点")}に上がります。`,
    }),
    damaRon: ({ yaku }) => ({
      line: line`ダマでもロンできる（${join(yaku, "・")}）`, body: line`${join(yaku, "・")}が付くので、リーチしなくてもロンできます。`,
    }),
    damaNoYaku: () => ({
      line: line`${term("yaku")}がなく、ロンできない`,
      body: line`リーチしないと${term("yaku")}がなく、ロンできません。ツモならアガれます。`,
    }),
    damaNoYakuSome: ({ kinds }) => ({
      line: line`${kindList(kinds)}ではロンできない`,
      body: line`リーチしないと、${kindList(kinds)}には${term("yaku")}がなくロンできません。`,
    }),
    damaCanFold: () => ({
      line: line`次に危ない牌を引いたら、オリに回れる`, body: line`リーチしていないので、次に危ない牌を引いたらオリに回れます。`,
    }),
    riichiLocks: () => ({
      line: line`リーチ後はオリられない`, body: line`リーチ後は、${term("tacha")}からリーチが入ってもオリられません。`,
    }),
    furitenMissed: () => ({
      line: line`見逃すと、この局はもうロンできない`,
      body: line`リーチ後にロンを見逃すと、この局はもうロンできません。ツモならアガれます。`,
    }),
    furitenUntilDraw: () => ({
      line: line`次にツモるまでロンできない`, body: line`ロンを見逃すと、次に自分がツモるまでロンできません。`,
    }),
    furiten: ({ kinds }) => ({
      line: line`フリテンで、ロンできない`,
      body: line`${kindList(kinds)}待ちですが、フリテンなのでロンできません。ツモならアガれます。`,
    }),

    doraLost: ({ tile: face, han }) => ({
      line: line`ドラを切るので、${num(han, "翻")}下がる`, body: line`${tile(face)}はドラなので、切ると${num(han, "翻")}下がります。`,
    }),
    shapeBroken: ({ shape, tiles: faces }) => {
      const broken = SHAPE_PHRASES[shape](faces);
      return { line: line`${broken}が崩れる`, body: line`${broken}が崩れます。` };
    },
    isolated: ({ tile: face }) => ({
      line: line`${term("koritsuhai")}なので、ほかの形を崩さない`,
      body: line`${tile(face)}は${term("koritsuhai")}なので、ほかの形を崩さずに切れます。`,
    }),
    usefulYakuhai: ({ tile: face }) => ({
      line: line`重なれば${term("yaku")}になる`, body: line`${tile(face)}は、重なれば${term("yaku")}になる可能性があります。`,
    }),
    usefulConnect: ({ tile: face }) => ({
      line: line`メンツの種になる牌`, body: line`${tile(face)}は、隣の牌を引けばターツになります。`,
    }),
    safeTileLater: ({ tile: face, discarded }) => ({
      line: line`${term("anzenpai")}として残しやすい牌`,
      body: line`${tile(face)}は場に${num(discarded, "枚")}切れていて、${term("anzenpai")}として残しやすい牌です。`,
    }),
    almostEqual: ({ top }) => ({ line: line`${top}より総合評価が低い`, body: line`${top}より総合評価が低くなります。` }),

    genbutsu: ({ tile: face, seat, isPassed, keptShanten }) => ({
      line: line`${seat}の${term("genbutsu")}${keptShanten === null ? "" : line`で、${shantenName(keptShanten)}のまま回せる`}`,
      body: isPassed
        ? line`${tile(face)}はリーチ後に通った牌で、${seat}の${term("genbutsu")}です。`
        : line`${tile(face)}は${seat}の${term("genbutsu")}です。`,
    }),
    suji: ({ tile: face, seat, by, blocked, rest }) => ({
      line: line`${kindList(by)}のスジ（当たるのは${num(rest.combinations, "通り")}）`,
      body: line`${tile(face)}は${kindList(by)}のスジなので、${seat}の${ryanmenList(blocked)}には当たりません。${stillDangerous(rest)}`,
    }),
    kabe: ({ wall, blocked, rest }) => ({
      line: line`${kindList(wall)}の${term("kabe")}（当たるのは${num(rest.combinations, "通り")}）`,
      body: line`${kindList(wall)}が4枚とも見えているので、${ryanmenList(blocked)}には当たりません。${stillDangerous(rest)}`,
    }),
    katasuji: ({ seat, by, blocked, open, combinations }) => ({
      line: line`${seat}に${term("katasuji")}で、当たるのは${num(combinations, "通り")}`,
      body: line`${kindList([by])}が通っているので、${ryanmenList(blocked)}には当たりません。反対側の${ryanmenList(open)}には当たる可能性があります。${patterns(combinations)}`,
    }),
    musuji: ({ seat, missing, open, combinations }) => ({
      line: line`${seat}に${term("musuji")}で、当たるのは${num(combinations, "通り")}`,
      body: line`${kindList(missing)}が通っていないので、${ryanmenList(open)}に当たる可能性があります。${patterns(combinations)}`,
    }),
    openHandDanger: ({ tile: face, seat, melds, cause }) => ({
      line: line`${melds}つ鳴いている${seat}に当たることがある`,
      body: line`${seat}は${melds}つ鳴いていて、テンパイしている可能性があります。${
        cause === "suit" ? line`鳴いた数牌は1色だけで、${tile(face)}も同じ色です。`
          : cause === "dora" ? line`${tile(face)}はドラなので、当たると高くつきます。`
          : line`${tile(face)}はまだ通っていません。`}`,
    }),
    safetyByPlayer: ({ tile: face, safe, risky }) => {
      const reason = { suji: line`${term("suji")}`, kabe: line`${term("kabe")}の外側`, katasuji: line`${term("katasuji")}`, musuji: line`${term("musuji")}`, honor: line`まだ通っていない${term("jihai")}` };
      const risks = (tail: string) => join(risky.map(({ seat, label }) => line`${seat}には${reason[label]}`), "、").concat(line`${tail}`);
      if (risky.length === 0) return { line: line`${join(safe, "と")}の${term("genbutsu")}`, body: line`${tile(face)}は${join(safe, "と")}の${term("genbutsu")}なので、当たりません。` };
      const isLow = risky.every(({ label }) => label === "suji" || label === "kabe");
      return {
        line: line`${join(safe, "と")}には${term("genbutsu")}、${risks("")}`,
        body: line`${tile(face)}は${join(safe, "と")}には${term("genbutsu")}ですが、${risks(isLow ? "なので、危険は低めでも、当たることがあります。" : "なので、当たることがあります。")}`,
      };
    },
    honorDanger: ({ tile: face, seat, rest }) => ({
      line: line`${term("jihai")}で、${seat}に当たるのは${num(rest.combinations, "通り")}`,
      body: rest.level === "none"
        ? line`${tile(face)}を使う待ちの形は残っていません。`
        : line`${tile(face)}に当たるのは${remainingList(rest.shapes)}だけです。${patterns(rest.combinations)}`,
    }),
    safeTurnsOwn: ({ tile: face, copies, turns }) => ({
      line: line`${num(copies, "枚")}あるので${num(turns, "巡")}しのげる`,
      body: line`${tile(face)}は${num(copies, "枚")}あるので、${num(turns, "巡")}しのげます。`,
    }),
    safeTurnsMixed: ({ isAllGenbutsu, turns }) => ({
      line: line`ほかの牌と合わせて${num(turns, "巡")}しのげる`,
      body: line`ほかの${isAllGenbutsu ? term("genbutsu") : "危険度の低い牌"}と合わせて、${num(turns, "巡")}しのげます。`,
    }),

    winEndsFirst: ({ points }) => ({
      line: line`どのアガリでもトップ終了`, body: line`${num(points, "点")}のアガリでもトップ終了です。`,
    }),
    winPlace: ({ method, seats, points, score, place, gapToFirst }) => {
      const win = method === "tsumo"
        ? line`ツモ（${num(points, "点")}）なら` : line`${join(seats, "か")}から${num(points, "点")}をロンすれば`;
      if (gapToFirst === 0) {
        const reached = line`${win}${num(score, "点")}の${placeName(place)}`;
        return { line: reached, body: line`${reached}になります。` };
      }
      const short = line`${win}${num(score, "点")}で、トップに${num(gapToFirst, "点")}`;
      return { line: line`${short}届かない`, body: line`${short}届きません。` };
    },
    dealInPlace: ({ seat, score, place }) => ({
      line: line`${seat}の${term("mangan")}に${term("houjuu")}すると${placeName(place)}に落ちる`,
      body: line`${seat}の${term("mangan")}に${term("houjuu")}すると、${num(score, "点")}の${placeName(place)}に落ちます。`,
    }),
    reversalEasier: ({ ron, direct }) => ({
      line: line`リーチ棒を出すと、${num(2, "着")}の逆転条件が軽くなる`,
      body: line`リーチ棒を出すと、${num(2, "着")}の逆転条件が軽くなります。${term("tacha")}からのロンは${num(ron[0], "点")}から${num(ron[1], "点")}に、自分への${term("chokugeki")}は${num(direct[0], "点")}から${num(direct[1], "点")}に下がります。`,
    }),

    yakuConfirmed: ({ yaku }) => ({
      line: line`${join(yaku, "・")}で${term("yaku")}が確定する`, body: line`${join(yaku, "・")}で${term("yaku")}が確定します。`,
    }),
    yakuKept: ({ yaku, tile: face, type }) => ({
      line: line`すでに${join(yaku, "・")}があり、${term("yaku")}は残る`,
      body: line`すでに${join(yaku, "・")}があるので、${tile(face)}を${type === "pon" ? "ポン" : "チー"}しても${term("yaku")}は残ります。`,
    }),
    callNoYaku: ({ shanten }) => ({
      line: line`今の形では${term("yaku")}がなく、アガれない`,
      body: line`鳴けば${shantenName(shanten)}ですが、今の形では${term("yaku")}がありません。${term("haitei")}などの偶然${term("yaku")}を除けば、ロンでもツモでもアガれません。`,
    }),
    callNoYakuYet: ({ shanten }) => ({
      line: line`${term("yaku")}の見込みが立っていない`,
      body: line`鳴けば${shantenName(shanten)}ですが、${term("yaku")}の見込みが立っていません。最短で進めると、テンパイしてもアガれないおそれがあります。`,
    }),
    drawTenpai: () => ({ line: line`流局時のテンパイ料は狙える`, body: line`アガれなくても、流局時のテンパイ料は狙えます。` }),
    callYakuTsumoOnly: () => ({
      line: line`${term("yaku")}が付くのはツモだけで、ロンできない`,
      body: line`鳴くと、${term("yaku")}が付くのはツモのときだけです。ロンではアガれません。`,
    }),
    callYakuUnsure: () => ({
      line: line`${term("yaku")}がまだ確定しない`, body: line`鳴いた時点では、まだ${term("yaku")}が確定しません。`,
    }),
    callCompared: ({ lead, shanten: [passed, called], state, yaku, points, safeTurns, losesRiichi }) => {
      const gains = [
        ...(called < passed ? [called === 0
          ? { line: line`鳴けばすぐテンパイ`, say: line`鳴けばすぐテンパイです` }
          : { line: line`鳴けばテンパイまであと${num(called, "枚")}`, say: line`鳴けばテンパイまであと${num(called, "枚")}になります（鳴かなければ${num(passed, "枚")}）` }] : []),
        ...(yaku.length > 0
          ? [{ line: line`鳴けば${join(yaku, "・")}が確定する`, say: line`鳴けば${join(yaku, "・")}が確定して、どの待ちでもアガれます` }] : []),
      ];
      const costs = [
        ...(state === "none" ? [{ line: line`鳴くと${term("yaku")}がなく、アガりにくい`, say: line`鳴くと${term("yaku")}の見込みがなく、テンパイしてもアガれないおそれがあります` }] : []),
        ...(called > passed ? [{ line: line`鳴くとテンパイまでに必要な牌が増える`, say: line`鳴くとテンパイまでに必要な牌が${num(passed, "枚")}から${num(called, "枚")}に増えます` }] : []),
        ...(called === passed ? [{ line: line`鳴いてもテンパイまでに必要な牌が減らない`, say: line`鳴いてもテンパイまでに必要な牌は${num(called, "枚")}のままです` }] : []),
        ...(points ? [{ line: line`鳴くと最大${num(points[0], "点")}が${num(points[1], "点")}に下がる`, say: line`鳴くとロンの${term("daten")}が最大${num(points[0], "点")}から${num(points[1], "点")}に下がります` }] : []),
        ...(safeTurns ? [{ line: line`鳴くと守れるのが${num(safeTurns[0], "巡")}から${num(safeTurns[1], "巡")}に減る`, say: line`鳴くと手牌が減り、危険度の低い牌でしのげるのが${num(safeTurns[0], "巡")}から${num(safeTurns[1], "巡")}になります` }] : []),
        ...(state === "tsumoOnly" ? [{ line: line`鳴くとロンできない`, say: line`鳴くと${term("yaku")}が付くのはツモのときだけで、ロンできません` }] : []),
        ...(state === "some" ? [{ line: line`鳴くとアガれない待ちが残ることがある`, say: line`鳴くと${term("yaku")}が付かず、アガれない待ちが残ることがあります` }] : []),
        ...(losesRiichi ? [{ line: line`鳴くとリーチできない`, say: line`鳴くとリーチできなくなります` }] : []),
      ];
      const [first, rest] = lead === "gain" ? [gains, costs] : [costs, gains];
      const say = (facts: typeof gains) => join(facts.slice(0, 2).map((fact) => line`${fact.say}。`), "");
      return { line: first[0]!.line, body: line`${say(first)}${rest.length > 0 ? line`${lead === "gain" ? "ただし、" : "一方、"}${say(rest)}` : ""}` };
    },
    calledTileGone: ({ tile: face }) => ({
      line: line`${tile(face)}はもう残っていない`, body: line`${tile(face)}はもう残っていません。`,
    }),
    calledTileLeft: ({ tile: face, count }) => ({
      line: line`${tile(face)}は残り${num(count, "枚")}`, body: line`${tile(face)}は残り${num(count, "枚")}です。`,
    }),
    winNow: ({ points }) => ({ line: line`${num(points, "点")}のアガリ`, body: line`${num(points, "点")}のアガリです。` }),
  },

  forecast: {
    labels: {
      win: line`アガリ率`, dealIn: line`この局の${term("houjuu")}率`, dealInNow: line`この牌の${term("houjuu")}率`,
      points: line`平均${term("daten")}`, han: line`平均の翻数`, yaku: line`付きやすい${term("yaku")}`, top: line`${term("top")}率`,
    },
    rate: ({ percent, bound }) => {
      const suffix = bound === "under" ? "未満" : bound === "over" ? "以上" : "";
      return line`${bound === "about" ? "約" : ""}${percent}%${suffix}`;
    },
    points: (points, isExact) => line`${isExact ? "" : "約"}${num(points, "点")}`,
    han: (han, isExact) => line`${isExact ? "" : "約"}${num(han, "翻")}`,
    yaku: (yaku) => join(yaku.map(({ name, rate }) => line`${name} ${rate}`), "、"),
  },
  summary: {
    conclusion: ({ confidence, titles }) => {
      const all = join(titles, "、");
      switch (confidence) {
        case "split": return line`意見が分かれるところです。${all}が同率1位です。`;
        case "tied": return line`ほとんど差がなく、${all}が同率1位です。`;
        case "close": return line`差はわずかですが、${all}を推奨します。`;
        case "clear": return line`ここは${all}の一手です。`;
      }
    },
    lead: (title) => line`${title}：`,
    but: () => line`ただし、`,
    still: () => line`それでも、`,
    worthRisk: ({ win, points }) =>
      line`それでも、アガリ率は${win}、平均${term("daten")}は${points}と見込めるので、危険に見合うと見ています。`,
    next: (title) => line`次の候補は${title}です。`,
  },
  verdict: {
    discard: ({ isCall, confidence }) => line`${isCall ? "行動" : "打牌"}：${CONFIDENCE_LABELS[confidence]}`,
    plan: (verdict) => line`${term("oshihiki")}：${PLAN_LABELS[verdict]}`,
  },
  notices: {
    cpuOnly: () => line`アガリ率などの数値は、このゲームの相手（CPU）と打つときの目安です。人が相手だと変わります。`,
    styleChanged: (standard) => line`打ち方の設定により、推奨打牌が変わっています（標準設定なら${standard}）。`,
    outlineValue: () => line`アガリまでに必要な牌が多い手があるので、その${term("daten")}は大まかな見積もりです。`,
    callProvisional: () => line`鳴くかどうかの順位は暫定です。`,
  },
  conditions: {
    style: ({ axis, level }) => axis === "firstPlaceDrive"
      ? line`${term("top")}を狙う設定を${LEVEL_WORDS[level]}場合`
      : line`大きな${term("houjuu")}を避ける設定を${LEVEL_WORDS[level]}場合`,
    moreWaits: (count) => line`待ちが${num(count, "枚")}多く残っている場合`,
    fewerWaits: (count) => line`待ちが${num(count, "枚")}少ない場合`,
    riichiByDealer: (seat) => line`${seat}のリーチが${term("oya")}のリーチだった場合`,
    riichiByNonDealer: () => line`リーチ者が${term("oya")}でない場合`,
    evenScores: () => line`全員25000点の東1局の場合`,
  },
  goal: {
    early: ({ place, toNext, toFourth }) => {
      const next = place === 1 ? line`2着と${gap(toNext)}` : line`${term("top")}と${gap(toNext)}`;
      return line`現在${placeName(place)}（${next}${toFourth === null ? [] : line`、4着と${gap(toFourth)}`}）`;
    },
    anyWin: (target) => line`目標：${placeName(target)}終了 — どのアガリでも条件を満たします`,
    unreachable: ({ target, cheap }) => line`目標：${placeName(target)}終了 — ${cheapWin(cheap)}一度のアガリでは届きません。`,
    routes: ({ target, cheap, routes, isFar }) => {
      const far = isFar ? line`。今の手の${term("daten")}では届きにくい局面です` : [];
      return line`目標：${placeName(target)}終了 — ${cheapWin(cheap)}${join(routes.map(routePhrase), "、")}が条件です${far}`;
    },
  },
};

import type { PlayerIndex, TileFace } from "@contract";
import { faceOf } from "../advisor/tiles";
import type { Advice, Candidate, DangerShape, Reason, TileRef } from "../advisor/types";
import { join, kindList, line, num, term, tile, tiles } from "./inline";
import { candidateTitle, placeName, seatName, shantenName, shapeName, yakuName } from "./names";
import type { Inline } from "./types";

export type PhraseContext = { advice: Advice; candidate: Candidate; /** 방침이 드러나는 말을 붙이지 않는다 */ isHint?: boolean };
/** line은 라벨용 보통형, body는 본문용 です・ます */
type Phrase = { line: Inline[]; body: Inline[] };

const PATTERN_NOTE = line`（${term("houjuu")}率ではありません）`;

const pictures = (kinds: number[]): Inline => tiles(kinds.map(faceOf));

/** 56筒の両面待ちや34筒の両面待ち */
function ryanmenList(blocked: number[][]): Inline[] {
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

/** 스지나 벽으로 양면이 사라진 뒤 남는 대기를 알려준다 */
function stillDangerous(remaining: DangerShape[], combinations: number): Inline[] {
  if (remaining.length === 0) return line`残る待ちの形もありません。`;
  const isPairOnly = remaining.every(({ shape }) => shape === "shanpon" || shape === "tanki");
  if (isPairOnly) return line`当たるのは${remainingList(remaining)}だけです。${patterns(combinations)}`;
  return line`ただし、${remainingList(remaining)}には当たることがあります。${patterns(combinations)}`;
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

const riverPlayer = (evidence: TileRef[]): PlayerIndex | null => {
  const [first] = evidence;
  return first?.at === "river" ? first.player : null;
};

export function phraseOf(reason: Reason, { advice, candidate, isHint = false }: PhraseContext): Phrase {
  const seat = (player: PlayerIndex) => seatName(player, advice.dealer);
  const fromDealer = (player: PlayerIndex) => (player - advice.dealer + 4) % 4;
  const mySeat = fromDealer(advice.me);
  const topCandidate = advice.candidates.find(({ id }) => id === advice.ranking[0]!.candidateId)!;
  const topTitle = candidateTitle(topCandidate, advice.candidates);

  switch (reason.code) {
    case "UKEIRE": {
      const count = line`${num(reason.kinds.length, "種")}${num(reason.count, "枚")}`;
      const kinds = reason.kinds.length <= 8 ? line`${kindList(reason.kinds)}の` : [];
      return { line: line`受け入れは${count}`, body: line`受け入れは${kinds}${count}です。` };
    }
    case "UKEIRE_LESS":
      return {
        line: line`受け入れが${num(reason.count, "枚")}に減る`,
        body: line`受け入れは${num(reason.kinds, "種")}${num(reason.count, "枚")}で、${topTitle}より${num(reason.bestCount - reason.count, "枚")}少なくなります。`,
      };
    case "UKEIRE_MORE":
      return {
        line: line`受け入れは${topTitle}より${num(reason.count - reason.bestCount, "枚")}多い`,
        body: line`受け入れは${num(reason.kinds, "種")}${num(reason.count, "枚")}で、${topTitle}より${num(reason.count - reason.bestCount, "枚")}多くなります。`,
      };
    case "UKEIRE_LOST": {
      const all = reason.kinds.length <= 6 ? kindList(reason.kinds) : line`${num(reason.kinds.length, "種")}の牌`;
      if (reason.isWait) return { line: line`${all}では待てなくなる`, body: line`切ると、${all}では待てなくなります。` };
      return {
        line: line`${all}（${num(reason.count, "枚")}）を受け入れられなくなる`,
        body: line`切ると、${all}の${num(reason.count, "枚")}を受け入れられなくなります。`,
      };
    }
    case "WORTH_COST": {
      if (reason.by === "unavoidable") {
        return { line: line`進み具合を保つなら、どれを切っても形が崩れる`, body: line`${shantenName(candidate.shanten)}を保つには、何かの形を崩すしかありません。` };
      }
      const against = advice.candidates.find(({ id }) => id === reason.against)!;
      const other = candidateTitle(against, advice.candidates);
      if (reason.by === "value") {
        return {
          line: line`${other}より高い手を狙える`,
          body: line`ロンは最大${num(reason.max, "点")}で、${other}の最大${num(reason.otherMax, "点")}より高い手を狙えます。`,
        };
      }
      if (reason.by === "growth") {
        return {
          line: line`受け入れをさらに広げられる牌が多い`,
          body: line`受け入れをさらに広げられる牌は${num(reason.count, "枚")}で、${other}の${num(reason.otherCount, "枚")}より多くなります。`,
        };
      }
      return {
        line: line`${candidate.shanten > against.shanten ? line`${shantenName(candidate.shanten)}に戻るが、` : ""}受け入れは${other}より${num(reason.count - reason.otherCount, "枚")}多い`,
        body: line`受け入れは${num(reason.count, "枚")}で、${other}の${num(reason.otherCount, "枚")}より広くなります。`,
      };
    }
    case "SHANTEN_KEPT":
      return { line: line`${shantenName(reason.shanten)}のまま`, body: line`${shantenName(reason.shanten)}のままです。` };
    case "SHANTEN_BACK":
      return reason.from === 0
        ? { line: line`テンパイが崩れる`, body: line`テンパイを崩して、${shantenName(reason.to)}に戻ります。` }
        : { line: line`${shantenName(reason.to)}に戻る`, body: line`${shantenName(reason.from)}から${shantenName(reason.to)}に戻ります。` };
    case "SHANTEN_ADVANCED":
      return {
        line: line`${shantenName(reason.to)}に進む`,
        body: line`${shantenName(reason.from)}から${shantenName(reason.to)}に進みます。`,
      };
    case "FAR_FROM_WIN":
      return { line: line`まだ${shantenName(reason.shanten)}で、アガリが遠い`, body: line`自分はまだ${shantenName(reason.shanten)}です。` };

    case "WAIT": {
      const isNamed = reason.shape !== "multi" && reason.shape !== "ryanmen";
      const wait = reason.shape === "kanchan" || reason.shape === "penchan"
        ? line`${reason.shape === "kanchan" ? "カン" : "ペン"}${kindList(reason.kinds)}待ち`
        : reason.shape === "multi" ? line`${kindList(reason.kinds)}待ち`
        : line`${kindList(reason.kinds)}の${shapeName(reason.shape)}待ち`;
      const count = isNamed && reason.kinds.length === 1 ? [num(reason.count, "枚")] : line`${num(reason.kinds.length, "種")}${num(reason.count, "枚")}`;
      return { line: line`${wait}、${count}`, body: line`${wait}で、${count}あります。` };
    }
    case "WAIT_LESS":
      return {
        line: line`待ちが${num(reason.count, "枚")}に減る`,
        body: line`待ちは${kindList(reason.kinds)}の${num(reason.count, "枚")}で、${topTitle}より${num(reason.bestCount - reason.count, "枚")}少なくなります。`,
      };
    case "WAIT_VALUES": {
      const values = join(reason.values.map(({ tile: face, ron, han, fu }) => {
        if (ron === null) return line`${tile(face)}は${term("yaku")}なし`;
        const detail = han > 0 && han < 5 ? line`（${num(fu, "符")}${num(han, "翻")}）` : [];
        return line`${tile(face)}は${num(ron, "点")}${detail}`;
      }), "、");
      const lead = reason.riichi ? line`リーチしてロンなら、` : line`リーチせずにロンなら、`;
      return { line: line`${reason.riichi ? "リーチ" : "ダマ"}のロンで${values}`, body: line`${lead}${values}です。` };
    }
    case "VALUE_RANGE": {
      const points = pointsRange(reason.min, reason.max);
      const premise = reason.riichi ? line`リーチしてロンなら` : line`ロンなら`;
      return {
        line: line`${premise}${points}`,
        body: line`最短でアガったときの${term("daten")}は、${premise}${points}です。`,
      };
    }
    case "VALUE_LESS":
      return {
        line: line`${term("daten")}が下がる`,
        body: line`${topTitle}より${term("daten")}が下がり、ロンは最大${num(reason.max, "点")}です（${topTitle}は最大${num(reason.bestMax, "点")}）。`,
      };
    case "VALUE_MORE":
      return {
        line: line`${topTitle}より${term("daten")}が高くなる可能性がある`,
        body: line`ロンは最大${num(reason.max, "点")}で、${topTitle}の最大${num(reason.otherMax, "点")}より高くなります。`,
      };
    case "RIICHI_RAISES_VALUE":
      if (reason.from === 0) {
        return { line: line`リーチなら${term("yaku")}が付き、ロンできる`, body: line`リーチすれば${term("yaku")}が付き、ロンでもアガれます。` };
      }
      return {
        line: line`リーチで${term("daten")}が上がる`,
        body: line`リーチすると、ロンの最大が${num(reason.from, "点")}から${num(reason.to, "点")}に上がります。`,
      };
    case "DAMA_RON": {
      const yaku = join(reason.yaku.map((id) => yakuName(id, mySeat, advice.roundWind)), "・");
      return { line: line`ダマでもロンできる（${yaku}）`, body: line`${yaku}が付くので、リーチしなくてもロンできます。` };
    }
    case "DAMA_NO_YAKU":
      return reason.isAll
        ? { line: line`${term("yaku")}がなく、ロンできない`, body: line`リーチしないと${term("yaku")}がなく、ロンできません。ツモならアガれます。` }
        : {
            line: line`${kindList(reason.kinds)}ではロンできない`,
            body: line`リーチしないと、${kindList(reason.kinds)}には${term("yaku")}がなくロンできません。`,
          };
    case "DAMA_CAN_FOLD":
      return { line: line`次に危ない牌を引いたら、オリに回れる`, body: line`リーチしていないので、次に危ない牌を引いたらオリに回れます。` };
    case "RIICHI_LOCKS":
      return { line: line`リーチ後はオリられない`, body: line`リーチ後は、${term("tacha")}からリーチが入ってもオリられません。` };
    case "FURITEN":
      if (reason.by === "missed") {
        return { line: line`見逃すと、この局はもうロンできない`, body: line`リーチ後にロンを見逃すと、この局はもうロンできません。ツモならアガれます。` };
      }
      if (reason.by === "untilDraw") {
        return { line: line`次にツモるまでロンできない`, body: line`ロンを見逃すと、次に自分がツモるまでロンできません。` };
      }
      return {
        line: line`フリテンで、ロンできない`,
        body: line`${kindList(reason.kinds)}待ちですが、フリテンなのでロンできません。ツモならアガれます。`,
      };

    case "DORA_LOST":
      return {
        line: line`ドラを切るので、${num(reason.han, "翻")}下がる`,
        body: line`${tile(reason.tile)}はドラなので、切ると${num(reason.han, "翻")}下がります。`,
      };
    case "SHAPE_BROKEN": {
      const shape = SHAPE_PHRASES[reason.shape](reason.tiles);
      return { line: line`${shape}が崩れる`, body: line`${shape}が崩れます。` };
    }
    case "ISOLATED":
      return { line: line`${term("koritsuhai")}なので、ほかの形を崩さない`, body: line`${tile(reason.tile)}は${term("koritsuhai")}なので、ほかの形を崩さずに切れます。` };
    case "TILE_USEFUL":
      return reason.use === "yakuhai"
        ? { line: line`重なれば${term("yaku")}になる`, body: line`${tile(reason.tile)}は、重なれば${term("yaku")}になる可能性があります。` }
        : { line: line`メンツの種になる牌`, body: line`${tile(reason.tile)}は、隣の牌を引けばターツになります。` };
    case "SAFE_TILE_LATER":
      return {
        line: line`${term("anzenpai")}として残しやすい牌`,
        body: line`${tile(reason.tile)}は場に${num(reason.discarded, "枚")}切れていて、${term("anzenpai")}として残しやすい牌です。`,
      };
    case "ALMOST_EQUAL":
      return { line: line`${topTitle}より総合評価が低い`, body: line`${topTitle}より総合評価が低くなります。` };

    case "GENBUTSU": {
      const owner = riverPlayer(reason.evidence);
      const isPassed = owner !== null && owner !== reason.player;
      return {
        line: genbutsuLine(isHint ? { ...candidate, plan: "fold" } : candidate, advice, line`${seat(reason.player)}の${term("genbutsu")}`),
        body: isPassed
          ? line`${tile(reason.tile)}はリーチ後に通った牌で、${seat(reason.player)}の${term("genbutsu")}です。`
          : line`${tile(reason.tile)}は${seat(reason.player)}の${term("genbutsu")}です。`,
      };
    }
    case "SUJI":
      return {
        line: line`${kindList(reason.by)}のスジ（当たるのは${num(reason.combinations, "通り")}）`,
        body: line`${tile(reason.tile)}は${kindList(reason.by)}のスジなので、${seat(reason.player)}の${ryanmenList(reason.blocked)}には当たりません。${stillDangerous(reason.remaining, reason.combinations)}`,
      };
    case "KABE":
      return {
        line: line`${kindList(reason.wall)}の${term("kabe")}（当たるのは${num(reason.combinations, "通り")}）`,
        body: line`${kindList(reason.wall)}が4枚とも見えているので、${ryanmenList(reason.blocked)}には当たりません。${stillDangerous(reason.remaining, reason.combinations)}`,
      };
    case "KATASUJI":
      return {
        line: line`${seat(reason.player)}に${term("katasuji")}で、当たるのは${num(reason.combinations, "通り")}`,
        body: line`${kindList([reason.by])}が通っているので、${ryanmenList(reason.blocked)}には当たりません。反対側の${ryanmenList(ryanmenOf(reason.remaining))}には当たる可能性があります。${patterns(reason.combinations)}`,
      };
    case "MUSUJI":
      return {
        line: line`${seat(reason.player)}に${term("musuji")}で、当たるのは${num(reason.combinations, "通り")}`,
        body: line`${kindList(reason.missing)}が通っていないので、${ryanmenList(ryanmenOf(reason.remaining))}に当たる可能性があります。${patterns(reason.combinations)}`,
      };
    case "HONOR_DANGER":
      return {
        line: line`${term("jihai")}で、${seat(reason.player)}に当たるのは${num(reason.combinations, "通り")}`,
        body: reason.remaining.length === 0
          ? line`${tile(reason.tile)}を使う待ちの形は残っていません。`
          : line`${tile(reason.tile)}に当たるのは${remainingList(reason.remaining)}だけです。${patterns(reason.combinations)}`,
      };
    case "SAFE_TURNS": {
      if (reason.copies >= reason.turns) {
        return {
          line: line`${num(reason.copies, "枚")}あるので${num(reason.turns, "巡")}しのげる`,
          body: line`${tile(reason.tile)}は${num(reason.copies, "枚")}あるので、${num(reason.turns, "巡")}しのげます。`,
        };
      }
      return {
        line: line`ほかの牌と合わせて${num(reason.turns, "巡")}しのげる`,
        body: line`ほかの${candidate.danger.every(({ label }) => label === "genbutsu") ? [term("genbutsu")] : "危険度の低い牌"}と合わせて、${num(reason.turns, "巡")}しのげます。`,
      };
    }

    case "WIN_ENDS_FIRST":
      return {
        line: line`どのアガリでもトップ終了`,
        body: line`${num(reason.points, "点")}のアガリでもトップ終了です。`,
      };
    case "WIN_PLACE": {
      const win = reason.method === "tsumo" ? line`ツモ（${num(reason.points, "点")}）なら` : line`${join([...reason.from].sort((a, b) => fromDealer(a) - fromDealer(b)).map((player) => [seat(player)]), "か")}から${num(reason.points, "点")}をロンすれば`;
      const gap = reason.gapToFirst > 0 ? line`で、トップに${num(reason.gapToFirst, "点")}届かない` : [];
      const gapBody = reason.gapToFirst > 0 ? line`で、トップに${num(reason.gapToFirst, "点")}届きません。` : line`になります。`;
      const place = reason.gapToFirst > 0 ? [num(reason.score, "点")] : line`${num(reason.score, "点")}の${placeName(reason.place)}`;
      return { line: line`${win}${place}${gap}`, body: line`${win}${place}${gapBody}` };
    }
    case "DEAL_IN_PLACE":
      return {
        line: line`${seat(reason.player)}の${term("mangan")}に${term("houjuu")}すると${placeName(reason.place)}に落ちる`,
        body: line`${seat(reason.player)}の${term("mangan")}に${term("houjuu")}すると、${num(reason.score, "点")}の${placeName(reason.place)}に落ちます。`,
      };
    case "REVERSAL_EASIER":
      return {
        line: line`リーチ棒を出すと、${num(2, "着")}の逆転条件が軽くなる`,
        body: line`リーチ棒を出すと、${num(2, "着")}の逆転条件が軽くなります。${term("tacha")}からのロンは${num(reason.ron[0], "点")}から${num(reason.ron[1], "点")}に、自分への${term("chokugeki")}は${num(reason.direct[0], "点")}から${num(reason.direct[1], "点")}に下がります。`,
      };

    case "YAKU_CONFIRMED": {
      const yaku = join(reason.yaku.map((id) => yakuName(id, mySeat, advice.roundWind)), "・");
      return { line: line`${yaku}で${term("yaku")}が確定する`, body: line`${yaku}で${term("yaku")}が確定します。` };
    }
    case "YAKU_KEPT": {
      const yaku = join(reason.yaku.map((id) => yakuName(id, mySeat, advice.roundWind)), "・");
      return {
        line: line`すでに${yaku}があり、${term("yaku")}は残る`,
        body: line`すでに${yaku}があるので、${tile(reason.tile)}を${reason.type === "pon" ? "ポン" : "チー"}しても${term("yaku")}は残ります。`,
      };
    }
    // 손을 바꾸면 역이 붙을 수도 있으므로, 살펴본 범위를 넘어 화료할 수 없다고 단정하지 않는다.
    case "CALL_NO_YAKU": {
      const name = shantenName(candidate.shanten);
      if (candidate.shanten === 0) {
        return {
          line: line`今の形では${term("yaku")}がなく、アガれない`,
          body: line`鳴けば${name}ですが、今の形では${term("yaku")}がありません。${term("haitei")}などの偶然${term("yaku")}を除けば、ロンでもツモでもアガれません。`,
        };
      }
      return {
        line: line`${term("yaku")}の見込みが立っていない`,
        body: line`鳴けば${name}ですが、${term("yaku")}の見込みが立っていません。最短で進めると、テンパイしてもアガれないおそれがあります。`,
      };
    }
    case "DRAW_TENPAI":
      return { line: line`流局時のテンパイ料は狙える`, body: line`アガれなくても、流局時のテンパイ料は狙えます。` };
    case "CALL_YAKU_UNSURE":
      if (reason.isTsumoOnly) {
        return { line: line`${term("yaku")}が付くのはツモだけで、ロンできない`, body: line`鳴くと、${term("yaku")}が付くのはツモのときだけです。ロンではアガれません。` };
      }
      return { line: line`${term("yaku")}がまだ確定しない`, body: line`鳴いた時点では、まだ${term("yaku")}が確定しません。` };
    case "MENZEN_LOST":
      return { line: line`${term("menzen")}ではなくなり、リーチできない`, body: line`鳴くと${term("menzen")}ではなくなり、リーチはできません。` };
    case "MENZEN_KEPT":
      if (!reason.canRiichi) return { line: line`${term("menzen")}のままで、守りやすい`, body: line`鳴かなければ手牌が減らないので、守備力が残ります。` };
      return { line: line`${term("menzen")}のままで、リーチできる`, body: line`鳴かなければ${term("menzen")}のままなので、リーチができ、守備力も残ります。` };
    case "CALLED_TILE_LEFT":
      return reason.count === 0
        ? { line: line`${tile(faceOf(reason.kind))}はもう残っていない`, body: line`${tile(faceOf(reason.kind))}はもう残っていません。` }
        : {
            line: line`${tile(faceOf(reason.kind))}は残り${num(reason.count, "枚")}`,
            body: line`${tile(faceOf(reason.kind))}は残り${num(reason.count, "枚")}です。`,
          };
    case "WIN_NOW":
      return { line: line`${num(reason.points, "点")}のアガリ`, body: line`${num(reason.points, "点")}のアガリです。` };
  }
}

const ryanmenOf = (remaining: DangerShape[]): number[][] =>
  remaining.filter(({ shape }) => shape === "ryanmen").map(({ holds }) => holds);

/** 現物이라는 이유에, 손을 살리는지 접는지를 붙인다 */
function genbutsuLine({ shanten, plan }: Candidate, { candidates }: Advice, genbutsu: Inline[]): Inline[] {
  const best = Math.min(...candidates.map((candidate) => candidate.shanten));
  if (plan === "fold") return genbutsu;
  return shanten === best && shanten <= 2 ? line`${genbutsu}で、${shantenName(shanten)}のまま回せる` : genbutsu;
}

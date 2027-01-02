import type { Level, TileFace, TileKind } from "@contract";
import { faceOf } from "../advisor/tiles";
import type { Confidence, DangerShape } from "../advisor/types";
import { join, kindList as kindListOf, koLine as line, num, term, tile, tiles, withCommas } from "./inline";
import { placeName, shantenName as shantenNameOf, shapeName } from "./names";
import type { CheapWin, PlanVerdict, Phrasebook, Rest, RouteFacts } from "./phrasebook";
import type { Inline } from "./types";

const kindList = (kinds: TileKind[]) => kindListOf(kinds, "ko");
const shantenName = (shanten: number) => shantenNameOf(shanten, "ko");
const pictures = (kinds: TileKind[]): Inline => tiles(kinds.map(faceOf));

/** 「56통 양면, 34통 양면」 */
function ryanmenList(blocked: TileKind[][]): Inline[] {
  return join(blocked.map((holds) => line`${pictures(holds)} ${term("ryanmen")}`), ", ");
}

/** 「68통 간짱, 89통 변짱, 샨퐁, 단기」 */
function remainingList(remaining: DangerShape[]): Inline[] {
  return join(remaining.map(({ shape, holds }) =>
    shape === "shanpon" || shape === "tanki" ? [shapeName(shape)] : line`${pictures(holds)} ${shapeName(shape)}`,
  ), ", ");
}

function patterns(combinations: number): Inline[] {
  return line`쏘이는 조합은 ${num(combinations, "通り")}[이에요](쏘일 확률이 아니에요).`;
}

function stillDangerous({ level, shapes, combinations }: Rest): Inline[] {
  if (level === "none") return line`다른 대기 모양도 남아 있지 않아요.`;
  if (level === "pairOnly") return line`쏘일 수 있는 건 ${remainingList(shapes)}뿐이에요. ${patterns(combinations)}`;
  return line`다만 ${remainingList(shapes)}에는 쏘일 수 있어요. ${patterns(combinations)}`;
}

const SHAPE_PHRASES = {
  pair: (faces: TileFace[]) => line`${tile(faces[0]!)} ${term("toitsu")}`,
  triplet: (faces: TileFace[]) => line`${tile(faces[0]!)} ${term("kootsu")}`,
  run: (faces: TileFace[]) => line`${tiles(faces)} ${term("shuntsu")}`,
  ryanmen: (faces: TileFace[]) => line`${tiles(faces)} ${term("ryanmen")} ${term("taatsu")}`,
  kanchan: (faces: TileFace[]) => line`${tiles(faces)} ${term("kanchan")} ${term("taatsu")}`,
  penchan: (faces: TileFace[]) => line`${tiles(faces)} ${term("penchan")} ${term("taatsu")}`,
};

function pointsRange(min: number, max: number): Inline[] {
  return min === max ? [num(max, "点")] : line`${min}~${num(max, "点")}`;
}

const CONFIDENCE_LABELS: Record<Confidence, string> = {
  clear: "확실한 차이", close: "근소한 차이", split: "의견이 갈림",
};
const LEVEL_WORDS: Record<Level, string> = { low: "낮췄을 때", mid: "보통으로 했을 때", high: "높였을 때" };
const PLAN_LABELS: Record<PlanVerdict, Inline[]> = {
  push: [term("oshi")], detour: [term("mawashi")], fold: [term("ori")], win: line`화료`,
  split: line`의견이 갈림`,
};

const gap = (points: number): Inline[] => (points === 0 ? line`동점` : line`${num(points, "点")} 차이`);

function cheapWin(cheap: CheapWin | null): Inline[] {
  switch (cheap?.type) {
    case undefined: return [];
    case "stays": return line`싼 화료로는 ${placeName(cheap!.place)} 그대로 끝나요. `;
    case "dealerContinues": return line`싼 화료로는 ${term("oya")}이 이어져서 대국이 끝나지 않아요. `;
    case "continues": return line`싼 화료로는 30,000점이 안 돼서 다음 국으로 넘어가요. `;
  }
}

function routePhrase({ method, seat, points, payment }: RouteFacts): Inline[] {
  if (method === "ron") return line`${seat!}에게 ${num(points, "点")} 이상 론`;
  const paid = payment!.fromDealer === null ? `${withCommas(payment!.fromNonDealer)}점 올` : `${withCommas(payment!.fromNonDealer)}·${withCommas(payment!.fromDealer)}점`;
  return line`${paid} 이상 쯔모`;
}

export const ko: Phrasebook = {
  basis: { calculated: "계산값", estimated: "추정" },
  reasons: {
    ukeire: ({ kinds, kindCount, count }) => {
      const amount = line`${num(kindCount, "種")} ${num(count, "枚")}`;
      return { line: line`유효패 ${amount}`, body: line`유효패는 ${amount}${kinds ? line`(${kindList(kinds)})` : []}[이에요].` };
    },
    ukeireLess: ({ kindCount, count, diff, top }) => ({
      line: line`유효패가 ${num(count, "枚")}[으로] 줄어든다`,
      body: line`유효패는 ${num(kindCount, "種")} ${num(count, "枚")}[으로], ${top}보다 ${num(diff, "枚")} 적어요.`,
    }),
    ukeireMore: ({ kindCount, count, diff, top }) => ({
      line: line`유효패가 ${top}보다 ${num(diff, "枚")} 많다`,
      body: line`유효패는 ${num(kindCount, "種")} ${num(count, "枚")}[으로], ${top}보다 ${num(diff, "枚")} 많아요.`,
    }),
    waitLost: ({ kinds, kindCount }) => {
      const all = kinds ? kindList(kinds) : line`${num(kindCount, "種")}`;
      return { line: line`${all}[을] 기다릴 수 없게 된다`, body: line`버리면 ${all}[을] 더는 기다릴 수 없어요.` };
    },
    ukeireLost: ({ kinds, kindCount, count }) => {
      const all = line`유효패 ${kinds ? kindList(kinds) : num(kindCount, "種")} ${num(count, "枚")}`;
      return { line: line`${all}[을] 잃는다`, body: line`버리면 ${all}[을] 잃어요.` };
    },
    worthUnavoidable: ({ shanten }) => ({
      line: line`샹텐을 지키려면 뭘 버려도 모양이 깨진다`,
      body: line`${shantenName(shanten)}[을] 지키려면 어느 모양이든 하나는 깨야 해요.`,
    }),
    worthValue: ({ other, max, otherMax }) => ({
      line: line`${other}보다 비싼 손패를 노릴 수 있다`,
      body: line`론하면 최대 ${num(max, "点")}[이라], ${other}의 최대 ${num(otherMax, "点")}보다 비싼 손패를 노릴 수 있어요.`,
    }),
    worthGrowth: ({ other, count, otherCount }) => ({
      line: line`유효패를 더 늘려 줄 패가 많다`,
      body: line`유효패를 더 늘려 줄 패가 ${num(count, "枚")}[으로], ${other}의 ${num(otherCount, "枚")}보다 많아요.`,
    }),
    worthWidth: ({ other, count, otherCount, backTo }) => ({
      line: line`${backTo === null ? "" : line`${shantenName(backTo)}[으로] 돌아가지만, `}유효패가 ${other}보다 ${num(count - otherCount, "枚")} 많다`,
      body: line`유효패가 ${num(count, "枚")}[으로], ${other}의 ${num(otherCount, "枚")}보다 많아요.`,
    }),
    shantenKept: ({ shanten }) => ({ line: line`${shantenName(shanten)} 그대로`, body: line`${shantenName(shanten)} 그대로예요.` }),
    winPassed: ({ to }) => ({ line: line`화료를 넘기게 된다`, body: line`쯔모 화료를 넘기고 ${shantenName(to)}[으로] 돌아가요.` }),
    tenpaiBroken: ({ to }) => ({ line: line`텐파이가 깨진다`, body: line`텐파이를 깨고 ${shantenName(to)}[으로] 돌아가요.` }),
    shantenBack: ({ from, to }) => ({
      line: line`${shantenName(to)}[으로] 돌아간다`, body: line`${shantenName(from)}에서 ${shantenName(to)}[으로] 돌아가요.`,
    }),
    shantenAdvanced: ({ from, to }) => ({
      line: line`${shantenName(to)}[이] 된다`, body: line`${shantenName(from)}에서 ${shantenName(to)}[이] 돼요.`,
    }),
    farFromWin: ({ shanten }) => ({
      line: line`아직 ${shantenName(shanten)}[이라] 필요한 패가 많다`, body: line`내 손패는 아직 ${shantenName(shanten)}[이에요].`,
    }),

    wait: ({ shape, kinds, kindCount, count }) => {
      const wait = line`${kindList(kinds)}${shape === "multi" ? "" : line` ${shapeName(shape)}`} 대기`;
      const amount = line`${kindCount === null ? "" : line`${num(kindCount, "種")} `}${num(count, "枚")}`;
      return { line: line`${wait}, ${amount}`, body: line`${wait}로, ${amount} 남아 있어요.` };
    },
    waitLess: ({ kinds, count, diff, top }) => ({
      line: line`대기가 ${num(count, "枚")}[으로] 줄어든다`,
      body: line`${kinds.length > 0 ? line`대기는 ${kindList(kinds)}` : "남은 대기는"} ${num(count, "枚")}[으로], ${top}보다 ${num(diff, "枚")} 적어요.`,
    }),
    waitValues: ({ isRiichi, values }) => {
      const all = join(values.map(({ tile: face, ron, detail }) => {
        if (ron === null) return line`${tile(face)}[은] ${term("yaku")} 없음`;
        return line`${tile(face)}[은] ${num(ron, "点")}${detail ? line`(${num(detail.han, "翻")} ${num(detail.fu, "符")})` : []}`;
      }), ", ");
      return {
        line: line`${isRiichi ? "리치하고" : "다마텐으로"} 론하면 ${all}`,
        body: line`${isRiichi ? "리치하고" : "리치하지 않고"} 론하면 ${all}[이에요].`,
      };
    },
    valueRange: ({ min, max, isRiichi }) => ({
      line: line`${isRiichi ? "리치하고 론하면" : "론하면"} ${pointsRange(min, max)}`,
      body: line`가장 빨리 화료하면 ${term("daten")}은 ${pointsRange(min, max)}[이에요](${isRiichi ? "리치하고 론할 때" : "론할 때"}).`,
    }),
    valueLess: ({ top, max, topMax }) => ({
      line: line`${term("daten")}이 낮아진다`,
      body: line`론 ${term("daten")}이 최대 ${num(max, "点")}[으로], ${top}의 최대 ${num(topMax, "点")}보다 낮아요.`,
    }),
    valueMore: ({ top, max, topMax }) => ({
      line: line`${top}보다 ${term("daten")}이 높아질 수 있다`,
      body: line`론하면 최대 ${num(max, "点")}[으로], ${top}의 최대 ${num(topMax, "点")}보다 높아요.`,
    }),
    riichiGivesYaku: () => ({
      line: line`리치하면 ${term("yaku")}이 생겨 론할 수 있다`, body: line`리치하면 ${term("yaku")}이 생겨서 론으로도 화료할 수 있어요.`,
    }),
    riichiRaisesValue: ({ from, to }) => ({
      line: line`리치하면 ${term("daten")}이 올라간다`,
      body: line`리치하면 론 ${term("daten")}이 최대 ${num(from, "点")}에서 ${num(to, "点")}[으로] 올라가요.`,
    }),
    damaRon: ({ yaku }) => ({
      line: line`다마텐으로도 론할 수 있다(${join(yaku, "·")})`,
      body: line`${join(yaku, "·")}[이] 있어서 리치하지 않아도 론할 수 있어요.`,
    }),
    damaNoYaku: () => ({
      line: line`${term("yaku")}이 없어 론할 수 없다`,
      body: line`리치하지 않으면 ${term("yaku")}이 없어서 론할 수 없어요. 쯔모로는 화료할 수 있어요.`,
    }),
    damaNoYakuSome: ({ kinds }) => ({
      line: line`${kindList(kinds)}[은] 론할 수 없다`,
      body: line`리치하지 않으면 ${kindList(kinds)}에는 ${term("yaku")}이 없어서 론할 수 없어요.`,
    }),
    damaCanFold: () => ({
      line: line`다음에 위험한 패를 뽑으면 내릴 수 있다`, body: line`리치하지 않았으니, 다음에 위험한 패를 뽑으면 내릴 수 있어요.`,
    }),
    riichiLocks: () => ({
      line: line`리치하면 내릴 수 없다`, body: line`리치한 뒤에는 ${term("tacha")}가 리치해도 내릴 수 없어요.`,
    }),
    furitenMissed: () => ({
      line: line`넘기면 이번 국에는 더 이상 론할 수 없다`,
      body: line`리치한 뒤에 론을 넘기면 이번 국에는 더 이상 론할 수 없어요. 쯔모로는 화료할 수 있어요.`,
    }),
    furitenUntilDraw: () => ({
      line: line`다음 쯔모까지 론할 수 없다`, body: line`론을 넘기면 다음 내 쯔모까지 론할 수 없어요.`,
    }),
    furiten: ({ kinds }) => ({
      line: line`${term("furiten")}이라 론할 수 없다`,
      body: line`${kindList(kinds)} 대기지만, ${term("furiten")}이라 론할 수 없어요. 쯔모로는 화료할 수 있어요.`,
    }),

    doraLost: ({ tile: face, han }) => ({
      line: line`도라를 버려서 ${num(han, "翻")} 낮아진다`, body: line`${tile(face)}[은] 도라라서, 버리면 ${num(han, "翻")} 낮아져요.`,
    }),
    shapeBroken: ({ shape, tiles: faces }) => {
      const broken = SHAPE_PHRASES[shape](faces);
      return { line: line`${broken}[이] 깨진다`, body: line`${broken}[이] 깨져요.` };
    },
    isolated: ({ tile: face }) => ({
      line: line`${term("koritsuhai")}라 다른 모양이 깨지지 않는다`,
      body: line`${tile(face)}[은] ${term("koritsuhai")}라, 버려도 다른 모양이 깨지지 않아요.`,
    }),
    usefulYakuhai: ({ tile: face }) => ({
      line: line`겹치면 ${term("yaku")}이 될 수 있는 패`, body: line`${tile(face)}[은] 겹치면 ${term("yaku")}이 될 수 있어요.`,
    }),
    usefulConnect: ({ tile: face }) => ({
      line: line`${term("mentsu")}으로 키울 수 있는 패`, body: line`${tile(face)}[은] 이웃한 패를 뽑으면 ${term("taatsu")}가 돼요.`,
    }),
    safeTileLater: ({ tile: face, discarded }) => ({
      line: line`${term("anzenpai")}로 남겨 두기 좋은 패`,
      body: line`${tile(face)}[은] 이미 ${num(discarded, "枚")} 버려져서, ${term("anzenpai")}로 남겨 두기 좋아요.`,
    }),
    almostEqual: ({ top }) => ({ line: line`${top}보다 종합 평가가 낮다`, body: line`${top}보다 종합 평가가 낮아요.` }),

    genbutsu: ({ tile: face, seat, isPassed, keptShanten }) => ({
      line: line`${seat}의 ${term("genbutsu")}${keptShanten === null ? "" : line`이고, ${shantenName(keptShanten)}[을] 지킬 수 있다`}`,
      body: isPassed
        ? line`${tile(face)}[은] 리치 뒤에 통과된 패라, ${seat}의 ${term("genbutsu")}이에요.`
        : line`${tile(face)}[은] ${seat}의 ${term("genbutsu")}이에요.`,
    }),
    suji: ({ tile: face, seat, by, blocked, rest }) => ({
      line: line`${kindList(by)}의 ${term("suji")} (쏘이는 조합 ${num(rest.combinations, "通り")})`,
      body: line`${tile(face)}[은] ${kindList(by)}의 ${term("suji")}라서, ${seat}의 ${ryanmenList(blocked)} 대기에는 쏘이지 않아요. ${stillDangerous(rest)}`,
    }),
    kabe: ({ wall, blocked, rest }) => ({
      line: line`${kindList(wall)} ${term("kabe")} (쏘이는 조합 ${num(rest.combinations, "通り")})`,
      body: line`${kindList(wall)}[이] 4장 다 보여서, ${ryanmenList(blocked)} 대기에는 쏘이지 않아요. ${stillDangerous(rest)}`,
    }),
    katasuji: ({ seat, by, blocked, open, combinations }) => ({
      line: line`${seat}에게 ${term("katasuji")}, 쏘이는 조합 ${num(combinations, "通り")}`,
      body: line`${kindList([by])}[이] 통과돼서 ${ryanmenList(blocked)} 대기에는 쏘이지 않아요. 반대쪽 ${ryanmenList(open)} 대기에는 쏘일 수 있어요. ${patterns(combinations)}`,
    }),
    musuji: ({ seat, missing, open, combinations }) => ({
      line: line`${seat}에게 ${term("musuji")}, 쏘이는 조합 ${num(combinations, "通り")}`,
      body: line`${kindList(missing)}[이] 아직 통과되지 않아서, ${ryanmenList(open)} 대기에 쏘일 수 있어요. ${patterns(combinations)}`,
    }),
    openHandDanger: ({ tile: face, seat, melds, cause }) => ({
      line: line`${melds}번 운 ${seat}에게 쏘일 수 있다`,
      body: line`${seat}[은] ${melds}번 울어서 이미 텐파이일 수 있어요. ${
        cause === "suit" ? line`운 수패는 1색뿐이고, ${tile(face)}도 같은 색이에요.`
          : cause === "dora" ? line`${tile(face)}[은] 도라라서, 쏘이면 크게 잃어요.`
          : line`${tile(face)}[은] 아직 통과되지 않았어요.`}`,
    }),
    safetyByPlayer: ({ tile: face, safe, risky }) => {
      const reason = { suji: line`${term("suji")}`, kabe: line`${term("kabe")} 바깥`, katasuji: line`${term("katasuji")}`, musuji: line`${term("musuji")}`, honor: line`아직 통과되지 않은 ${term("jihai")}` };
      const risks = (tail: Inline[]) => join(risky.map(({ seat, label }) => line`${seat}에게는 ${reason[label]}`), ", ").concat(tail);
      if (risky.length === 0) return { line: line`${join(safe, ", ")} 모두의 ${term("genbutsu")}`, body: line`${tile(face)}[은] ${join(safe, ", ")} 모두에게 ${term("genbutsu")}이라 쏘이지 않아요.` };
      const isLow = risky.every(({ label }) => label === "suji" || label === "kabe");
      return {
        line: line`${join(safe, ", ")}에게는 ${term("genbutsu")}, ${risks([])}`,
        body: line`${tile(face)}[은] ${join(safe, ", ")}에게는 ${term("genbutsu")}이지만, ${risks([])}[이라] ${isLow ? "위험이 낮은 편이어도 쏘일 수 있어요." : "쏘일 수 있어요."}`,
      };
    },
    honorDanger: ({ tile: face, seat, rest }) => ({
      line: line`${term("jihai")}, ${seat}에게 쏘이는 조합 ${num(rest.combinations, "通り")}`,
      body: rest.level === "none"
        ? line`${tile(face)}[을] 쓰는 대기 모양은 남아 있지 않아요.`
        : line`${tile(face)}[이] 쏘일 수 있는 건 ${remainingList(rest.shapes)}뿐이에요. ${patterns(rest.combinations)}`,
    }),
    safeTurnsOwn: ({ tile: face, copies, turns }) => ({
      line: line`${num(copies, "枚")} 있어서 ${num(turns, "巡")} 버틸 수 있다`,
      body: line`${tile(face)}[이] ${num(copies, "枚")} 있어서, ${num(turns, "巡")} 버틸 수 있어요.`,
    }),
    safeTurnsMixed: ({ isAllGenbutsu, turns }) => ({
      line: line`다른 패까지 합쳐 ${num(turns, "巡")} 버틸 수 있다`,
      body: line`${isAllGenbutsu ? line`다른 ${term("genbutsu")}` : "덜 위험한 다른 패"}까지 합치면 ${num(turns, "巡")} 버틸 수 있어요.`,
    }),

    winEndsFirst: ({ points }) => ({
      line: line`어떤 화료든 ${term("top")}로 끝난다`, body: line`${num(points, "点")} 화료만으로도 ${term("top")}로 끝나요.`,
    }),
    winPlace: ({ method, seats, points, score, place, gapToFirst }) => {
      const win = method === "tsumo" ? line`${num(points, "点")}[을] 쯔모하면` : line`${joinOr(seats)}에게 ${num(points, "点")}[을] 론하면`;
      if (gapToFirst === 0) {
        const reached = line`${win} ${num(score, "点")}[으로] ${placeName(place)}`;
        return { line: reached, body: line`${reached}[이] 돼요.` };
      }
      const short = line`${win} ${num(score, "点")}[으로], ${term("top")}까지 ${num(gapToFirst, "点")}`;
      return { line: line`${short} 모자란다`, body: line`${short} 모자라요.` };
    },
    dealInPlace: ({ seat, score, place }) => ({
      line: line`${seat}의 ${term("mangan")}에 쏘이면 ${placeName(place)}[으로] 떨어진다`,
      body: line`${seat}의 ${term("mangan")}에 쏘이면 ${num(score, "点")}[이] 되어 ${placeName(place)}[으로] 떨어져요.`,
    }),
    reversalEasier: ({ ron, direct }) => ({
      line: line`리치봉을 내면 ${num(2, "着")}의 역전 조건이 쉬워진다`,
      body: line`리치봉을 내면 ${num(2, "着")}의 역전 조건이 쉬워져요. ${term("tacha")}에게 론할 때는 ${num(ron[0], "点")}에서 ${num(ron[1], "点")}[으로], 나를 ${term("chokugeki")}할 때는 ${num(direct[0], "点")}에서 ${num(direct[1], "点")}[으로] 내려가요.`,
    }),

    yakuConfirmed: ({ yaku }) => ({
      line: line`${join(yaku, "·")}[이] ${term("yaku")}으로 확정된다`, body: line`${join(yaku, "·")}[이] ${term("yaku")}으로 확정돼요.`,
    }),
    yakuKept: ({ yaku, tile: face, type }) => ({
      line: line`이미 ${join(yaku, "·")}[이] 있어서 ${term("yaku")}은 남는다`,
      body: line`이미 ${join(yaku, "·")}[이] 있어서, ${tile(face)}[을] ${type === "pon" ? "퐁" : "치"}해도 ${term("yaku")}은 남아요.`,
    }),
    callNoYaku: ({ shanten }) => ({
      line: line`지금 모양으로는 ${term("yaku")}이 없어 화료할 수 없다`,
      body: line`울면 ${shantenName(shanten)}지만, 지금 모양으로는 ${term("yaku")}이 없어요. ${term("haitei")}처럼 우연히 붙는 ${term("yaku")}이 아니면 론도 쯔모도 할 수 없어요.`,
    }),
    callNoYakuYet: ({ shanten }) => ({
      line: line`${term("yaku")}을 만들 길이 아직 안 보인다`,
      body: line`울면 ${shantenName(shanten)}[이] 되지만, ${term("yaku")}을 만들 길이 아직 안 보여요. 이대로 빨리만 가면 텐파이해도 화료하지 못할 수 있어요.`,
    }),
    drawTenpai: () => ({ line: line`유국 때 텐파이료는 노릴 수 있다`, body: line`화료하지 못해도 유국 때 텐파이료는 노릴 수 있어요.` }),
    callYakuTsumoOnly: () => ({
      line: line`쯔모할 때만 ${term("yaku")}이 붙어 론할 수 없다`,
      body: line`울면 쯔모할 때만 ${term("yaku")}이 붙어요. 론으로는 화료할 수 없어요.`,
    }),
    callYakuUnsure: () => ({
      line: line`${term("yaku")}이 아직 확정되지 않는다`, body: line`울어도 아직 ${term("yaku")}이 확정되지 않아요.`,
    }),
    callCompared: ({ lead, shanten: [passed, called], state, yaku, points, safeTurns, losesRiichi }) => {
      const gains = [
        ...(called < passed ? [called === 0
          ? { line: line`울면 바로 텐파이가 된다`, say: line`울면 바로 텐파이예요` }
          : { line: line`울면 텐파이까지 ${num(called, "枚")} 남는다`, say: line`울면 텐파이까지 ${num(called, "枚")} 남아요(안 울면 ${num(passed, "枚")})` }] : []),
        ...(yaku.length > 0
          ? [{ line: line`울면 ${join(yaku, "·")}[이] 확정된다`, say: line`울면 ${join(yaku, "·")}[이] 확정돼서, 어느 대기로도 화료할 수 있어요` }] : []),
      ];
      const costs = [
        ...(state === "none" ? [{ line: line`울면 ${term("yaku")}이 없어 화료하기 어렵다`, say: line`울면 ${term("yaku")}을 만들 길이 안 보여서, 텐파이해도 화료하지 못할 수 있어요` }] : []),
        ...(called > passed ? [{ line: line`울면 텐파이까지 필요한 패가 는다`, say: line`울면 텐파이까지 필요한 패가 ${num(passed, "枚")}에서 ${num(called, "枚")}으로 늘어요` }] : []),
        ...(called === passed ? [{ line: line`울어도 텐파이까지 필요한 패가 줄지 않는다`, say: line`울어도 텐파이까지 필요한 패는 ${num(called, "枚")} 그대로예요` }] : []),
        ...(points ? [{ line: line`울면 최대 ${num(points[0], "点")}에서 ${num(points[1], "点")}[으로] 싸진다`, say: line`울면 론 ${term("daten")}이 최대 ${num(points[0], "点")}에서 ${num(points[1], "点")}[으로] 떨어져요` }] : []),
        ...(safeTurns ? [{ line: line`울면 버틸 수 있는 게 ${num(safeTurns[0], "巡")}에서 ${num(safeTurns[1], "巡")}[으로] 준다`, say: line`울면 손패가 줄어, 덜 위험한 패로 버틸 수 있는 게 ${num(safeTurns[0], "巡")}에서 ${num(safeTurns[1], "巡")}[으로] 줄어요` }] : []),
        ...(state === "tsumoOnly" ? [{ line: line`울면 론할 수 없다`, say: line`울면 쯔모할 때만 ${term("yaku")}이 붙어서 론할 수 없어요` }] : []),
        ...(state === "some" ? [{ line: line`울면 화료하지 못하는 대기가 남을 수 있다`, say: line`울면 ${term("yaku")}이 안 붙어 화료하지 못하는 대기가 남을 수 있어요` }] : []),
        ...(losesRiichi ? [{ line: line`울면 리치할 수 없다`, say: line`울면 리치할 수 없어요` }] : []),
      ];
      const [first, rest] = lead === "gain" ? [gains, costs] : [costs, gains];
      const say = (facts: typeof gains) => join(facts.slice(0, 2).map((fact) => line`${fact.say}.`), " ");
      return { line: first[0]!.line, body: line`${say(first)}${rest.length > 0 ? line` ${lead === "gain" ? "다만 " : "그 대신 "}${say(rest)}` : ""}` };
    },
    calledTileGone: ({ tile: face }) => ({
      line: line`${tile(face)}[은] 더 남아 있지 않다`, body: line`${tile(face)}[은] 더 남아 있지 않아요.`,
    }),
    calledTileLeft: ({ tile: face, count }) => ({
      line: line`${tile(face)}[은] ${num(count, "枚")} 남았다`, body: line`${tile(face)}[은] ${num(count, "枚")} 남았어요.`,
    }),
    winNow: ({ points }) => ({ line: line`${num(points, "点")} 화료`, body: line`${num(points, "点")} 화료예요.` }),
  },

  forecast: {
    labels: {
      win: line`화료율`, dealIn: line`이번 국에 쏘일 확률`, dealInNow: line`이 패로 쏘일 확률`,
      points: line`평균 ${term("daten")}`, han: line`평균 판수`, yaku: line`잘 붙는 ${term("yaku")}`, top: line`${term("top")} 확률`,
    },
    rate: ({ percent, bound }) => {
      const suffix = bound === "under" ? " 미만" : bound === "over" ? " 이상" : "";
      return line`${bound === "about" ? "약 " : ""}${percent}%${suffix}`;
    },
    points: (points, isExact) => line`${isExact ? "" : "약 "}${num(points, "点")}`,
    han: (han, isExact) => line`${isExact ? "" : "약 "}${num(han, "翻")}`,
    yaku: (yaku) => join(yaku.map(({ name, rate }) => line`${name} ${rate}`), ", "),
  },
  summary: {
    conclusion: ({ confidence, titles }) => {
      const all = join(titles, ", ");
      switch (confidence) {
        case "split": return line`의견이 갈릴 만한 국면이에요. ${all}[이] 공동 1순위예요.`;
        case "tied": return line`거의 차이가 없어서 ${all}[이] 공동 1순위예요.`;
        case "close": return line`차이는 작지만 ${all}[을] 추천해요.`;
        case "clear": return line`여기서는 ${all}[이] 가장 좋아요.`;
      }
    },
    lead: (title) => line`${title}: `,
    but: () => line`다만 `,
    still: () => line`그래도 `,
    worthRisk: ({ win, points }) =>
      line`그래도 화료율 ${win}, 평균 ${term("daten")} ${points}[을] 기대할 수 있어서, 위험을 감수할 만해요.`,
    next: (title) => line`다음 후보는 ${title}[이에요]. `,
  },
  verdict: {
    discard: ({ isCall, confidence }) => line`${isCall ? "행동" : "타패"}: ${CONFIDENCE_LABELS[confidence]}`,
    plan: (verdict) => line`${term("oshihiki")}: ${PLAN_LABELS[verdict]}`,
  },
  notices: {
    cpuOnly: () => line`화료율 같은 수치는 이 게임의 상대(CPU)와 둘 때의 어림값이에요. 사람을 상대하면 달라져요.`,
    styleChanged: (standard) => line`성향 설정 때문에 추천이 달라졌어요(표준 설정이면 ${standard}).`,
    outlineValue: () => line`화료까지 필요한 패가 많은 손패가 있어서, 그 ${term("daten")}은 대략 어림한 값이에요.`,
    callProvisional: () => line`울지 말지의 순위는 아직 잠정이에요.`,
  },
  conditions: {
    style: ({ axis, level }) => axis === "firstPlaceDrive"
      ? line`${term("top")}를 노리는 설정을 ${LEVEL_WORDS[level]}`
      : line`크게 쏘이는 걸 피하는 설정을 ${LEVEL_WORDS[level]}`,
    moreWaits: (count) => line`대기가 ${num(count, "枚")} 더 남아 있을 때`,
    fewerWaits: (count) => line`대기가 ${num(count, "枚")} 적을 때`,
    riichiByDealer: (seat) => line`${seat}의 리치가 ${term("oya")}의 리치였을 때`,
    riichiByNonDealer: () => line`리치한 사람이 ${term("oya")}이 아닐 때`,
    evenScores: () => line`모두 25,000점인 동1국일 때`,
  },
  goal: {
    early: ({ place, toNext, toFourth }) => {
      const next = place === 1 ? line`2위와 ${gap(toNext)}` : line`${term("top")}와 ${gap(toNext)}`;
      return line`현재 ${placeName(place)} (${next}${toFourth === null ? [] : line`, 4위와 ${gap(toFourth)}`})`;
    },
    anyWin: (target) => line`목표: ${placeName(target)}로 끝내기 — 어떤 화료든 조건을 채워요`,
    unreachable: ({ target, cheap }) => line`목표: ${placeName(target)}로 끝내기 — ${cheapWin(cheap)}한 번의 화료로는 닿지 않아요.`,
    routes: ({ target, cheap, routes, isFar }) => {
      const far = isFar ? line`. 지금 손패의 ${term("daten")}으로는 닿기 어려워요` : [];
      const needed = line`${join(routes.map(routePhrase), ", ")}${routes.length > 1 ? " 중 하나" : ""}`;
      return line`목표: ${placeName(target)}로 끝내기 — ${cheapWin(cheap)}${needed}[이] 필요해요${far}`;
    },
  },
};

/** 「난차나 페차」「친이나 샤차」 */
function joinOr(items: Inline[][]): Inline[] {
  return items.reduce((all, item) => line`${all}[이나] ${item}`);
}

import type { Action, PlayerIndex, TileFace, TileKind, YakuId } from "@contract";
import { shownWin, valueOf } from "../advisor/brief";
import type { Advice, Aim, Candidate, Cause, Choice, Closing, Kan, LoneHonor, Metric, PickLabel, Review, Rival, TileRef, Verdict } from "../advisor/types";
import { DEFAULT_LANG, type Lang } from "../i18n/lang";
import { aimName, figure } from "./figures";
import { GUIDE_JA } from "./guide.ja";
import { GUIDE_KO } from "./guide.ko";
import { join } from "./inline";
import { yakuName } from "./names";
import type { Inline } from "./types";

/** 候補の呼び方。牌を切るだけなら牌の名前、ほかは行動の名前で呼ぶ。turnedは、同じ牌を切ってリーチするかどうかだけが違うとき */
export type Subject =
  | { type: "discard"; tile: TileFace }
  | { type: "riichi" | "dama"; tile: TileFace; isTurned: boolean }
  | { type: "pass" | "ron" | "tsumo" }
  | { type: "pon"; discard: TileFace }
  | { type: "chi"; use: TileFace[]; discard: TileFace };

export type Namer = { nameOf: (player: PlayerIndex) => Inline[]; yakuOf: (id: YakuId) => Inline[] };
/** 理由の言い方。whyは「〜が付かないので、」と数につなぎ、endは言い切る */
export type CauseText = { why: Inline[]; end: Inline[] };

export type GuideBook = {
  /** 解説は提案なので、切ることもオリることも、命じずに勧める。isCallChoiceは、見送るのが鳴きのとき */
  recommend: (subject: Subject, choice: { isFold: boolean; isCallChoice: boolean }) => Inline[];
  aim: (names: Inline[][]) => Inline[];
  /** 一枚だけの字牌を切る理由。seatとroundは、東から数えた自分の風と場の風 */
  loneHonor: (honor: LoneHonor, winds: { seat: number; round: number }) => Inline[];
  win: (win: NonNullable<Advice["brief"]["win"]>) => Inline[];
  /** 普通ならこれを切る。waitsはテンパイのときの待ち */
  usual: (subject: Subject, waits: TileKind[]) => Inline[];
  /** 推奨より手が早い点。wider = 受け入れの差。テンパイまでの近さが違えば、枚数は比べられないので近さを言う */
  speed: (subject: Subject, lead: { nearer: number; wider: number }) => Inline[];
  /** 一つの数を、比べた候補と推奨で並べる */
  gap: (metric: Metric, other: Subject, own: Subject, values: { other: Inline[]; own: Inline[] }, cause: CauseText | null) => Inline[];
  /** 相手が理由のときは、状況から話す */
  threat: (cause: Extract<Cause, { code: "THREAT" }>, subject: Subject, chance: Inline[], names: Namer & { isDealer: boolean }) => Inline[];
  risk: (subject: Subject, chance: Inline[]) => Inline[];
  /** 数の差がないとき、その行動の代償だけを言う */
  cost: (subject: Subject, cause: CauseText) => Inline[];
  but: (sentence: Inline[]) => Inline[];
  cause: (cause: Cause, names: Namer) => CauseText;
  /** 原因と、数がどれだけ変わるかを一文で言う。どの手にも当てはまる原因は、数と一緒でなければ理由にならない */
  priced: (metric: Metric, cause: CauseText, values: { from: Inline[]; to: Inline[] }, isMore: boolean) => Inline[];
  closing: (closing: Closing, other: Subject, own: Subject) => Inline[];
  /** 比べても、言える差がない */
  even: (other: Subject) => Inline[];
  topOnly: (own: Subject) => Inline[];
  verdict: (verdict: Verdict, labels: PickLabel[], subject: Subject, best: Subject) => Inline[];
  farther: (count: number) => Inline[];
  /** bestは、前の文でもう名前を挙げていればnull */
  changes: (best: Subject | null, gains: Change[], losses: Change[]) => Inline[];
  label: Record<PickLabel, Inline>;
  aimed: (name: Inline[], win: Inline[], points: Inline[]) => Inline[];
  overall: (win: Inline[], points: Inline[]) => Inline[];
  kan: (kan: Kan) => Inline[][];
};
export type Change = Review["changes"][number];

const BOOKS: Record<Lang, GuideBook> = { ja: GUIDE_JA, ko: GUIDE_KO };
/** 待ちの名前を並べるのは、一息で読める種類まで */
const MAX_LISTED_WAITS = 5;

/** evidenceは、文の根拠になった牌。画面が強調する */
export type GuideLine = { inlines: Inline[]; evidence: TileRef[] };
/** aimsは狙う役、overallは役を問わない全体の確率と期待点 */
export type GuideOption = { candidateId: Candidate["id"]; label: Inline[]; aims: Inline[]; overall: Inline[] };
export type GuideText = {
  lang: Lang;
  /** 結論の一行。三つの候補が分かれなければ、理由が続く */
  lines: GuideLine[];
  /** 推奨の理由。候補を並べる局面では、根拠のほうに載せる */
  reason: GuideLine[];
  /** 性格の違う候補が二つ以上あるときだけ */
  options: GuideOption[];
  /** 候補id → この手をどう見るか。推奨なら結論と理由 */
  notes: Record<Candidate["id"], GuideLine[]>;
  /** advice.kansと同じ並び */
  kans: GuideLine[][];
  /** 手牌の1枚 → それを切る候補のうち最善のもの */
  byTile: Partial<Record<TileFace, Candidate["id"]>>;
};

const discardOf = ({ steps }: Candidate) => {
  const last = steps.at(-1);
  return last?.type === "discard" ? last : null;
};

const callKey = ({ steps: [first] }: Candidate) => (first.type === "chi" ? `chi:${first.use.join()}` : first.type);

export function explainGuide(advice: Advice, lang: Lang = DEFAULT_LANG): GuideText {
  const book = BOOKS[lang];
  const { brief, me, dealer, roundWind, ranking } = advice;
  const candidateOf = new Map(advice.candidates.map((candidate) => [candidate.id, candidate]));
  const best = candidateOf.get(brief.candidateId)!;
  const names: Namer = {
    nameOf: (player) => [{ t: "text", s: `CPU ${(player - me + 4) % 4}` }],
    yakuOf: (id) => yakuName(id, (me - dealer + 4) % 4, roundWind, lang),
  };
  const say = (inlines: Inline[], evidence: TileRef[] = []): GuideLine => ({ inlines, evidence });
  const riichiTiles = new Set(advice.candidates.flatMap((each) => { const own = discardOf(each); return own?.riichi ? [own.tile] : []; }));

  /** againstは、文の中で並べる相手 */
  function subjectOf(candidate: Candidate, against?: Candidate): Subject {
    const [first] = candidate.steps;
    const own = discardOf(candidate);
    if (first.type === "pass" || first.type === "ron" || first.type === "tsumo") return { type: first.type };
    if (against && first.type !== "discard" && callKey(candidate) === callKey(against)) return { type: "discard", tile: own!.tile };
    if (first.type === "pon") return { type: "pon", discard: own!.tile };
    if (first.type === "chi") return { type: "chi", use: first.use, discard: own!.tile };
    const other = against && discardOf(against);
    const isTurned = other?.tile === own!.tile;
    if (own!.riichi) return { type: "riichi", tile: own!.tile, isTurned };
    return riichiTiles.has(own!.tile) ? { type: "dama", tile: own!.tile, isTurned } : { type: "discard", tile: own!.tile };
  }

  function reasonLines(): GuideLine[] {
    const { loneHonor, rival } = brief;
    // 普通の切り方と違うときは、その違いを言うほうが先
    if (!loneHonor || (rival && rival.by !== "next")) return rival ? rivalLines(rival) : [];
    const own = say(book.loneHonor(loneHonor, { seat: (me - dealer + 4) % 4, round: roundWind }), loneHonor.evidence);
    return [own, ...(rival?.gap ? rivalLines(rival) : [])];
  }

  function rivalLines({ candidateId, by, gap, cause, closing, evidence }: Rival): GuideLine[] {
    const rival = candidateOf.get(candidateId)!;
    const [other, own] = [subjectOf(rival, best), subjectOf(best, rival)];
    const lines: GuideLine[] = [];
    const waits = rival.ukeire.tiles.filter(({ count }) => count > 0).map(({ kind }) => kind);
    const lead = { nearer: best.shanten - rival.shanten, wider: rival.ukeire.total - best.ukeire.total };
    const hasNamedWaits = rival.shanten === 0 && (waits.length <= MAX_LISTED_WAITS || (lead.nearer === 0 && lead.wider === 0));
    if (by === "ukeire") lines.push(say(hasNamedWaits ? book.usual(other, waits) : brief.isFold && lead.nearer === 0 ? book.usual(other, []) : book.speed(other, lead)));
    const reason = middleOf();
    if (reason) lines.push(say(by === "ukeire" ? book.but(reason) : reason, evidence));
    if (closing?.code === "ALIKE" && !closing.more && !reason) lines.push(say(book.even(other)));
    else if (closing) lines.push(say(by === "ukeire" && !reason ? book.but(book.closing(closing, other, own)) : book.closing(closing, other, own)));
    if (!reason && !closing) lines.push(say(by === "ukeire" ? book.but(book.topOnly(own)) : book.topOnly(own)));
    return lines;

    function middleOf(): Inline[] | null {
      if (!gap) return cause && (by === "ukeire" ? book.cause(cause, names).end : book.cost(other, book.cause(cause, names)));
      const values = { other: figure(gap.metric, gap.other, lang), own: figure(gap.metric, gap.own, lang) };
      if (gap.metric !== "dealIn") return book.gap(gap.metric, other, own, values, cause && book.cause(cause, names));
      return cause?.code === "THREAT" ? book.threat(cause, other, values.other, { ...names, isDealer: cause.player === dealer }) : book.risk(other, values.other);
    }
  }

  const figureOf = (candidate: Candidate, metric: Metric) => figure(metric, valueOf(candidate, metric), lang);

  function noteOf({ candidateId, verdict, labels, farther, cause, metric, changes, evidence }: Review): GuideLine[] {
    const own = candidateOf.get(candidateId)!;
    const [subject, against] = [subjectOf(own, best), subjectOf(best, own)];
    const priced = cause?.code === "NO_RIICHI" ? changes.find((change) => change.metric === metric) : undefined;
    const rest = changes.filter((change) => change !== priced);
    const gains = rest.filter(({ isBetter }) => isBetter);
    const losses = rest.filter(({ isBetter }) => !isBetter);
    const reason = cause && book.cause(cause, names);
    const told = reason && (priced ? book.priced(priced.metric, reason, { from: figureOf(best, priced.metric), to: figureOf(own, priced.metric) }, priced.isMore) : reason.end);
    return [
      say(book.verdict(verdict, labels, subject, against)),
      ...(farther > 0 ? [say(book.farther(farther))] : []),
      ...(told ? [say(told, evidence)] : []),
      ...(rest.length > 0 ? [say(book.changes(verdict === "alike" ? null : against, gains, losses))] : []),
    ];
  }

  function optionOf({ candidateId, labels, aims }: Choice): GuideOption {
    const { forecast } = candidateOf.get(candidateId)!;
    const win = figure("win", forecast.win, lang);
    const told = (aim: Aim) => {
      const name = aimName(aim, advice, lang);
      // 全体と同じ数を二度書かない。
      return shownWin(aim.win) === shownWin(forecast.win) ? name : book.aimed(name, figure("win", aim.win, lang), figure("points", aim.points, lang));
    };
    return {
      candidateId, label: join(labels.map((label) => [book.label[label]]), { ja: "・", ko: "·" }[lang]),
      aims: join(aims.map(told), { ja: "、", ko: ", " }[lang]), overall: book.overall(win, figure("points", forecast.points ?? 0, lang)),
    };
  }

  const isDamaCompared = brief.rival?.by === "riichi";
  const head = say(join([
    book.recommend(subjectOf(best, isDamaCompared ? candidateOf.get(brief.rival!.candidateId) : undefined), { isFold: brief.isFold, isCallChoice: brief.rival?.by === "call" }),
    ...(brief.aim.length > 0 ? [book.aim(brief.aim.map(names.yakuOf))] : []),
  ], lang === "ko" ? " " : ""));
  const reason = brief.win ? [say(book.win(brief.win))] : reasonLines();
  const options = brief.picks.length > 1 ? brief.picks.map(optionOf) : [];
  const byTile: GuideText["byTile"] = {};
  for (const { candidateId } of ranking) {
    const [first] = candidateOf.get(candidateId)!.steps;
    if (first.type === "discard") byTile[first.tile] ??= candidateId;
  }
  return {
    lang, reason, options, byTile,
    lines: options.length > 0 ? [head] : [head, ...reason],
    notes: { [best.id]: [head, ...reason], ...Object.fromEntries(Object.values(brief.reviews).map((review) => [review.candidateId, noteOf(review)])) },
    kans: advice.kans.map((kan) => book.kan(kan).map((inlines) => say(inlines))),
  };
}

export const isSameKan = (a: Action, b: Action): boolean => JSON.stringify(a) === JSON.stringify(b);

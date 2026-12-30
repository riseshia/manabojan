import type { PlayerIndex, TileFace, YakuId } from "@contract";
import type { Advice, Candidate, Grade, NextStep, Opinion, Point, PushReason, SameTrait, TileRef, Trait } from "../advisor/types";
import { DEFAULT_LANG, type Lang } from "../i18n/lang";
import { GUIDE_JA } from "./guide.ja";
import { GUIDE_KO } from "./guide.ko";
import { join } from "./inline";
import { yakuName } from "./names";
import type { Inline } from "./types";

/** 候補の呼び方。同じ牌を切ってリーチするかどうかだけが違うときは、リーチとダマで呼ぶ */
export type Subject =
  | { type: "discard"; tile: TileFace }
  | { type: "riichi" | "dama" | "pass" | "pon" | "ron" | "tsumo" }
  | { type: "chi"; use: TileFace[]; isOnly: boolean };

/** 得る点の言い方。linkは「〜が、」と次へつなぐ形、endは言い切る形 */
export type Told = { link: Inline[]; end: Inline[] };
export type PointContext = {
  nameOf: (player: PlayerIndex) => Inline[];
  yakuOf: (id: YakuId) => Inline[];
  subject: Subject;
  /** 「6萬を切ると」のように、前の言葉がもう候補を名指ししている */
  isNamed: boolean;
  /** 一つの文に数を二つ入れないために、数を言わない */
  isPlain: boolean;
  /** 選択肢の一行。スマートフォンの幅に収まるよう、向かいの行が言う理由は省く */
  isShort: boolean;
  /** 差が小さいので、下がるときも「少し」と言う */
  isSlight: boolean;
  /** 本文の比べ方。「8000点から5000点に」と、前後の値まで言う */
  isMain: boolean;
  /** 選択肢の「押す」の行で、手の近さと一緒に言う平均の打点 */
  points: number | null;
  /** 前に得る点を言っている。後ろの文も同じ牌の話で受ける */
  hasGain: boolean;
};
type Safety = Extract<Point, { code: "SAFETY" }>;
export type GuideBook = {
  loss: (point: Point, context: PointContext) => Inline[];
  gain: (point: Point, context: PointContext) => Told;
  verdict: (subject: Subject, grade: Exclude<Grade, "best">) => Inline[];
  /** ほぼ同じと言った後に、残る差を添える */
  but: (reason: Inline[]) => Inline[];
  /** 安全のほうが効いて、ほかに言うことがない比べ方。二つの牌の名前を入れて一文で言い切る */
  risk: (point: Safety, context: PointContext) => Inline[];
  /** 誰のせいで推奨が変わったかから話す。「CPU 1がリーチしましたが、3萬は…」 */
  threat: (point: Safety & { safer: TileFace }, context: PointContext, isDealer: boolean) => Inline[];
  /** 手だけを見た考えを認めてから、なぜそうしないかを言う */
  handFirst: (tile: TileFace, point: Safety, context: PointContext) => Inline[];
  /** 同じことを一枚の評価として、二文に分けて言う */
  handFirstNote: (tile: TileFace, point: Safety, context: PointContext) => [Inline[], Inline[]];
  action: (candidate: Candidate, plan: "fold" | "foldTwice" | "push" | "dama" | "skipWin" | null) => Inline[];
  /** 「5索を切ると」 */
  when: (subject: Subject) => Inline[];
  /** 押すときに比べる、より安全な牌 */
  whenSafer: (subject: Subject) => Inline[];
  /** 速さと打点の両方で劣る */
  both: (speed: Point, context: PointContext) => Inline[];
  notCloser: (shanten: number, reason: Inline[]) => Inline[];
  /** 片方だけが通っている */
  foldReason: (point: Safety & { safer: TileFace }, context: PointContext) => Inline[];
  slight: (subject: Subject, reason: Inline[]) => Inline[];
  equalHand: (subject: Subject, reason: Inline[]) => Inline[];
  /** 危ない牌を切る理由。shantenは今の手の近さ */
  push: (why: PushReason, shanten: number, nameOf: PointContext["nameOf"]) => Inline[];
  next: (next: NextStep, yakuOf: PointContext["yakuOf"]) => Inline[];
  splitHead: (axis: "place" | "risk" | "value") => Inline[];
  trait: Record<Trait, string>;
  instead: (cost: Inline[]) => Inline[];
  same: (subjects: Subject[], isExact: boolean) => Inline[];
  /** 「ポンします。」鳴くことは決まっていて、切る牌だけが同じとき、先に言う */
  callFirst: (candidate: Candidate) => Inline[];
  sameAfterCall: (subjects: Subject[], isExact: boolean) => Inline[];
  /** 打点が大きく下がるのに評価が近い理由。chanceは、どちらもアガれるのはこれ以下という確率 */
  longShot: (points: number, chance: number) => Inline[];
  common: (trait: SameTrait, count: number, nameOf: PointContext["nameOf"]) => Inline[];
};

const BOOKS: Record<Lang, GuideBook> = { ja: GUIDE_JA, ko: GUIDE_KO };

/** evidenceは、文の根拠になった牌。画面が強調する */
export type GuideLine = { inlines: Inline[]; evidence: TileRef[] };
/** labelは選択肢の性格: 싸도 빨리 */
export type GuideOption = { candidateId: string; trait: Trait; label: string; gain: GuideLine; cost: GuideLine };
export type MoveNote = {
  candidateId: string;
  grade: Grade;
  /** 意見が分かれる局面の選択肢なら、その性格。それ以外はnull */
  label: string | null;
  /** 推奨なら本文と同じ、それ以外は二文以内 */
  lines: GuideLine[];
};
export type GuideText = {
  lang: Lang;
  /** clear = 推奨は一つ, split = 好みで分かれる, same = どれでも同じ */
  kind: Advice["guide"]["kind"];
  /** 三文以内。splitなら見出しだけ */
  lines: GuideLine[];
  /** splitのときだけ。それ以外は空 */
  options: GuideOption[];
  /** 候補id → この手をどう見るか。評価した候補がすべて入る */
  notes: Record<Candidate["id"], MoveNote>;
  /** 手牌の1枚 → それを切る候補のうち最善のもの */
  byTile: Partial<Record<TileFace, Candidate["id"]>>;
  /** ボタン → その行動の最善の候補。キーは riichi, dama, pass, ron, tsumo, pon:5p5p, chi:2p3p */
  byAction: Partial<Record<string, Candidate["id"]>>;
};

/** 数を言う点。二つ続くときは、片方を数なしで言う */
const COUNTED: readonly Point["code"][] = ["WIDTH", "WAITS", "POINTS", "DORA", "YAKU", "WIN", "STICK_PLACE", "ENDS_GAME", "MISS_WIN"];
const SPEED: readonly Point["code"][] = ["WIDTH", "WAITS", "LATER_WAITS", "WIN"];
const VALUE: readonly Point["code"][] = ["POINTS", "DORA"];

/** 選び直すほどではない小さな得は、慰めにしか聞こえないので言わない */
function isWorthTelling(gain: Point, loss: Point, grade: Grade, isMain: boolean): boolean {
  if (gain.code === "SAFETY") return !gain.isSmall;
  if (gain.code === "KEEP" || gain.code === "OVERALL") return false;
  // アガれるのに見送る理由にはならない。
  if (loss.code === "MISS_WIN") return false;
  if (gain.code === "LOCKED") return grade !== "bad" && !isMain;
  // 遠回りした手の平均打点は、うまく進んだときだけの値なので高く見える。
  return loss.code !== "SHANTEN" || (gain.code !== "POINTS" && gain.code !== "LATER_WAITS");
}

const discardOf = ({ steps }: Candidate) => {
  const last = steps.at(-1);
  return last?.type === "discard" ? last : null;
};
const callKey = ({ steps: [first] }: Candidate) => (first.type === "pon" || first.type === "chi" ? `${first.type}:${first.use.join("")}` : first.type);

const axisOf = (options: { trait: Trait }[]) => {
  const has = (trait: Trait) => options.some((option) => option.trait === trait);
  return has("first") ? "place" : has("push") ? "risk" : "value";
};

export function explainGuide(advice: Advice, lang: Lang = DEFAULT_LANG): GuideText {
  const book = BOOKS[lang];
  const { guide, opinions, me, dealer, roundWind, ranking } = advice;
  const candidateOf = new Map(advice.candidates.map((candidate) => [candidate.id, candidate]));
  const hasManyChis = new Set(advice.candidates.map(callKey).filter((key) => key.startsWith("chi"))).size > 1;
  const nameOf = (player: PlayerIndex): Inline[] => [{ t: "text", s: `CPU ${(player - me + 4) % 4}` }];
  const yakuOf = (id: YakuId) => yakuName(id, (me - dealer + 4) % 4, roundWind, lang);
  const concat = (...parts: Inline[][]): Inline[] => join(parts, "");
  const say = (inlines: Inline[], evidence: TileRef[] = []): GuideLine => ({ inlines, evidence });
  const contextOf = (subject: Subject, isNamed: boolean): PointContext => ({ nameOf, yakuOf, subject, isNamed, isPlain: false, isShort: false, isSlight: false, isMain: false, hasGain: false, points: null });

  function subjectOf(candidate: Candidate, against: Candidate | null): Subject {
    const [first] = candidate.steps;
    const isSameCall = against !== null && callKey(candidate) === callKey(against);
    if (first.type === "pon" && !isSameCall) return { type: "pon" };
    if (first.type === "chi" && !isSameCall) return { type: "chi", use: first.use, isOnly: !hasManyChis };
    if (first.type === "pass" || first.type === "ron" || first.type === "tsumo") return { type: first.type };
    const own = discardOf(candidate)!;
    const other = against && discardOf(against);
    if (other && own.tile === other.tile && own.riichi !== other.riichi) return { type: own.riichi ? "riichi" : "dama" };
    return { type: "discard", tile: own.tile };
  }

  /** 得る点も添える */
  function reasonOf({ losses, gains, grade }: Pick<Opinion, "losses" | "gains" | "grade">, context: PointContext): Inline[] | null {
    const [loss] = losses;
    if (!loss) return null;
    const stays = losses.find((point) => point.code === "NOT_CLOSER");
    if (stays && stays !== loss) return book.notCloser(stays.shanten, book.loss(loss, context));
    const gain = gains.find((point) => isWorthTelling(point, loss, grade, context.isNamed));
    if (!gain && SPEED.includes(loss.code) && losses.some(({ code }) => VALUE.includes(code))) return book.both(loss, context);
    if (!gain && VALUE.includes(loss.code)) {
      const speed = losses.find(({ code }) => SPEED.includes(code));
      if (speed) return book.both(speed, context);
    }
    const end = book.loss(loss, { ...context, hasGain: gain !== undefined, isNamed: context.isNamed || (gain !== undefined && context.subject.type === "pass") });
    return gain ? concat(book.gain(gain, { ...context, isPlain: !context.isMain && COUNTED.includes(loss.code) }).link, end) : end;
  }

  /** 打点の差が効かないほどアガれない手どうしは、差よりもその理由を言う */
  function longShotOf({ losses: [loss], longShot }: Pick<Opinion, "losses" | "longShot">): Inline[] | null {
    return longShot !== null && loss && "points" in loss ? book.longShot(loss.points, longShot) : null;
  }

  /** 手だけなら一番の牌を、守りのために切らないとき、その危険 */
  function threatOf({ isHandFirst, losses }: Opinion) {
    const point = losses.find((loss) => loss.code === "SAFETY");
    return isHandFirst && point && !point.isSmall && point.safer && (point.isRiichi || point.melds > 0) ? { ...point, safer: point.safer } : null;
  }

  function threatLines(threat: NonNullable<ReturnType<typeof threatOf>>, rival: Extract<Subject, { type: "discard" }>, evidence: TileRef[]): GuideLine[] {
    const context = contextOf(rival, true);
    return [say(book.threat(threat, context, threat.player === dealer), evidence), say(book.handFirst(rival.tile, threat, context))];
  }

  function noteOf(opinion: Opinion, main: GuideLine[]): MoveNote {
    const { candidateId, againstId, grade } = opinion;
    const base = { candidateId, grade, label: null };
    if (grade === "best" || againstId === null) return { ...base, lines: main };
    const subject = subjectOf(candidateOf.get(candidateId)!, candidateOf.get(againstId)!);
    const context = { ...contextOf(subject, false), isSlight: grade === "near" };
    const reason = reasonOf(opinion, context);
    const threat = threatOf(opinion);
    if (threat && subject.type === "discard") {
      const [agreed, but] = book.handFirstNote(subject.tile, threat, context);
      return { ...base, lines: [say(agreed), say(but, opinion.evidence)] };
    }
    // 「まったく同じ」と言った後に違いを挙げると食い違う。
    const verdict = say(book.verdict(subject, grade === "same" && reason ? "near" : grade));
    if (!reason) return { ...base, lines: [verdict] };
    const longShot = grade === "near" ? longShotOf(opinion) : null;
    if (longShot) return { ...base, lines: [verdict, say(longShot)] };
    const isClose = grade === "near" || grade === "same";
    const hasGain = opinion.gains.some((gain) => isWorthTelling(gain, opinion.losses[0]!, grade, false));
    return { ...base, lines: [verdict, say(isClose && !hasGain ? book.but(reason) : reason, opinion.evidence)] };
  }

  function splitText(options: Extract<Advice["guide"], { kind: "split" }>["options"]): GuideOption[] {
    const [first, second] = options.map(({ candidateId }) => candidateOf.get(candidateId)!);
    return options.map(({ candidateId, trait, gain, cost, points, evidence }) => {
      const candidate = candidateOf.get(candidateId)!;
      const context = { ...contextOf(subjectOf(candidate, candidate === first ? second! : first!), true), isShort: true, points };
      return {
        candidateId, trait, label: book.trait[trait],
        gain: say(book.gain(gain, context).end, evidence), cost: say(book.instead(book.loss(cost, context))),
      };
    });
  }

  function sameLines(same: Extract<Advice["guide"], { kind: "same" }>): GuideLine[] {
    const [first, second] = same.candidateIds.map((id) => candidateOf.get(id)!);
    const other = same.candidateIds.map((id) => candidateOf.get(id)!).find((each) => callKey(each) !== callKey(first!));
    const subject = subjectOf(other ?? second!, first!);
    // 鳴くかどうかも同じ評価なら、切る牌ではなく行動の名前で並べる。
    const named = same.candidateIds.map((id) => subjectOf(candidateOf.get(id)!, other ? null : id === first!.id ? second! : first!));
    // 同じ牌を鳴いて切る牌だけが違う候補は、ここでは一つに見える。
    const subjects = [...new Map(named.map((each) => [JSON.stringify(each), each])).values()];
    const [loss] = same.losses;
    const threat = same.against && threatOf(same.against);
    const rival = same.against && subjectOf(candidateOf.get(same.against.candidateId)!, first!);
    if (threat && rival?.type === "discard") return [say(book.same(subjects, false)), ...threatLines(threat, rival, same.against!.evidence)];
    const reason = longShotOf(same) ?? reasonOf({ ...same, grade: "same" }, contextOf(subject, true));
    const isCall = !other && advice.kind === "call";
    return [
      ...(isCall ? [say(book.callFirst(first!)), say(book.sameAfterCall(subjects, !reason))] : [say(book.same(subjects, !reason))]),
      ...(!reason && !same.common ? [] : [say(!reason ? book.common(same.common!, subjects.length, nameOf)
        : same.longShot !== null ? reason
        : loss!.code !== "SAFETY" || same.gains.some((gain) => isWorthTelling(gain, loss!, "same", true)) ? concat(book.when(subject), reason)
          : loss!.isSmall || subject.type !== "discard" ? reason : book.risk(loss!, contextOf(subject, true)))]),
    ];
  }

  function clearLines({ candidateId, against, push, next, evidence }: Extract<Advice["guide"], { kind: "clear" }>): GuideLine[] {
    const top = candidateOf.get(candidateId)!;
    const own = discardOf(top);
    const canRiichi = advice.candidates.some((each) => { const other = discardOf(each); return other?.riichi && other.tile === own?.tile; });
    const isDama = own !== null && !own.riichi && canRiichi;
    const head = say(book.action(top, top.steps[0].type === "pass" && advice.candidates.some(({ plan }) => plan === "win") ? "skipWin" : top.plan === "fold" ? "fold" : isDama ? "dama" : push ? "push" : null));
    const last = next ? [say(book.next(next, yakuOf))] : [];
    if (!against) return [head, ...last];
    const rival = candidateOf.get(against.candidateId)!;
    const subject = subjectOf(rival, top);
    const context = { ...contextOf(subject, true), isSlight: against.grade === "near", isMain: true };
    const reason = reasonOf(push ? { ...against, gains: against.gains.filter(({ code }) => code !== "SAFETY") } : against, context);
    const isTwice = next?.code === "SAFE_NEXT" && next.isSame;
    const [loss] = against.losses;
    if (push) {
      const isSafer = rival.forecast.dealInNow < top.forecast.dealInNow && subject.type === "discard";
      return [head, ...(push.why ? [say(book.push(push.why, top.shanten, nameOf), evidence)] : []), ...(reason ? [say(concat(isSafer ? book.whenSafer(subject) : book.when(subject), reason))] : last)];
    }
    const threat = threatOf(against);
    if (threat && subject.type === "discard") {
      // 三文を使い切るので、次の番も安全なことは最初の文に入れる。
      const start = isTwice && top.plan === "fold" ? say(book.action(top, "foldTwice")) : head;
      return [start, ...threatLines(threat, subject, against.evidence)];
    }
    if (!loss || !reason) return [head, ...last];
    const hasGain = against.gains.some((gain) => isWorthTelling(gain, loss, against.grade, true));
    const longShot = against.grade === "near" ? longShotOf(against) : null;
    if (longShot) return [head, say(book.verdict(subject, "near"), evidence), say(longShot)];
    // 「ほぼ同じだが、進まず、しかも…」と一文に詰めると読みにくい。
    if (against.grade === "near" && !hasGain && loss.code !== "NOT_CLOSER" && against.losses.some(({ code }) => code === "NOT_CLOSER")) {
      return [head, say(book.verdict(subject, "near"), evidence), say(book.but(reason))];
    }
    if (loss.code === "SAFETY" && loss.isSmall && loss.safer && against.losses.length === 1 && against.gains.every((gain) => gain.code === "SAFETY")) {
      return [head, say(book.equalHand(subject, book.loss(loss, context)), evidence), ...last];
    }
    if (loss.code === "SAFETY" && loss.safer && subject.type === "discard" && loss.isRiichi && (loss.basis === "river" || loss.basis === "passed") && !hasGain) {
      return [head, say(book.foldReason({ ...loss, safer: loss.safer }, context), evidence), ...last];
    }
    if (loss.code === "SAFETY" && subject.type === "discard" && !loss.isSmall && !hasGain) return [head, say(book.risk(loss, context), evidence), ...last];
    if (against.grade === "near" && !hasGain) return [head, say(book.slight(subject, reason), evidence), ...last];
    return [head, say(concat(book.when(subject), reason), evidence), ...last];
  }

  const options = guide.kind === "split" ? splitText(guide.options) : [];
  const lines = guide.kind === "split" ? [say(book.splitHead(axisOf(guide.options)))]
    : guide.kind === "same" ? sameLines(guide) : clearLines(guide);
  const notes = Object.fromEntries(Object.values(opinions).map((opinion): [string, MoveNote] => {
    const option = options.find(({ candidateId }) => candidateId === opinion.candidateId);
    return [opinion.candidateId, option
      ? { candidateId: option.candidateId, grade: "best", label: option.label, lines: [option.gain, option.cost] }
      : noteOf(opinion, lines)];
  }));
  const byTile: GuideText["byTile"] = {};
  const byAction: GuideText["byAction"] = {};
  for (const { candidateId } of ranking) {
    const candidate = candidateOf.get(candidateId)!;
    const [first] = candidate.steps;
    if (first.type !== "discard") byAction[callKey(candidate)] ??= candidateId;
    else {
      byTile[first.tile] ??= candidateId;
      if (candidate.shanten === 0) byAction[first.riichi ? "riichi" : "dama"] ??= candidateId;
    }
  }
  return { lang, kind: guide.kind, lines, options, notes, byTile, byAction };
}

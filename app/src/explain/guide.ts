import type { Action, PlayerIndex, TileFace, YakuId } from "@contract";
import type { Advice, Candidate, Cause, Chance, Chase, FastReason, HighReason, Danger, Effect, Kan, LoneHonor, Merit, Metric, PickLabel, TileRef, Why } from "../advisor/types";
import { shownPoints, shownWin } from "../advisor/metrics";
import { DEFAULT_LANG, type Lang } from "../i18n/lang";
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

export type Names = {
  playerOf: (player: PlayerIndex) => Inline[];
  yakuOf: (id: YakuId) => Inline[];
  /** 東から数えた、自分の風と場の風 */
  winds: { seat: number; round: number };
};
/** 一つの節の言い方。andは「〜して、」、butは「〜するが、」と次につなぎ、endは言い切る */
export type Clause = { and: Inline[]; but: Inline[]; end: Inline[] };
/** 何を望むなら勧める道か */
export type Road = "fast" | "high" | "even";
/** 分かれ道の一方の良さ。percentとpointsはその道の値で、fromは比べる道の値。isRiskierは、こちらのほうが放銃しやすいこと */
export type Path = { percent: number; points: number; from: { percent: number; points: number }; isRiskier: boolean } & ({ road: "fast"; reason: FastReason | null } | { road: "high"; reason: HighReason | null });
type Risk = NonNullable<Effect["risk"]>;

export type GuideBook = {
  /** 親なら、そのことも名前に付ける */
  player: (name: string, isDealer: boolean) => Inline[];
  /** 解説は提案なので、切ることもオリることも、命じずに勧める。isCallChoiceは、見送るのが鳴きのとき */
  recommend: (subject: Subject, choice: { isFold: boolean; isCallChoice: boolean }) => Inline[];
  /** 「〜を切ると」 */
  when: (subject: Subject, withDiscard: boolean) => Inline[];
  loneHonor: (honor: LoneHonor, winds: Names["winds"]) => Inline[];
  /** 比べる候補のいらない理由。比べる理由はrivalが言う */
  why: (why: Exclude<Why, { code: "HONOR" | "RIVAL" | "ALIKE" | "BALANCE" | "FORK" | "PLACE" }>, names: Names) => Inline[];
  /** 比べる候補なら何を失うか。原因がなければ、開いた数の向きを言う */
  rival: (other: Subject, wider: "tiles" | "waits" | "nearer" | "tenpai" | null, cause: Exclude<Cause, { code: "THREAT" }> | Inline[] | null, metric: Metric | null, names: Names) => Inline[];
  alike: (other: Subject) => Inline[];
  balance: (other: Subject, isClose: boolean) => Inline[];
  /** 「早くアガりたいなら、〜です」。良さを続けて言わないときだけ、isRiskierで危険を添える */
  road: (road: Road, subject: Subject, isRiskier: boolean) => Inline[];
  /** roadに続けて言う、その道の良さ */
  gain: (path: Path, names: Names) => Inline[];
  /** 推奨より損の大きい道を、上がるものと下がるもので言う */
  costlyRoad: (path: Path, subject: Subject) => Inline[];
  /** 着順の見込みで選んだ理由 */
  place: (why: Extract<Why, { code: "PLACE" }>, other: Subject, names: Names) => Inline[];
  /** 上の着順で終えるのに要る点数と、この手で届くか */
  chase: (chase: Chase, isDealer: boolean) => Inline[];
  merit: (merit: Merit, names: Names) => Clause;
  cause: (cause: Exclude<Cause, { code: "THREAT" }>, names: Names) => Clause;
  /** bestは、推奨よりはっきり危ないときだけ */
  risk: (risk: Risk, best: Subject | null, names: Names) => Inline[];
  /** 比べる牌の危険を、形だけで短く */
  exposed: (danger: Danger, names: Names) => Inline[];
  /** 当たる待ちを、その牌の文が詳しく言うとき */
  risky: Inline[];
  /** オリる手での見送り */
  noDiscard: Inline[];
  safeLeft: (count: number) => Inline[];
  hopes: (hopes: { name: Inline[]; blockers: TileFace[]; isSure: boolean }[], discard: TileFace | null) => Clause;
  /** percentは文に出す%で、1%に届かなければ0。isMovedは、その数が推奨より上か下にはっきり動いたとき */
  chance: (chance: Chance, percent: number, best: Subject, isMoved: boolean, names: Names) => Inline[];
  label: Record<PickLabel, Inline>;
  kan: (kan: Kan) => Inline[][];
};

/** だれが座っているか分からない局面での呼び方 */
export const UNNAMED = ["CPU 1", "CPU 2", "CPU 3"];

/** 一つの段落の中で、文と文の間に入れるもの */
const BETWEEN: Record<Lang, string> = { ja: "", ko: " " };
const BOOKS: Record<Lang, GuideBook> = { ja: GUIDE_JA, ko: GUIDE_KO };
/** 遠い手は完成形まで数えていない推定なので、文では5%刻みにする。それより細かい値を言うと、確かな数に見える */
const ROUGH_STEP = 5;
export function percentOf({ shanten, forecast: { win, spread } }: Candidate): number {
  const shown = shownWin(win);
  return shanten > 1 && (spread?.isRough ?? true) && shown >= ROUGH_STEP * 2 ? Math.round(shown / ROUGH_STEP) * ROUGH_STEP : shown;
}

/** evidenceは、文の根拠になった牌。画面が強調する */
export type GuideLine = { inlines: Inline[]; evidence: TileRef[] };
export type GuideText = {
  lang: Lang;
  /** 結論と、いちばん大きな理由の一文。どの牌を指しても変わらない */
  lines: [head: GuideLine, reason: GuideLine];
  /** 性格の違う候補が二つ以上あるときだけ */
  options: { candidateId: Candidate["id"]; label: Inline[] }[];
  /** 候補id → それを選ぶとどうなるか。推奨の分もある */
  notes: Record<Candidate["id"], { title: Inline[]; lines: GuideLine[] }>;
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

/** opponentsは、下家、対面、上家の順の名前。推奨には使わず、文で呼ぶだけ */
export function explainGuide(advice: Advice, lang: Lang = DEFAULT_LANG, opponents: string[] = UNNAMED): GuideText {
  const book = BOOKS[lang];
  const { brief, me, dealer, roundWind, ranking } = advice;
  const candidateOf = new Map(advice.candidates.map((candidate) => [candidate.id, candidate]));
  const best = candidateOf.get(brief.candidateId)!;
  const winds = { seat: (me - dealer + 4) % 4, round: roundWind };
  const names: Names = {
    winds, playerOf: (player) => book.player(opponents[(player - me + 4) % 4 - 1]!, player === dealer),
    yakuOf: (id) => yakuName(id, winds.seat, winds.round, lang),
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

  /** 推奨を、何を望むなら勧める道として言うか。並べて言わなければnull */
  function roadOfBest(): Road | null {
    const { why } = brief;
    return why.code !== "FORK" || why.isCostly ? null : why.fast.candidateId === best.id ? "fast" : why.high.candidateId === best.id ? "high" : "even";
  }

  /** 四文までに収める。ほかに言うことが多ければ、二つの道の良さは下の文に任せる */
  function forkLines(fork: Extract<Why, { code: "FORK" }>): Inline[][] {
    const figuresOf = (id: Candidate["id"]) => ({ percent: percentOf(candidateOf.get(id)!), points: shownPoints(candidateOf.get(id)!.forecast.points!) });
    const pathOf = (road: "fast" | "high"): Path => {
      const figures = { ...figuresOf(fork[road].candidateId), from: figuresOf(fork[road === "fast" ? "high" : "fast"].candidateId), isRiskier: fork.riskier === road };
      return road === "fast" ? { road, reason: fork.fast.reason, ...figures } : { road, reason: fork.high.reason, ...figures };
    };
    const subjectIn = (road: "fast" | "high") => subjectOf(candidateOf.get(fork[road].candidateId)!, best);
    const [other, another] = (["fast", "high"] as const).filter((road) => fork[road].candidateId !== best.id);
    if (fork.isCostly) return [book.costlyRoad(pathOf(other!), subjectIn(other!))];
    if (another || brief.chase) return [other!, ...(another && !brief.chase ? [another] : [])].map((road) => book.road(road, subjectIn(road), fork.riskier === road));
    return [book.gain(pathOf(other === "fast" ? "high" : "fast"), names), book.road(other!, subjectIn(other!), false), book.gain(pathOf(other!), names)];
  }

  /** 結論のすぐ後に続く文。最後の局では、必要な点数を先に言う */
  function reasonLine(): GuideLine {
    const { inlines, evidence } = whyLine();
    return say(brief.chase ? join([book.chase(brief.chase, me === dealer), inlines], BETWEEN[lang]) : inlines, evidence);
  }

  function whyLine(): GuideLine {
    const { why } = brief;
    if (why.code === "FORK") return say(join(forkLines(why), BETWEEN[lang]));
    if (why.code === "PLACE") return say(book.place(why, subjectOf(candidateOf.get(why.otherId)!, best), names));
    if (why.code === "HONOR") return say(book.loneHonor(why.honor, winds), why.honor.evidence);
    if (why.code === "ALIKE") return say(book.alike(subjectOf(candidateOf.get(why.otherId)!, best)));
    if (why.code === "BALANCE") return say(book.balance(subjectOf(candidateOf.get(why.otherId)!, best), why.isClose));
    if (why.code !== "RIVAL") return say(book.why(why, names));
    const { rival: { candidateId, cause, gap, evidence }, wider } = why;
    const other = candidateOf.get(candidateId)!;
    const isTenpai = other.shanten === 0;
    const lead = wider && { tiles: isTenpai ? "waits" as const : "tiles" as const, tenpai: isTenpai ? "tenpai" as const : "nearer" as const }[wider];
    const risk = brief.effects[candidateId]?.risk;
    const isToldBelow = cause?.code === "THREAT" && risk?.code === "THREAT" && risk.crowd !== null && risk.tile === cause.tile;
    const told = cause?.code !== "THREAT" ? cause : isToldBelow ? book.risky : book.exposed(cause, names);
    return say(book.rival(subjectOf(other, best), lead, told, gap?.metric ?? null, names), evidence);
  }

  function effectLines({ candidateId, risk, safeLeft, merit, causes: [first, second], hopes, chance, evidence }: Effect): GuideLine[] {
    const own = candidateOf.get(candidateId)!;
    const against = subjectOf(best, own);
    const [gain, loss, more] = [merit && book.merit(merit, names), tellable(first), tellable(second)];
    const middle = gain && loss ? [...gain.but, ...loss.end] : gain?.end ?? (loss && more ? [...loss.and, ...more.end] : loss?.end);
    const hope = hopes.length > 0 ? book.hopes(hopes.map(({ id, ...hope }) => ({ name: names.yakuOf(id), ...hope })), discardOf(own)?.tile ?? null) : null;
    const [percent, from] = [percentOf(own), percentOf(best)];
    const isMoved = chance?.than === "more" ? percent > from : percent < from;
    // 当たる理由を二文で言う牌では、手の変わり方までで止めて、文の数を増やさない
    const isFull = risk?.code === "THREAT" && risk.crowd !== null && middle !== undefined && middle !== null;
    const outlook = chance && !isFull && book.chance(chance, percent, against, isMoved, names);
    return [
      ...(risk ? [book.risk(risk, risk.code === "THREAT" && risk.isWorse ? against : null, names)] : []),
      ...(brief.isFold && own.plan === "fold" && !discardOf(own) ? [book.noDiscard] : []),
      ...(safeLeft > 0 ? [book.safeLeft(safeLeft)] : []),
      ...(middle ? [middle] : []),
      // 理由まで付くとつなぎが重なって読みにくいので、文の数が許せば分ける
      ...(hope && outlook && chance.reason && !middle ? [hope.end, outlook] : hope && outlook ? [[...hope.and, ...outlook]] : hope ? [hope.end] : outlook ? [outlook] : []),
    ].map((inlines, index) => say(join([inlines], ""), index === 0 ? evidence : []));
  }

  function tellable(cause: Cause | undefined): Clause | null {
    return cause && cause.code !== "THREAT" ? book.cause(cause, names) : null;
  }

  const byTile: GuideText["byTile"] = {};
  for (const { candidateId } of ranking) {
    const [first] = candidateOf.get(candidateId)!.steps;
    if (first.type === "discard") byTile[first.tile] ??= candidateId;
  }
  const damaRival = brief.rival?.by === "riichi" ? candidateOf.get(brief.rival.candidateId) : undefined;
  const road = roadOfBest();
  const head = say(road ? book.road(road, subjectOf(best, damaRival), false) : book.recommend(subjectOf(best, damaRival), { isFold: brief.isFold, isCallChoice: advice.candidates.some(({ steps: [first] }) => first.type === "pon" || first.type === "chi") }));
  // 同じ鳴きのあとに切る牌だけが違う候補は、切る牌まで呼ばないと見分けられない
  const titleOf = (candidate: Candidate) => book.when(subjectOf(candidate), advice.candidates.some((each) => each !== candidate && callKey(each) === callKey(candidate)));
  return {
    lang, byTile, lines: [head, reasonLine()],
    options: brief.picks.length > 1
      ? brief.picks.map(({ candidateId, labels }) => ({ candidateId, label: join(labels.map((label) => [book.label[label]]), { ja: "・", ko: "·" }[lang]) })) : [],
    notes: Object.fromEntries(Object.values(brief.effects).map((effect) =>
      [effect.candidateId, { title: titleOf(candidateOf.get(effect.candidateId)!), lines: effectLines(effect) }])),
    kans: advice.kans.map((kan) => book.kan(kan).map((inlines) => say(inlines))),
  };
}

export const isSameKan = (a: Action, b: Action): boolean => JSON.stringify(a) === JSON.stringify(b);

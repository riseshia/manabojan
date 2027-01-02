import type { PlayerView } from "@contract";
import type { Draft } from "./candidates";
import { BAD_GAP, BASE_WOBBLE, CLOSE_GAP, DANGER_GAP, NOTABLE_WIN, PICK, POINTS_PER_UNIT, SPEED_GAP } from "./constants";
import { type Evaluation, type Evaluator, HANEMAN_POINTS, MANGAN_POINTS } from "./evaluate";
import { createPlaces, worthOf } from "./places";
import { type Judgement, judgeAs } from "./ranking";
import { type Outcome, type Reading, isRiichiBest, readOptions, readOtherwise } from "./reading/index";
import { isFinalRound } from "./scoring";
import type { Sight } from "./sight";
import { spreadAt } from "./spread";
import { faceOf, isRed, kindOf } from "./tiles";
import { type Candidate, type Forecast, NORMAL_STYLE, type Plan, type Spread } from "./types";

/** どれを切ってもこれ以上遠い手の順位は、先まで読んでも差が揺れに埋もれるので、evaluateで付ける */
const FAR_SHANTEN = 3;
/** 途中でオリることのほうが多ければ、オリるための打牌と見る */
const FOLD_SHARE = 0.5;
/** 読んだ点数が元の予測よりこれだけ高ければ、役の付く別の手でアガっているので、「リーチのみ」とは言わない */
const OTHER_HAND = 2;

type Input = { sight: Sight; /** 一局だけで終わり、着順を付けない */ isSingle: boolean; drafts: Draft[]; evaluator: Evaluator; /** evaluateで付けた順位 */ judged: () => Judgement };
/** 一つの候補の読み。valueは、候補どうしを比べるための収支 */
type Read = Outcome & { draft: Draft; reading: Reading; value: number };

/** アガれる番とリーチしたあとは選ぶものが決まっているので、先を読まない */
export function canRead(view: PlayerView, drafts: Draft[]): boolean {
  return drafts.length > 1 && drafts.every(({ candidate }) => candidate.plan !== "win") && view.players[view.me].riichi.status === "none";
}

const isThreatened = ({ players, me }: PlayerView) => players.some(({ riichi }, player) => player !== me && riichi.status !== "none");

function isFarTurn(view: PlayerView, drafts: Draft[]): boolean {
  return !view.respondingTo && !isThreatened(view) && drafts.every(({ candidate }) => candidate.shanten >= FAR_SHANTEN);
}

/** 先を読む側の候補の名前。赤とツモ切りとリーチは区別しない */
const keyOf = ({ steps }: Candidate) => steps.map((action) => {
  if (action.type === "discard") return `discard:${faceOf(kindOf(action.tile))}`;
  if (action.type !== "pon" && action.type !== "chi") return action.type;
  return `${action.type}:${action.use.map(kindOf).sort((a, b) => a - b).map(faceOf).join("")}`;
}).join(">");

/** 山を引いて読んだ数で予測を出し、遠い手のほかは順位も付ける */
export function judgeByReading({ sight, drafts, evaluator, judged, isSingle }: Input): Judgement {
  const { view } = sight;
  const isFinal = !isSingle && isFinalRound(view);
  const scenario = { style: NORMAL_STYLE, standing: view, wobble: BASE_WOBBLE, extraWaits: 0 };
  const evaluated = new Map(drafts.map(({ input }) => [input.id, evaluator.evaluate(input, scenario, true)]));
  // 遠い手の着順の差は、読んでも揺れに埋もれる。judgedも最後の局では同じ着順の価値で比べるので、そちらに任せる
  const far = isFarTurn(view, drafts) ? judged() : null;
  const reads = readOptions(view, isFinal && !far).flatMap((reading) => readAll(reading, drafts.filter(({ candidate }) => keyOf(candidate) === reading.option.id)));
  // 値が同じなら読んだ順のまま、赤を残すほうを前に置く
  const byRound = far ? far.evaluations.map(({ id }) => reads.find(({ draft }) => draft.input.id === id)!) : passFirst([...reads].sort((a, b) => b.value - a.value));
  const sorted = isSingle && !far ? fastFirst(byRound) : byRound;
  // 勧める手の点が当てにならなければ、ほかの候補とも元の予測の点どうしで比べる
  const isPointless = !sorted[0]!.hasPoints;
  const forecasts = new Map(sorted.map((read) => {
    const known = evaluated.get(read.draft.input.id)!.forecast!;
    return [read.draft.input.id, isPointless || !read.hasPoints ? withKnownPoints(read, known, view) : forecastOf(read, known, view)];
  }));
  if (far) return { ...far, forecasts };
  const placesById = new Map<string, number[]>();
  const placed = isFinal ? byPlace(sorted) : null;
  return {
    ...judgeAs((placed ?? sorted).map((read) => evaluationOf(read, evaluated.get(read.draft.input.id)!, view)), forecasts),
    basis: { kind: placed ? "place" : "round", roundTopId: byRound[0]!.draft.input.id, ...(placed && { places: placesById }) },
  };

  /** 着順の見込みで並べ直す。どれを選んでも着順がほとんど動かなければnull */
  function byPlace(rounds: Read[]): Read[] | null {
    const placesOf = createPlaces(sight);
    const worths = rounds.map((read) => {
      const { input, candidate } = read.draft;
      const forecast = forecasts.get(input.id)!;
      const places = placesOf({ ...forecast, tenpai: read.tenpai, isRiichi: input.isRiichi, isTsumoOnly: candidate.shanten === 0 && !input.isRiichi && candidate.value.noYaku === "all" });
      forecasts.set(input.id, { ...forecast, top: places[0]! });
      placesById.set(input.id, places);
      return { ...read, value: worthOf(places) * POINTS_PER_UNIT };
    });
    const sorted = [...worths].sort((a, b) => b.value - a.value);
    const isNear = (a: Read, b: Read) => (a.value - b.value) / POINTS_PER_UNIT < CLOSE_GAP;
    if (isNear(sorted[0]!, sorted.at(-1)!)) return null;
    // 着順の差が見積もりの揺れに埋もれるなら、この局の収支で選んだほうを残す。点数の分布は和了率より粗いので、アガリやすさを手放して点数を追うには、もっと大きな差を求める
    const usual = worths[0]!;
    const first = sorted.find((each) => (each.value - usual.value) / POINTS_PER_UNIT >= (usual.win - each.win >= NOTABLE_WIN ? BAD_GAP : CLOSE_GAP)) ?? usual;
    return [first, ...sorted.filter((each) => each !== first)];
  }

  /** 読みが区別しない候補を、リーチするかどうかと赤で分ける */
  function readAll(reading: Reading, same: Draft[]): Read[] {
    const isRiichi = isRiichiBest(reading);
    const isChosen = ({ input }: Draft) => input.isRiichi === isRiichi || !same.some((each) => each.input.isRiichi === isRiichi);
    const otherwise = same.every(isChosen) ? null : readOtherwise(reading);
    const redsCut = ({ candidate: { steps } }: Draft) => steps.filter((action) => action.type === "discard" && isRed(action.tile)).length;
    const redsCalled = ({ candidate: { steps: [first] } }: Draft) => (first.type === "pon" || first.type === "chi" ? first.use.filter(isRed).length : 0);
    const sorted = [...same].sort((a, b) => Number(isChosen(b)) - Number(isChosen(a)) || redsCut(a) - redsCut(b) || redsCalled(b) - redsCalled(a));
    return sorted.map((draft): Read => {
      const { gain, win, points, scores, dealIn, tenpai, fold, hasPoints } = isChosen(draft) ? reading : otherwise!;
      const plain = sorted.find((each) => each.input.isRiichi === draft.input.isRiichi)!;
      const lost = points * (1 - Math.min(1, ratioOf(draft, plain)));
      return { draft, reading, gain, win, points: points - lost, scores, dealIn, tenpai, fold, hasPoints, value: reading.value - Math.max(0, reading.gain - gain) - lost * win };
    });
  }

  /** 赤を切って安くなる分の比 */
  function ratioOf(own: Draft, plain: Draft): number {
    const [mine, other] = [own, plain].map(({ input: { id } }) => evaluated.get(id)!.forecast!.points);
    return own !== plain && mine && other ? mine / other : 1;
  }
}

/**
 * 鳴いてもまずアガれず、見送りとの差も「ほとんど同じ」と書く範囲なら、見送りを先に置く。
 * その差は先の見積もりの誤差より小さく、手を晒して切れる牌を減らすだけの鳴きになる
 */
function passFirst(sorted: Read[]): Read[] {
  const [top] = sorted;
  const pass = sorted.find(({ draft }) => draft.candidate.steps[0].type === "pass");
  const isIdle = pass && pass !== top && top!.win < PICK.listable && (top!.value - pass.value) / POINTS_PER_UNIT < CLOSE_GAP;
  return isIdle ? [pass, ...sorted.filter((each) => each !== pass)] : sorted;
}

/** 一局戦では、収支がほとんど変わらない候補の中から、いちばんアガりやすいものを先に置く。着順がないので、点を積むより先にアガることに値打ちがある */
function fastFirst(sorted: Read[]): Read[] {
  const top = sorted[0]!;
  const walls = Math.max(...sorted.map(({ reading }) => reading.walls));
  // 少ない山で読んだ候補の和了率は揺れるので、上回ったようには見ない
  const close = sorted.filter(({ value, win, dealIn, reading }) => (top.value - value) / POINTS_PER_UNIT < SPEED_GAP && reading.walls === walls
    && win - top.win >= NOTABLE_WIN && dealIn - top.dealIn < DANGER_GAP);
  const [fastest] = close.sort((a, b) => b.win - a.win);
  return fastest ? [fastest, ...sorted.filter((each) => each !== fastest)] : sorted;
}

function evaluationOf({ reading, value, fold, draft }: Read, evaluation: Evaluation, view: PlayerView): Evaluation {
  const { discard, group: { model } } = reading.option;
  const risk = discard === null ? 0 : -(model.riskNow.rate[discard]! * model.riskNow.loss[discard]!) / POINTS_PER_UNIT;
  const total = value / POINTS_PER_UNIT;
  return { ...evaluation, total, attack: total - risk, risk, keep: 0, policies: null, plan: planOf() };

  function planOf(): Plan {
    if (!isThreatened(view)) return "build";
    const { input, candidate } = draft;
    // 鳴いて手を進めるなら、安全な牌を切っていてもオリるとは呼ばない
    if (fold >= FOLD_SHARE && candidate.steps.length === 1) return "fold";
    return input.node.shanten > 0 && input.danger.every(({ label }) => label === "genbutsu") ? "detour" : "push";
  }
}

/** 点とその分布だけは、役を数えた元の予測のまま使う。元の予測でアガれない手なら、アガるとも言わない */
function withKnownPoints({ win, dealIn }: Read, known: Forecast, { me, dealer }: PlayerView): Forecast {
  if (win === 0 || known.points === null) return { ...known, win: 0, dealIn, points: null, spread: null, mangan: 0, haneman: 0 };
  return { ...known, win, dealIn, spread: known.spread && spreadAt(known.spread, [], known.points, me === dealer) };
}

/** 役の割合は読みが数えないので元の予測から取り、点数の分布と役ごとの点数は、読んだ平均に合わせる */
function forecastOf({ win, points, scores, dealIn }: Read, known: Forecast, { me, dealer }: PlayerView): Forecast {
  if (win === 0) return { ...known, win, dealIn, points: null, spread: null, mangan: 0, haneman: 0 };
  const spread = spreadAt(known.spread, scores, points, me === dealer);
  const reaches = ({ scores: shares }: Spread, least: number) => shares.reduce((sum, [each, share]) => sum + (each >= least * (me === dealer ? 1.5 : 1) ? share : 0), 0);
  const ratio = known.points ? points / known.points : null;
  const isOther = ratio === null || (ratio > OTHER_HAND && known.aims.every(({ id }) => id === "commonOnly"));
  return {
    ...known, win, dealIn, points, spread, ...(spread && { mangan: reaches(spread, MANGAN_POINTS), haneman: reaches(spread, HANEMAN_POINTS) }),
    aims: isOther ? [] : known.aims.map((aim) => ({ ...aim, points: aim.points * ratio })),
  };
}

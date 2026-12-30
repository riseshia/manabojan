import type { Level, TileFace, TileKind } from "@contract";
import type { CallComparison, Candidate, Confidence, DangerShape, Place, PlaceRoute, Reason, ReasonBody, SafetyLabel, Style, WaitShape } from "../advisor/types";
import type { Lang } from "../i18n/lang";
import { ja } from "./ja";
import { ko } from "./ko";
import type { ForecastLine, Inline } from "./types";

/** line은 라벨용 짧은 말, body는 본문용 문장 */
export type Phrase = { line: Inline[]; body: Inline[] };

/** 양면이 사라진 뒤 남는 대기. pairOnly = 샨퐁과 단기뿐 */
export type Rest = { level: "none" | "pairOnly" | "some"; shapes: DangerShape[]; combinations: number };

type Compared = { kindCount: number; count: number; diff: number; top: Inline[] };
type BrokenShape = Extract<ReasonBody, { code: "SHAPE_BROKEN" }>["shape"];
type Yaku = { yaku: Inline[][] };

/**
 * 이유마다 문장 틀이 받는 사실. 무엇을 말할지는 phrases.ts가 정하고, 언어별 파일은 말하는 법만 정한다.
 * null은 "말하지 않는다"는 뜻이다.
 */
export type ReasonFacts = {
  ukeire: { kinds: TileKind[] | null; kindCount: number; count: number };
  ukeireLess: Compared;
  ukeireMore: Compared;
  waitLost: { kinds: TileKind[] | null; kindCount: number };
  ukeireLost: { kinds: TileKind[] | null; kindCount: number; count: number };
  worthUnavoidable: { shanten: number };
  worthValue: { other: Inline[]; max: number; otherMax: number };
  worthGrowth: { other: Inline[]; count: number; otherCount: number };
  worthWidth: { other: Inline[]; count: number; otherCount: number; backTo: number | null };
  shantenKept: { shanten: number };
  /** 쯔모 화료를 넘기고 버린다 */
  winPassed: { to: number };
  tenpaiBroken: { to: number };
  shantenBack: { from: number; to: number };
  shantenAdvanced: { from: number; to: number };
  farFromWin: { shanten: number };
  wait: { shape: WaitShape | "multi"; kinds: TileKind[]; kindCount: number | null; count: number };
  waitLess: { kinds: TileKind[]; count: number; diff: number; top: Inline[] };
  waitValues: { isRiichi: boolean; values: { tile: TileFace; ron: number | null; detail: { fu: number; han: number } | null }[] };
  valueRange: { min: number; max: number; isRiichi: boolean };
  valueLess: { top: Inline[]; max: number; topMax: number };
  valueMore: { top: Inline[]; max: number; topMax: number };
  riichiGivesYaku: object;
  riichiRaisesValue: { from: number; to: number };
  damaRon: Yaku;
  damaNoYaku: object;
  damaNoYakuSome: { kinds: TileKind[] };
  damaCanFold: object;
  riichiLocks: object;
  furitenMissed: object;
  furitenUntilDraw: object;
  furiten: { kinds: TileKind[] };
  doraLost: { tile: TileFace; han: number };
  shapeBroken: { shape: BrokenShape; tiles: TileFace[] };
  isolated: { tile: TileFace };
  usefulYakuhai: { tile: TileFace };
  usefulConnect: { tile: TileFace };
  safeTileLater: { tile: TileFace; discarded: number };
  almostEqual: { top: Inline[] };
  genbutsu: { tile: TileFace; seat: Inline; isPassed: boolean; /** 이 샹텐을 지킨 채 돌아갈 수 있다 */ keptShanten: number | null };
  suji: { tile: TileFace; seat: Inline; by: TileKind[]; blocked: TileKind[][]; rest: Rest };
  kabe: { wall: TileKind[]; blocked: TileKind[][]; rest: Rest };
  katasuji: { seat: Inline; by: TileKind; blocked: TileKind[][]; open: TileKind[][]; combinations: number };
  musuji: { seat: Inline; missing: TileKind[]; open: TileKind[][]; combinations: number };
  openHandDanger: { tile: TileFace; seat: Inline; melds: number; cause: "suit" | "dora" | null };
  safetyByPlayer: { tile: TileFace; safe: Inline[][]; risky: { seat: Inline; label: Exclude<SafetyLabel, "genbutsu">; melds: number }[] };
  honorDanger: { tile: TileFace; seat: Inline; rest: Rest };
  safeTurnsOwn: { tile: TileFace; copies: number; turns: number };
  safeTurnsMixed: { isAllGenbutsu: boolean; turns: number };
  winEndsFirst: { points: number };
  winPlace: { method: "ron" | "tsumo"; seats: Inline[][]; points: number; score: number; place: Place; gapToFirst: number };
  dealInPlace: { seat: Inline; score: number; place: Place };
  reversalEasier: { ron: [from: number, to: number]; direct: [from: number, to: number] };
  yakuConfirmed: Yaku;
  yakuKept: Yaku & { tile: TileFace; type: "pon" | "chi" };
  callNoYaku: { shanten: number };
  callNoYakuYet: { shanten: number };
  drawTenpai: object;
  callYakuTsumoOnly: object;
  callYakuUnsure: object;
  callCompared: Omit<CallComparison, "gained" | "yaku"> & Yaku & { state: CallComparison["yaku"]; lead: "gain" | "cost" };
  calledTileGone: { tile: TileFace };
  calledTileLeft: { tile: TileFace; count: number };
  winNow: { points: number };
};

export type RateFacts = { percent: number; bound: "under" | "over" | "about" | "exact" };
export type PlanVerdict = Exclude<Candidate["plan"], "build"> | "split";
export type RouteFacts = Pick<PlaceRoute, "method" | "payment"> & { seat: Inline | null; points: number };
export type CheapWin = { type: "stays"; place: Place } | { type: "dealerContinues" } | { type: "continues" };

/** 언어 하나가 갖춰야 하는 문장 틀 전부. 하나라도 빠지면 타입 오류가 난다 */
export type Phrasebook = {
  reasons: { [K in keyof ReasonFacts]: (facts: ReasonFacts[K]) => Phrase };
  basis: Record<Reason["basis"], string>;
  forecast: {
    labels: Record<ForecastLine["id"], Inline[]>;
    rate: (facts: RateFacts) => Inline[];
    points: (points: number, isExact: boolean) => Inline[];
    han: (han: number, isExact: boolean) => Inline[];
    yaku: (yaku: { name: Inline[]; rate: Inline[] }[]) => Inline[];
  };
  summary: {
    conclusion: (facts: { confidence: "split" | "tied" | "close" | "clear"; titles: Inline[][] }) => Inline[];
    /** 공동 1위에서 어느 후보의 이야기인지 */
    lead: (title: Inline[]) => Inline[];
    but: () => Inline[];
    still: () => Inline[];
    worthRisk: (facts: { win: Inline[]; points: Inline[] }) => Inline[];
    next: (title: Inline[]) => Inline[];
  };
  verdict: {
    discard: (facts: { isCall: boolean; confidence: Confidence }) => Inline[];
    plan: (verdict: PlanVerdict) => Inline[];
  };
  notices: {
    cpuOnly: () => Inline[];
    styleChanged: (standard: Inline[]) => Inline[];
    outlineValue: () => Inline[];
    callProvisional: () => Inline[];
  };
  conditions: {
    style: (facts: { axis: keyof Style; level: Level }) => Inline[];
    moreWaits: (count: number) => Inline[];
    fewerWaits: (count: number) => Inline[];
    riichiByDealer: (seat: Inline) => Inline[];
    riichiByNonDealer: () => Inline[];
    evenScores: () => Inline[];
  };
  goal: {
    /** toFourth는 내가 4등이면 null */
    early: (facts: { place: Place; toNext: number; toFourth: number | null }) => Inline[];
    anyWin: (target: Place) => Inline[];
    unreachable: (facts: { target: Place; cheap: CheapWin | null }) => Inline[];
    routes: (facts: { target: Place; cheap: CheapWin | null; routes: RouteFacts[]; isFar: boolean }) => Inline[];
  };
};

const BOOKS: Record<Lang, Phrasebook> = { ja, ko };
export const bookOf = (lang: Lang): Phrasebook => BOOKS[lang];

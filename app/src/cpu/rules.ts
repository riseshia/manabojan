import { core } from "@core";
import type { Action, Hand, Meld, PlayerIndex, PlayerView, TileKind } from "@contract";
import { genbutsuOf, sightOf } from "../advisor/sight";
import { PLAYERS, countDora, countKinds, faceOf, isDragon, isHonor, isMenzen, isYaochu, kindOf, removeTiles, tilesOf } from "../advisor/tiles";
import { shapeOf } from "./shape";

/**
 * ゲームの相手の打ち方。人が卓で見て数えられるものだけで決め、推奨エンジンの確率や期待点数は使わない。
 * 形の良し悪しの付け方だけshape.tsにある。
 */

/** 好み。0が真ん中で、1は多く、-1は少なくする。callの1は、門前でも役牌はすぐ鳴き、遠いタンヤオや染め手も鳴いて作る。riichiは、ダマにする理由(WAITING)を認める幅を変える */
export type Taste = { call: -1 | 0 | 1; riichi: -1 | 0 | 1 };

/** 見落としの割合。同じ局の同じ牌については、一度見落としたら最後まで気づかない */
type Slips = {
  /** 4〜6の片側だけ通ったスジを、両側通ったと思う */
  halfSuji: number;
  missedSuji: number;
  /** リーチの後にほかの人が通した牌を忘れる。リーチした本人の捨て牌は忘れない */
  missedPassed: number;
  /** 二人リーチで、一人に安全な牌を、二人に安全だと思う */
  oneOfTwo: number;
  /** 三枚以上見えた牌を、まだ来ると思う */
  missedCount: number;
};
export type Skill = {
  /** 大きいほど、リーチを受けても安い手や遠い手で押す */
  boldness: number;
  /** 似た形で迷う幅(形の点) */
  wobble: number;
  slips: Slips;
};
/** 強さ。下ほど強い */
export const SKILLS = {
  beginner: { boldness: 2, wobble: 2, slips: { halfSuji: 0.5, missedSuji: 0.5, missedPassed: 0.5, oneOfTwo: 0.5, missedCount: 0.7 } },
  casual: { boldness: 1, wobble: 1.2, slips: { halfSuji: 0.25, missedSuji: 0.2, missedPassed: 0.2, oneOfTwo: 0.25, missedCount: 0.4 } },
  regular: { boldness: 0, wobble: 0.6, slips: { halfSuji: 0.1, missedSuji: 0.1, missedPassed: 0.1, oneOfTwo: 0.1, missedCount: 0.2 } },
} satisfies Record<string, Skill>;
export type SkillId = keyof typeof SKILLS;

/** seedは一局に一つ */
export type Mind = { taste: Taste; skill: Skill; seed: number };

/** 形の点に足す、目に見える値打ち */
const WORTH = { dora: 2, yakuhaiPair: 1.5, yakuhai: 0.5 };
/** 狙う役に合わない牌を残すと引く点。鳴いた後は役がないとアガれないので、強く守る */
const OFF_GOAL = { closed: 0.5, open: 5 };
/** ここまで近ければ、テンパイまでの枚数を数え間違えない。遠い手では一枚分の遅れに気づかない */
const COUNTABLE = 2;
/** 狙う役に合わない牌がこれより多ければ、その役は見えていない。鳴きが多い人は、もっと遠くから狙う */
const MAX_OFF = { usual: 3, eager: 5 };
const ALL_KINDS: TileKind[] = Array.from({ length: 34 }, (_, kind) => kind);
const LATE = 12;
/** ここからテンパイを目指しても間に合わない */
const LAST = 16;
/** 終わり際は、テンパイでもこれより危ない牌は切らない */
const LAST_DANGER = 2;
const EARLY = 6;
/** これより少なければ悪い待ち */
const GOOD_WIDTH = 2;
/** シャンポン待ちの枚数。待ちは2種類でも、カンチャンと同じ枚数しかない */
const SHANPON_TILES = 4;
/** オーラスにアガっても、だれもこれに届かなければ対局が続く */
const RETURN_SCORE = 30000;
/**
 * 門前でテンパイすれば、基本はリーチする。ダマにするのは、次の理由を認めたときだけ。
 * 役がなければダマではロンできないので、待ちが良くなる牌がはっきり多いときと、終わり際のほかはリーチする。
 */
type Waiting = {
  /** 役があり、ダマでもこれだけの翻がある */
  han: number;
  /** 悪い待ちで、広い待ちになるか役の付く牌がこれだけの種類ある */
  changes: { yaku: number; noYaku: number };
  /** 待ちが変わるのを、この巡目までは待つ */
  patience: number;
  /** 役はあるが待ちが悪く、これだけの人がリーチしている */
  riichis: number;
  /** オーラスで、ダマでアガるだけでこの着順以内に上がるか、もうトップ */
  place: number;
  /** この巡目からは、もうほとんどツモれない */
  last: number;
};
const WAITING: Record<Taste["riichi"], Waiting> = {
  [-1]: { han: 3, changes: { yaku: 2, noYaku: 6 }, patience: 12, riichis: 1, place: 2, last: 16 },
  0: { han: 4, changes: { yaku: 3, noYaku: 7 }, patience: 9, riichis: 1, place: 1, last: 16 },
  1: { han: 6, changes: { yaku: 8, noYaku: Infinity }, patience: 6, riichis: 2, place: 1, last: 17 },
};
/** 見た目の危なさ。通っていない数牌は端から順。字牌は見えた枚数ごと。スジは現物の次に安全だと思い、カンチャンや単騎は考えない */
const DANGER = { plain: [2, 3, 3.5, 4, 4, 4, 3.5, 3, 2], honor: [3, 2, 1, 0.3, 0.3], suji: 0.6, /** 片スジで、通っていない数牌の危なさに掛ける */ halfSuji: 0.8 };
/** オリるときに、同じくらい安全だと思う幅 */
const ALIKE_DANGER = 0.3;

type Discard = Extract<Action, { type: "discard" }>;
/** yakuhaiPairは、後で鳴くつもりの役牌の対子(後付け) */
type Goal = "yakuhai" | "tanyao" | "flush" | "toitoi" | "yakuhaiPair";
/** 鳴いた後も残る役で得る翻 */
const GOAL_HAN: Record<Goal, number> = { yakuhai: 1, tanyao: 1, flush: 2, toitoi: 2, yakuhaiPair: 1 };

export function decide(view: PlayerView, mind: Mind): Action {
  const { legalActions, respondingTo, players, me } = view;
  const [only, ...others] = legalActions;
  if (others.length === 0) return only!;
  const end = legalActions.find(({ type }) => type === "tsumo" || type === "ron" || type === "kyuushu");
  if (end) return end;
  const table = tableOf(view, mind);
  if (respondingTo) return chooseCall(table);
  const discards = legalActions.filter((action) => action.type === "discard");
  return players[me].riichi.status === "none" ? chooseDiscard(table, discards) : discards[0]!;
}

function chooseDiscard(table: Table, discards: Discard[]): Discard {
  const { view } = table;
  const tiles = view.drawn ? [...view.hand.concealed, view.drawn.tile] : view.hand.concealed;
  const plays = discards.filter(({ riichi }) => !riichi).map((discard) => {
    const hand = { ...view.hand, concealed: removeTiles(tiles, [discard.tile]) };
    const kind = kindOf(discard.tile);
    const { min, standard, kokushi } = core.shanten(hand);
    const wait = min === 0 ? waitOf(hand, table) : null;
    // 役のない形だけのテンパイは、テンパイと見ない。
    const isEmpty = wait !== null && !wait.hasYaku && !isMenzen(hand);
    return {
      discard, hand, shanten: isEmpty ? 1 : min, wait: isEmpty ? null : wait, isKokushi: kokushi === min && min < standard,
      danger: table.dangerOf(kind), value: worthOf(hand, table) - table.whimOf(kind),
    };
  });
  const nearest = Math.min(...plays.map(({ shanten }) => shanten));
  const slack = nearest > COUNTABLE && !plays.some(({ shanten, isKokushi }) => isKokushi && shanten === nearest) ? 1 : 0;
  const forward = plays.filter(({ shanten }) => shanten <= nearest + slack);
  const best = bestOf(forward, scoreOf);
  if (table.riichis > 0 && !(isPushing(best, table) && (table.turn < LAST || best.danger <= LAST_DANGER))) {
    const safest = Math.min(...plays.map(({ danger }) => danger));
    return bestOf(plays.filter(({ danger }) => danger <= safest + ALIKE_DANGER), ({ value }) => value).discard;
  }
  const declared = discards.find(({ riichi, tile, tsumogiri }) => riichi && tile === best.discard.tile && tsumogiri === best.discard.tsumogiri);
  return declared && best.wait && best.wait.width > 0 && !waitingReasonOf(best.hand, best.wait, table) ? declared : best.discard;

  function scoreOf({ value, danger, wait }: (typeof plays)[number]): number {
    const caution = danger * (table.riichis > 0 ? 1 : 0.5);
    // テンパイなら、形ではなく待ちと役を見る。
    return (wait ? wait.width * 3 + value * 0.3 : value) - caution;
  }
}

/** widthは、まだ残っていると思う待ちの種類。鳴いていれば役の付く待ちだけを数え、門前ならどの待ちにもダマで役が付くときだけhasYakuになる。hanとpointsは、ダマで安いほうをロンしたとき */
type Wait = { width: number; hasYaku: boolean; han: number; points: number };

function waitOf(hand: Hand, { view, isGone }: Table): Wait {
  const values = core.waitValues(hand, [], {
    method: "ron", seatWind: seatWindOf(view), roundWind: view.roundWind, riichi: "none", ippatsu: false, rinshan: false, chankan: false,
    lastTile: false, firstTurn: false, doraIndicators: view.doraIndicators, uraIndicators: [],
  });
  const withYaku = values.filter(({ ron }) => ron.ok);
  const wins = values.flatMap(({ ron }) => (ron.ok && "ron" in ron.points ? [{ han: ron.yakuman > 0 ? Infinity : ron.han, points: ron.points.ron }] : []));
  const isClosed = isMenzen(hand);
  const kinds = [...new Set((isClosed ? values : withYaku).map(({ tile }) => kindOf(tile)))];
  const river = new Set(view.players[view.me].river.map(({ tile }) => kindOf(tile)));
  const alive = kinds.filter((kind) => !isGone(kind)).length;
  const isFuriten = values.some(({ tile }) => river.has(kindOf(tile)));
  return {
    width: isFuriten ? alive / 3 : alive, hasYaku: withYaku.length > 0 && (!isClosed || withYaku.length === values.length),
    han: Math.min(...wins.map(({ han }) => han)), points: Math.min(...wins.map(({ points }) => points)),
  };
}

/** テンパイか、一枚前で高い手なら押す。遠ければオリる */
function isPushing({ shanten, wait, hand }: { shanten: number; wait: Wait | null; hand: Hand }, { view, goal, riichis, boldness, turn }: Table): boolean {
  const han = hanOf(hand, view, goal) + boldness + (view.dealer === view.me ? 1 : 0) - (riichis - 1) * 2;
  if (wait) return wait.width > 0 && han >= (wait.width >= 2 ? 1 : 2);
  return shanten === 1 && turn < LAST && han >= (turn >= LATE ? 4 : 3);
}

type WaitingReason = "han" | "changes" | "riichis" | "place" | "last";

/** ダマにする理由。なければリーチする */
function waitingReasonOf(hand: Hand, wait: Wait, table: Table): WaitingReason | null {
  const { view, turn, riichis, taste } = table;
  const waiting = WAITING[taste.riichi];
  const isBad = wait.width < GOOD_WIDTH;
  if (turn >= waiting.last) return "last";
  if (wait.hasYaku && wait.han >= waiting.han) return "han";
  if (wait.hasYaku && isWinEnough(view, wait.points, waiting.place)) return "place";
  if (wait.hasYaku && isBad && riichis >= waiting.riichis) return "riichis";
  const needed = wait.hasYaku ? waiting.changes.yaku : waiting.changes.noYaku;
  return isBad && turn <= waiting.patience && countChanges(hand, wait, table) >= needed ? "changes" : null;
}

/** オーラスで、だれかから安いほうをロンするだけで対局が終わり、着順も足りるか。もうトップなら着順は見ない */
function isWinEnough({ scores, me, roundWind, roundNumber }: PlayerView, points: number, place: number): boolean {
  if (roundWind === 0 && roundNumber < 4) return false;
  const placeWith = (score: number) => scores.filter((other, player) => player !== me && other >= score).length + 1;
  const [now, after] = [placeWith(scores[me]), placeWith(scores[me] + points)];
  return Math.max(...scores, scores[me] + points) >= RETURN_SCORE && after <= place && (now === 1 || after < now);
}

/** 引けば両面などの広い待ちになるか、なかった役が付く牌の種類。一枚入れ替えた先だけを見る */
function countChanges(hand: Hand, wait: Wait, table: Table): number {
  const faces = [...new Set(hand.concealed)];
  const wins = core.waits(hand);
  return ALL_KINDS.filter((kind) => {
    if (wins.includes(kind) || table.isGone(kind)) return false;
    const drawn = faceOf(kind);
    return faces.some((face) => {
      if (kindOf(face) === kind) return false;
      const next = { ...hand, concealed: [...removeTiles(hand.concealed, [face]), drawn] };
      if (core.shanten(next).min !== 0) return false;
      const { width, hasYaku } = waitOf(next, table);
      const counts = countKinds(next.concealed);
      const waitTiles = core.waits(next).reduce((sum, win) => sum + 4 - counts[win]!, 0);
      return (width >= GOOD_WIDTH && waitTiles > SHANPON_TILES) || (hasYaku && !wait.hasYaku);
    });
  }).length;
}

/** 役が見えていて、手が近づくなら鳴く */
function chooseCall(table: Table): Action {
  const { view, taste, turn } = table;
  const { hand, respondingTo, legalActions } = view;
  const called = respondingTo!.tile;
  const now = core.shanten(hand).min;
  const calls = legalActions.flatMap((action) => {
    if (action.type !== "pon" && action.type !== "chi") return [];
    const meld: Meld = { type: action.type, tiles: [...action.use, called], calledTile: called, from: respondingTo!.from, seq: null };
    const concealed = removeTiles(hand.concealed, action.use);
    const melds = [...hand.melds, meld];
    const goal = goalOf({ concealed, melds }, view, taste);
    if (!goal) return [];
    // 鳴いた後に切る牌まで決めて、本当に近づくかを見る。
    const nexts = concealed.map((tile) => ({ concealed: removeTiles(concealed, [tile]), melds })).map((after) => ({ after, shanten: core.shanten(after).min }));
    const shanten = Math.min(...nexts.map((next) => next.shanten));
    // 鳴いた手で役牌の対子をポンすれば、近づかなくても役が決まる。
    const settles = action.type === "pon" && isYakuhai(kindOf(called), view) && (taste.call === 1 || !isMenzen(hand)) && goalOf(hand, view, taste) !== "yakuhai";
    if (shanten > now || (shanten === now && !settles)) return [];
    const { after, value } = bestOf(nexts.filter((next) => next.shanten === shanten).map((next) => ({ ...next, value: worthOf(next.after, { ...table, goal }) })), (next) => next.value);
    return isWorthCalling(after, shanten, goal) ? [{ action, value }] : [];
  });
  return calls.length > 0 ? bestOf(calls, ({ value }) => value).action : { type: "pass" };

  function isWorthCalling(after: Hand, shanten: number, goal: Goal): boolean {
    const wait = shanten === 0 ? waitOf(after, table) : null;
    if (wait && (!wait.hasYaku || wait.width === 0)) return false;
    // 狙う役に合わない牌は、テンパイまでに入れ替わる分しか残せない。
    if (offGoal(after, goal).length > (shanten >= 2 ? shanten + (taste.call === 1 ? 1 : 0) : 0)) return false;
    if (table.riichis > 0) return isPushing({ shanten, wait, hand: after }, { ...table, goal });
    if (!isMenzen(hand)) return true;
    const han = hanOf(after, view, goal);
    if (taste.call === 1) return true;
    if (taste.call === -1) return han >= 2 && shanten <= 1;
    return goal === "yakuhai" || shanten <= 1 || han >= 2 || turn >= EARLY;
  }
}

type Table = ReturnType<typeof tableOf>;

/** その席から目に入るもの。見落としもここで混ざる */
function tableOf(view: PlayerView, { taste, skill: { boldness, wobble, slips }, seed }: Mind) {
  const sight = sightOf(view);
  const turn = view.players[view.me].river.length + 1;
  const seenOf = (kind: TileKind) => 4 - sight.unseen[kind]!;
  const isSlipping = (slip: keyof Slips, kind: TileKind) => chanceOf(seed, slip, kind) < slips[slip];
  const isGone = (kind: TileKind) => seenOf(kind) >= 3 && !isSlipping("missedCount", kind);
  const isOpenThreat = (player: PlayerIndex) => {
    const { length } = view.players[player].melds.filter(({ type }) => type !== "ankan");
    return length >= 3 || (length === 2 && turn >= EARLY);
  };
  const threats = PLAYERS.filter((player) => player !== view.me && (sight.threats.includes(player) || isOpenThreat(player))).map((player) => {
    const own = new Set(view.players[player].river.map(({ tile }) => kindOf(tile)));
    return new Set([...genbutsuOf(sight, player).keys()].filter((kind) => own.has(kind) || !isSlipping("missedPassed", kind)));
  });

  function dangerTo(safe: Set<TileKind>, kind: TileKind): number {
    if (safe.has(kind)) return 0;
    if (isHonor(kind)) return DANGER.honor[seenOf(kind)]!;
    const rank = kind % 9;
    const plain = DANGER.plain[rank]!;
    const sides = [-3, 3].filter((offset) => rank + offset >= 0 && rank + offset <= 8);
    const passed = sides.filter((offset) => safe.has(kind + offset)).length;
    if (passed === 0 || isSlipping("missedSuji", kind)) return plain;
    return passed === sides.length || isSlipping("halfSuji", kind) ? DANGER.suji : plain * DANGER.halfSuji;
  }

  return {
    view, taste, turn, isGone, boldness, riichis: sight.threats.length, goal: goalOf(view.hand, view, taste),
    /** その牌をなんとなく残したい度合い */
    whimOf: (kind: TileKind) => wobble * (chanceOf(seed, "whim", kind) * 2 - 1),
    dangerOf(kind: TileKind): number {
      const dangers = threats.map((safe) => dangerTo(safe, kind));
      return dangers.length > 1 && isSlipping("oneOfTwo", kind) ? Math.min(...dangers) : Math.max(0, ...dangers);
    },
  };
}

const bestOf = <T>(items: T[], scoreOf: (item: T) => number): T => items.map((item) => ({ item, score: scoreOf(item) })).reduce((a, b) => (b.score > a.score ? b : a)).item;

const seatWindOf = ({ me, dealer }: PlayerView) => ((me - dealer + 4) % 4) as 0 | 1 | 2 | 3;
const isYakuhai = (kind: TileKind, view: PlayerView) => isDragon(kind) || kind === 27 + view.roundWind || kind === 27 + seatWindOf(view);

/** いちばん多い色と字牌のほかの牌 */
function offSuit(kinds: TileKind[]): TileKind[] {
  const suits = [0, 1, 2].map((suit) => kinds.filter((kind) => Math.floor(kind / 9) === suit));
  const main = suits.reduce((a, b) => (b.length > a.length ? b : a));
  return suits.filter((suit) => suit !== main).flat();
}

/** 二枚とも残っている役牌の対子 */
function findPair(counts: number[], view: PlayerView): TileKind | null {
  const { unseen } = sightOf(view);
  const kind = counts.findIndex((count, each) => count === 2 && isYakuhai(each, view) && unseen[each] === 2);
  return kind < 0 ? null : kind;
}

/** その手で見えている、鳴いた後も残る役 */
function goalOf(hand: Hand, view: PlayerView, { call }: Taste): Goal | null {
  const maxOff = call === 1 ? MAX_OFF.eager : MAX_OFF.usual;
  const kinds = tilesOf(hand).map(kindOf);
  const counts = countKinds(tilesOf(hand));
  if (counts.some((count, kind) => count >= 3 && isYakuhai(kind, view))) return "yakuhai";
  const melded = new Set(hand.melds.flatMap(({ tiles }) => tiles).map(kindOf));
  const isWithin = (off: TileKind[]) => off.length <= maxOff && !off.some((kind) => melded.has(kind));
  if (isWithin(offSuit(kinds))) return "flush";
  if (isWithin(kinds.filter(isYaochu))) return "tanyao";
  if (hand.melds.every(({ type }) => type !== "chi") && counts.filter((count) => count >= 2).length >= 5) return "toitoi";
  return findPair(counts, view) === null ? null : "yakuhaiPair";
}

/** ドラと、見えている役と、リーチを足しただけの翻 */
function hanOf(hand: Hand, view: PlayerView, goal: Goal | null): number {
  return countDora(tilesOf(hand), view.doraIndicators) + (goal ? GOAL_HAN[goal] : 0) + (isMenzen(hand) ? 1 : 0);
}

/** 狙う役に合わない牌 */
function offGoal(hand: Hand, goal: Goal | null): TileKind[] {
  const kinds = tilesOf(hand).map(kindOf);
  return goal === "tanyao" ? kinds.filter(isYaochu) : goal === "flush" ? offSuit(kinds) : [];
}

/** 形の点に、ドラ、役牌、狙う役を足す */
function worthOf(hand: Hand, { view, goal, isGone }: Pick<Table, "view" | "goal" | "isGone">): number {
  const counts = countKinds(hand.concealed);
  const yakuhai = counts.reduce((sum, count, kind) =>
    sum + (!isYakuhai(kind, view) || isGone(kind) ? 0 : count === 2 ? WORTH.yakuhaiPair : count === 1 ? WORTH.yakuhai : 0), 0);
  return shapeOf(counts, isGone) + yakuhai + countDora(hand.concealed, view.doraIndicators) * WORTH.dora
    + (goal === "yakuhaiPair" && !isMenzen(hand) && findPair(counts, view) !== null ? OFF_GOAL.open : 0)
    - offGoal(hand, goal).length * (isMenzen(hand) ? OFF_GOAL.closed : OFF_GOAL.open);
}

/** 局、見落としの種類、牌ごとに決まる0から1の値。一打ごとに引き直すと、残すと決めた牌を次の巡に切るような手になる */
function chanceOf(seed: number, name: keyof Slips | "whim", kind: TileKind): number {
  let hash = seed ^ 2166136261;
  for (const each of `${name}${kind}`) hash = Math.imul(hash ^ each.charCodeAt(0), 16777619);
  hash = Math.imul(hash ^ (hash >>> 16), 2246822507);
  hash = Math.imul(hash ^ (hash >>> 13), 3266489909);
  return ((hash ^ (hash >>> 16)) >>> 0) / 4294967296;
}

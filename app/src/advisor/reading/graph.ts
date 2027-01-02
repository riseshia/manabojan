import { IntList, KeyTable } from "./keyTable";
import { type MeldSet, type MeldShape, createMeldSets } from "./melds";
import { NEED_SIZE, addTile, counts as suitCounts, mergeNeeds, missingFor, needs, removeTile, specialShantens, suitIdOf } from "./suits";
import type { TileKind } from "@contract";
import { hasYakuHope } from "./yakuHope";

const KINDS = 34;
const SETS = 4;
const MAX_EXTRA = 14;
/** シャンテンは8まで */
const QUEUE_SIZE = 9;
/** 面子手、七対子、国士無双 */
const ROUTES = 3;
/** 一番近い道よりこれより遠い道は、狙わない */
const MAX_ROUTE_GAP = 2;
/**
 * 七対子と国士は、これより遠く、面子手より近くもなければ道に数えない。
 * どの孤立牌を残してもよいので、遠くから数えると手の数だけが何十倍にもなる。面子手の道にある手が七対子に近づけば、そこから和了もできる。
 */
const MAX_SPECIAL_SHANTEN = 2;
const OFF = -100;
export const OPTION_SIZE = 2;
export const DRAW_SIZE = 3;
export const CALL_SIZE = 4;
export const WAIT_SIZE = 2;
export const POINTS_SIZE = 8;
/** 点の並びの中で、山の最後の一枚でアガるときの始まり */
export const LAST_TILE = 4;

/** 切る前の手(打牌の番なら14枚、鳴かない番なら13枚)。副露は含めない */
export type GraphHand = { concealed: ArrayLike<number>; melds: readonly MeldShape[] };
/** 当たり牌一つの点数。アガれなければ0。[ツモ、ロン、リーチしてツモ、リーチしてロン]と、山の最後の一枚での同じ四つ */
export type WaitPoints = readonly number[];
export type GraphInput = {
  hand: GraphHand;
  /** 比べる打牌の種類。nullなら、何も切らずに次の番を待つ */
  discards: readonly TileKind[] | null;
  /** 今見えていない枚数 */
  unseen: ArrayLike<number>;
  /** 道ごとに、最短より余分に許す枚数 */
  reach: number;
  /** つながりまで調べる手の上限 */
  maxStates: number;
  /** 元の手にない牌がこの枚数になった手は、聴牌していなければ開かない。その手へ行く打牌は、シャンテンが一番小さくなるものだけ残す */
  depth: number;
  /** 元の手にない牌がこの枚数になった聴牌は、アガるかツモ切りかだけを読む */
  tenpaiDepth: number;
  seatWind: number;
  roundWind: number;
  shared: GraphShared;
};
type PointsOf = (concealed: Uint8Array, melds: MeldSet, kind: TileKind) => WaitPoints;
/** 図をまたいで使い回すもの。同じ局面の中だけで使う */
export type GraphShared = { melds: ReturnType<typeof createMeldSets>; waitIds: KeyTable; waitPoints: WaitPoints[]; pointsOf: PointsOf };

export const createGraphShared = (pointsOf: PointsOf): GraphShared => ({ melds: createMeldSets(), waitIds: new KeyTable(), waitPoints: [], pointsOf });

/**
 * 打牌の後の手(state)と、切る牌を選ぶ手(choice)のつながり。
 * xxxFromは番号から配列の始まりを引く表で、次の番号の値が終わり。
 */
export type Graph = {
  size: number;
  /** この番号より前の手だけ、つながりを調べてある */
  expanded: number;
  shanten: Int32Array;
  /** discardsと同じ順。discardsがnullなら一つだけ */
  rootIds: Int32Array;
  isMenzen: Uint8Array;
  meldCounts: Uint8Array;
  /** 鳴いた回数(暗槓は数えない) */
  callCounts: Uint8Array;
  /** 牌、残りの枚数、choice。ツモ切りしかなければchoiceは-1 */
  drawFrom: Int32Array;
  draws: Int32Array;
  /** 牌、残りの枚数、choice、チーなら1。同じ牌の鳴きは続けて並ぶ */
  callFrom: Int32Array;
  calls: Int32Array;
  /** 牌、残りの枚数。フリテンを見るため、残り0枚の待ちも入れる */
  waitFrom: Int32Array;
  waits: Int32Array;
  /** 待ちごとに、WaitPointsの並び */
  waitPoints: Float64Array;
  choiceCount: number;
  /** 鳴いた後の手なら副露の数、ツモの後の手なら-1 */
  choiceMelds: Int8Array;
  /** state、切る牌 */
  optionFrom: Int32Array;
  options: Int32Array;
  handOf: (state: number) => { concealed: Uint8Array; melds: MeldSet };
  /** シャンテンが進む牌の、残りの枚数をintoに書く。先にhandOfを呼ばなくてよい */
  improvingIn: (state: number, into: Uint8Array) => void;
};

export function createGraph({ hand, discards, unseen, reach, maxStates, depth, tenpaiDepth, seatWind, roundWind, shared }: GraphInput): Graph {
  const { melds, waitIds, pointsOf } = shared;
  const states = new KeyTable();
  const choices = new KeyTable();
  const [shanten, drawFrom, draws, callFrom, calls] = [new IntList(), new IntList(), new IntList(), new IntList(), new IntList()];
  const [waitFrom, waits, optionFrom, options, choiceMelds] = [new IntList(), new IntList(), new IntList(), new IntList(), new IntList()];
  const waitPoints: number[] = [];

  const suits = new Int32Array(4);
  const concealed = new Uint8Array(KINDS);
  /** 段ごとに、色ごとの、その色を除いた残り三色の表。0段目が手そのもの、1段目からは一枚抜いた手 */
  const others = new Uint8Array(NEED_SIZE * 4 * (MAX_EXTRA + 1));
  const extraKinds = new Int32Array(MAX_EXTRA);
  const swapRoots = new Int32Array(MAX_EXTRA);
  const halves = new Uint8Array(NEED_SIZE * 2);

  /** suitsとconcealedに手を読み込み、副露の組を返す */
  function load(table: KeyTable, id: number): number {
    for (let suit = 0; suit < 4; suit++) suits[suit] = table.fields[id * 5 + suit]!;
    for (let kind = 0; kind < KINDS; kind++) concealed[kind] = suitCounts[suits[(kind / 9) | 0]! * 9 + (kind % 9)]!;
    return table.fields[id * 5 + 4]!;
  }

  function prepareOthers(layer = 0): void {
    const at = (suit: number) => suits[suit]! * NEED_SIZE;
    mergeNeeds(needs, at(0), needs, at(1), halves, 0);
    mergeNeeds(needs, at(2), needs, at(3), halves, NEED_SIZE);
    for (let suit = 0; suit < 4; suit++) mergeNeeds(needs, at(suit ^ 1), halves, suit < 2 ? NEED_SIZE : 0, others, (layer * 4 + suit) * NEED_SIZE);
  }

  /** 道ごとのシャンテン */
  const routes = new Int32Array(ROUTES);
  /** 一色だけidに替えた手の、道ごとのシャンテンをroutesに入れ、一番近いものを返す。先にprepareOthersを呼んでおく */
  function shantenWith(suit: number, id: number, { melds: { length } }: MeldSet, layer = 0): number {
    routes[0] = missingFor(SETS - length, needs, id * NEED_SIZE, others, (layer * 4 + suit) * NEED_SIZE) - 1;
    if (length > 0) {
      routes[1] = routes[2] = -OFF;
      return routes[0];
    }
    [routes[1], routes[2]] = specialShantens(
      suit === 0 ? id : suits[0]!, suit === 1 ? id : suits[1]!, suit === 2 ? id : suits[2]!, suit === 3 ? id : suits[3]!,
    );
    return Math.min(routes[0], routes[1]!, routes[2]!);
  }

  /** 一色だけ替えた手の番号 */
  const idWith = (table: KeyTable, suit: number, id: number, rest: number) => table.idOf(
    suit === 0 ? id : suits[0]!, suit === 1 ? id : suits[1]!, suit === 2 ? id : suits[2]!, suit === 3 ? id : suits[3]!, rest,
  );

  function stateWith(suit: number, id: number, meldSet: number, itsShanten: number, slack: number, extra: number): number {
    const state = idWith(states, suit, id, meldSet);
    if (states.isNew) {
      shanten.push(itsShanten);
      if (itsShanten > 0 && extra >= depth) return state;
      queues[(reach - slack) * QUEUE_SIZE + itsShanten]!.push(state);
    }
    return state;
  }

  function extraOf(ownMelds: Uint8Array): number {
    let extra = 0;
    for (let kind = 0; kind < KINDS; kind++) extra += Math.max(0, concealed[kind]! + ownMelds[kind]! - origin[kind]!);
    return extra;
  }

  /** 喰い替えで切れない牌は二つまで。副露の組と合わせて一つの整数にする */
  const BAN_SIZE = KINDS + 1;
  const packBans = (meldSet: number, first: number, second: number) => (meldSet * BAN_SIZE + first + 1) * BAN_SIZE + second + 1;

  const rootMelds = melds.idOf(hand.melds);
  const origin = Uint8Array.from(hand.concealed, (count, kind) => count + melds.sets[rootMelds]!.counts[kind]!);
  /** 候補ごと、道ごとの予算。その候補の打牌の後のシャンテン + reach */
  const budgets = new Int32Array((discards?.length ?? 1) * ROUTES);
  const highest = new Int32Array(ROUTES).fill(OFF);
  const rootHands = (discards ?? [null]).map((discard, root) => {
    for (let suit = 0; suit < 4; suit++) suits[suit] = suitIdOf(hand.concealed, suit);
    const suit = discard === null ? 0 : (discard / 9) | 0;
    const id = discard === null ? suits[0]! : removeTile(suits[suit]!, discard % 9, suit);
    prepareOthers();
    const itsShanten = shantenWith(suit, id, melds.sets[rootMelds]!);
    for (let route = 0; route < ROUTES; route++) {
      const isNear = routes[route]! <= itsShanten + MAX_ROUTE_GAP && (route === 0 || routes[route]! <= MAX_SPECIAL_SHANTEN || routes[route]! < routes[0]!);
      const budget = isNear ? routes[route]! + reach : OFF;
      budgets[root * ROUTES + route] = budget;
      highest[route] = Math.max(highest[route]!, budget);
    }
    return { suit, id, itsShanten };
  });

  /**
   * 今のroutesの手に残る余裕。負なら範囲の外。ownedは切った後の、牌ごとの枚数を返す。
   * 候補の切る牌をもう一度全部そろえた手は、その候補から見ると一枚遠い。
   */
  function slackOf(extra: number, isWhole: (kind: TileKind) => boolean): number {
    let slack = OFF;
    for (let route = 0; route < ROUTES; route++) {
      const cost = routes[route]! + extra;
      if (highest[route]! - cost <= slack || highest[route]! < cost) continue;
      if (!discards) {
        slack = highest[route]! - cost;
        continue;
      }
      for (let root = 0; root < discards.length; root++) {
        const left = budgets[root * ROUTES + route]! - cost;
        if (left > slack) slack = Math.max(slack, left - Number(isWhole(discards[root]!)));
      }
    }
    return slack;
  }
  /** どの道でも範囲に入れないか。fromはlimitsの中の始まり */
  const isHopeless = (extra: number, limits: Int32Array, from = 0) =>
    routes[0]! + extra > limits[from]! && routes[1]! + extra > limits[from + 1]! && routes[2]! + extra > limits[from + 2]!;
  /** 今の手にもうそろっていない牌を切る候補の中で、一番甘い予算 */
  const lacking = new Int32Array(ROUTES);
  function prepareLacking({ counts }: MeldSet): void {
    if (!discards) {
      lacking.set(highest);
      return;
    }
    lacking.fill(OFF);
    for (let root = 0; root < discards.length; root++) {
      const kind = discards[root]!;
      if (concealed[kind]! + counts[kind]! >= origin[kind]!) continue;
      for (let route = 0; route < ROUTES; route++) lacking[route] = Math.max(lacking[route]!, budgets[root * ROUTES + route]!);
    }
  }
  const rootOf = new Int32Array(KINDS).fill(-1);
  discards?.forEach((kind, root) => { rootOf[kind] = root; });

  /**
   * 回り道の少ない手から、その中では聴牌に近い手から開く。
   * 見つけた順に開くと、上限が聴牌より先に来た候補で、見積もりの元になる値が一つもなくなる。
   */
  const queues = Array.from({ length: (reach + 1) * QUEUE_SIZE }, () => new IntList(1 << 4));
  const heads = new Int32Array(queues.length);
  function nextState(): number {
    for (let at = 0; at < queues.length; at++) if (heads[at]! < queues[at]!.size) return queues[at]!.data[heads[at]!++]!;
    return -1;
  }

  function pointsFor(kind: TileKind, meldSet: number): WaitPoints {
    const id = waitIds.idOf(suits[0]!, suits[1]!, suits[2]!, suits[3]!, meldSet * KINDS + kind);
    return (shared.waitPoints[id] ??= pointsOf(concealed, melds.sets[meldSet]!, kind));
  }

  /** いま読み込んでいる切った後の手の、シャンテンが進む牌の枚数 */
  function fillImproving(itsShanten: number, set: MeldSet, into: Uint8Array): void {
    prepareOthers(1);
    for (let drawn = 0; drawn < KINDS; drawn++) {
      const held = concealed[drawn]! + set.counts[drawn]!;
      const left = unseen[drawn]! - Math.max(0, held - origin[drawn]!);
      if (left <= 0 || concealed[drawn]! >= 4) continue;
      const itsSuit = (drawn / 9) | 0;
      if (shantenWith(itsSuit, addTile(suits[itsSuit]!, drawn % 9, itsSuit), set, 1) < itsShanten) into[drawn] = left;
    }
  }
  type Found = { suit: number; next: number; kind: TileKind; shanten: number; slack: number; extra: number };
  function expandChoice(choice: number): void {
    const packed = load(choices, choice);
    const [firstBan, secondBan] = [(((packed / BAN_SIZE) | 0) % BAN_SIZE) - 1, (packed % BAN_SIZE) - 1];
    const meldSet = (packed / BAN_SIZE ** 2) | 0;
    const set = melds.sets[meldSet]!;
    optionFrom.push(options.size);
    const extra = extraOf(set.counts);
    prepareOthers();
    // 一枚切っても、シャンテンは小さくならず、余分な牌は一枚しか減らない。
    shantenWith(0, suits[0]!, set);
    if (isHopeless(extra - 1, highest)) return;
    const found: Found[] = [];
    for (let kind = 0; kind < KINDS; kind++) {
      if (concealed[kind] === 0 || kind === firstBan || kind === secondBan) continue;
      const suit = (kind / 9) | 0;
      const nextExtra = extra - Number(concealed[kind]! + set.counts[kind]! > origin[kind]!);
      const next = removeTile(suits[suit]!, kind % 9, suit);
      const nextShanten = shantenWith(suit, next, set);
      const slack = slackOf(nextExtra, (each) => concealed[each]! - Number(each === kind) + set.counts[each]! >= origin[each]!);
      if (slack < 0) continue;
      found.push({ suit, next, kind, shanten: nextShanten, slack, extra: nextExtra });
    }
    const nearest = found.reduce((least, { shanten }) => Math.min(least, shanten), QUEUE_SIZE);
    for (const { suit, next, kind, shanten, slack, extra } of found) {
      if (extra >= depth && shanten !== nearest) continue;
      options.push(stateWith(suit, next, meldSet, shanten, slack, extra));
      options.push(kind);
    }
  }

  /**
   * 切れば範囲に残りうる牌を一枚ずつ抜いた手の表を用意し、その種類の数を返す。
   * 元の手より多い牌と、切ると予算が増える牌(その候補の範囲に移れる)が当たる。
   */
  function prepareSwaps({ counts: ownMelds }: MeldSet): number {
    let size = 0;
    for (let kind = 0; kind < KINDS; kind++) {
      if (concealed[kind] === 0) continue;
      const root = rootOf[kind]!;
      const isExtra = concealed[kind]! + ownMelds[kind]! > origin[kind]!;
      if (!isExtra && (root < 0 || lacking.every((budget, route) => budgets[root * ROUTES + route]! <= budget))) continue;
      const suit = (kind / 9) | 0;
      const whole = suits[suit]!;
      suits[suit] = removeTile(whole, kind % 9, suit);
      swapRoots[size] = isExtra ? -1 : root;
      extraKinds[size++] = kind;
      prepareOthers(size);
      suits[suit] = whole;
    }
    return size;
  }

  /** 余裕のない手が元の手にない牌を引いたとき、ツモ切りのほかに範囲に残る打牌がありうるか */
  function canMove(kind: TileKind, grown: number, set: MeldSet, extra: number, swaps: number): boolean {
    const suit = (kind / 9) | 0;
    shantenWith(suit, grown, set);
    if (!isHopeless(extra + 1, lacking)) return true;
    for (let layer = 1; layer <= swaps; layer++) {
      const removed = extraKinds[layer - 1]!;
      if (removed === kind) continue;
      const removedSuit = (removed / 9) | 0;
      const whole = suits[removedSuit]!;
      suits[removedSuit] = removeTile(whole, removed % 9, removedSuit);
      const next = removedSuit === suit ? removeTile(grown, removed % 9, suit) : grown;
      shantenWith(suit, next, set, layer);
      suits[removedSuit] = whole;
      const root = swapRoots[layer - 1]!;
      if (root < 0 ? !isHopeless(extra, lacking) : !isHopeless(extra + 1, budgets, root * ROUTES)) return true;
    }
    return false;
  }

  function choiceWith(suit: number, id: number, packed: number, meldCount: number): number {
    const choice = idWith(choices, suit, id, packed);
    if (choices.isNew) choiceMelds.push(meldCount);
    return choice;
  }

  function expandCalls(kind: TileKind, left: number, meldSet: number): void {
    const suit = (kind / 9) | 0;
    const rank = kind % 9;
    const own = suits[suit]!;
    const call = (first: number, second: number, type: "chi" | "pon", lowest: TileKind, secondBan: number) => {
      const next = removeTile(removeTile(own, first, suit), second, suit);
      const nextMelds = melds.add(meldSet, type, lowest);
      concealed[suit * 9 + first]!--;
      concealed[suit * 9 + second]!--;
      const isHopeful = hasYakuHope(concealed, melds.sets[nextMelds]!, seatWind, roundWind);
      concealed[suit * 9 + first]!++;
      concealed[suit * 9 + second]!++;
      if (!isHopeful) return;
      calls.push(kind);
      calls.push(left);
      calls.push(choiceWith(suit, next, packBans(nextMelds, kind, secondBan), melds.sets[meldSet]!.melds.length + 1));
      calls.push(Number(type === "chi"));
    };
    if (concealed[kind]! >= 2) call(rank, rank, "pon", kind, -1);
    if (suit === 3) return;
    const has = (other: number) => concealed[suit * 9 + other]! > 0;
    if (rank >= 2 && has(rank - 2) && has(rank - 1)) call(rank - 2, rank - 1, "chi", kind - 2, rank > 2 ? kind - 3 : -1);
    if (rank >= 1 && rank <= 7 && has(rank - 1) && has(rank + 1)) call(rank - 1, rank + 1, "chi", kind - 1, -1);
    if (rank <= 6 && has(rank + 1) && has(rank + 2)) call(rank + 1, rank + 2, "chi", kind, rank < 6 ? kind + 3 : -1);
  }

  function expandState(state: number): void {
    const meldSet = load(states, state);
    const set = melds.sets[meldSet]!;
    const itsShanten = shanten.data[state]!;
    const isTenpai = itsShanten === 0;
    // ほとんどの手は余裕がなく、引いた牌の大半はツモ切りしかない。先に調べ、切る前の手を作らずに済ませる。
    const extra = extraOf(set.counts);
    prepareOthers();
    shantenWith(0, suits[0]!, set);
    prepareLacking(set);
    const isFrozen = isTenpai && extra >= tenpaiDepth;
    const isTight = !isFrozen && isHopeless(extra + 1, lacking);
    const swaps = isTight ? prepareSwaps(set) : 0;
    drawFrom.push(draws.size);
    callFrom.push(calls.size);
    waitFrom.push(waits.size);
    for (let kind = 0; kind < KINDS; kind++) {
      const held = concealed[kind]!;
      const left = unseen[kind]! - Math.max(0, held + set.counts[kind]! - origin[kind]!);
      if (held >= 4 || (left <= 0 && !isTenpai)) continue;
      const suit = (kind / 9) | 0;
      const grown = addTile(suits[suit]!, kind % 9, suit);
      if (isTenpai && shantenWith(suit, grown, set) < 0) {
        const points = pointsFor(kind, meldSet);
        waits.push(kind);
        waits.push(left);
        waitPoints.push(...points);
        if (points[0]! > 0) continue;
      }
      if (left <= 0) continue;
      if (!isTenpai) expandCalls(kind, left, meldSet);
      draws.push(kind);
      draws.push(left);
      if (isFrozen) {
        draws.push(-1);
        continue;
      }
      const isExtra = held + set.counts[kind]! >= origin[kind]!;
      if (isTight && isExtra && !canMove(kind, grown, set, extra, swaps)) {
        draws.push(-1);
        continue;
      }
      draws.push(choiceWith(suit, grown, packBans(meldSet, -1, -1), -1));
    }
  }

  const roots = rootHands.map(({ suit, id, itsShanten }) => {
    for (let each = 0; each < 4; each++) suits[each] = suitIdOf(hand.concealed, each);
    return stateWith(suit, id, rootMelds, itsShanten, reach, 0);
  });
  /** 開いた順 */
  const order = new IntList();
  let choice = 0;
  while (order.size < maxStates) {
    const state = nextState();
    if (state < 0) break;
    order.push(state);
    expandState(state);
    for (; choice < choices.size; choice++) expandChoice(choice);
  }
  const expanded = order.size;
  // 開いた手が前に並ぶように番号を振り直す。
  const renumbered = new Int32Array(states.size).fill(-1);
  const oldIds = new Int32Array(states.size);
  oldIds.set(order.data.subarray(0, expanded));
  for (let at = 0; at < expanded; at++) renumbered[oldIds[at]!] = at;
  let next = expanded;
  for (let state = 0; state < states.size; state++) {
    if (renumbered[state]! >= 0) continue;
    renumbered[state] = next;
    oldIds[next++] = state;
  }
  const endedWith = (list: IntList, end: number) => {
    const ended = new Int32Array(list.size + 1);
    ended.set(list.data.subarray(0, list.size));
    ended[list.size] = end;
    return ended;
  };
  const [drawEnds, callEnds, waitEnds, optionEnds] = [endedWith(drawFrom, draws.size), endedWith(callFrom, calls.size), endedWith(waitFrom, waits.size), endedWith(optionFrom, options.size)];
  const [drawData, callData, optionData] = [draws.data.slice(0, draws.size), calls.data.slice(0, calls.size), options.data.slice(0, options.size)];
  for (let at = 0; at < optionData.length; at += OPTION_SIZE) optionData[at] = renumbered[optionData[at]!]!;

  // ツモ切りしかない手は、選ぶところをなくす。
  const used = new Int32Array(choices.size).fill(-1);
  let choiceCount = 0;
  const keep = (choiceId: number) => (used[choiceId] === -1 ? (used[choiceId] = choiceCount++) : used[choiceId]!);
  for (let at = 0; at < expanded; at++) {
    for (let edge = drawEnds[at]!; edge < drawEnds[at + 1]!; edge += DRAW_SIZE) {
      const target = drawData[edge + 2]!;
      if (target < 0) continue;
      const first = optionEnds[target]!;
      const size = optionEnds[target + 1]! - first;
      const isIdle = size === 0 || (size === OPTION_SIZE && optionData[first] === at);
      drawData[edge + 2] = isIdle ? -1 : keep(target);
    }
    for (let edge = callEnds[at]!; edge < callEnds[at + 1]!; edge += CALL_SIZE) callData[edge + 2] = keep(callData[edge + 2]!);
  }
  const keptFrom = new Int32Array(choiceCount + 1);
  const keptMelds = new Int8Array(choiceCount);
  for (let old = 0; old < choices.size; old++) if (used[old]! >= 0) {
    keptFrom[used[old]! + 1] = optionEnds[old + 1]! - optionEnds[old]!;
    keptMelds[used[old]!] = choiceMelds.data[old]!;
  }
  for (let at = 0; at < choiceCount; at++) keptFrom[at + 1]! += keptFrom[at]!;
  const keptOptions = new Int32Array(keptFrom[choiceCount]!);
  for (let old = 0; old < choices.size; old++) if (used[old]! >= 0) keptOptions.set(optionData.subarray(optionEnds[old]!, optionEnds[old + 1]!), keptFrom[used[old]!]!);

  const eachOf = (read: (set: MeldSet) => number) => {
    const bySet = melds.sets.map(read);
    return Uint8Array.from(oldIds, (state) => bySet[states.fields[state * 5 + 4]!]!);
  };

  return {
    size: states.size, expanded, shanten: oldIds.map((state) => shanten.data[state]!), rootIds: Int32Array.from(roots, (root) => renumbered[root]!),
    isMenzen: eachOf(({ isMenzen }) => Number(isMenzen)), meldCounts: eachOf(({ melds: { length } }) => length),
    callCounts: eachOf(({ melds: list }) => list.filter(({ type }) => type !== "ankan").length),
    drawFrom: drawEnds, draws: drawData, callFrom: callEnds, calls: callData,
    waitFrom: waitEnds, waits: waits.data.slice(0, waits.size), waitPoints: Float64Array.from(waitPoints),
    choiceCount, choiceMelds: keptMelds, optionFrom: keptFrom, options: keptOptions,
    handOf: (state) => {
      const meldSet = load(states, oldIds[state]!);
      return { concealed: concealed.slice(), melds: melds.sets[meldSet]! };
    },
    improvingIn: (state, into) => {
      const meldSet = load(states, oldIds[state]!);
      into.fill(0);
      fillImproving(shanten.data[oldIds[state]!]!, melds.sets[meldSet]!, into);
    },
  };
}

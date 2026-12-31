import type { Hand, TileFace, TileKind, YakuId } from "@contract";
import { FAR_AIMS, FAR_VALUE } from "./constants";
import type { Sight } from "./sight";
import { KIND_COUNT, countDora, countKinds, isDragon, isHonor, isMenzen, isYaochu, kindOf, tilesOf } from "./tiles";
import type { Forecast } from "./types";

/** 面子と雀頭に使ってよい牌。順子は一番小さい牌で表す */
type Rule = { run: (kind: TileKind) => boolean; triplet: (kind: TileKind) => boolean; head: (kind: TileKind) => boolean; /** 同じ順子を二つずつ作る */ isPaired?: boolean };
type Block = { type: "run" | "triplet" | "head"; kind: TileKind };
/** 役の形。blocksを必ず含み、残りをruleで作る */
type Pattern = { rule: Rule; blocks: readonly Block[]; heads: number; /** 色ごとの、先に使う枚数。なければnull */ fixed: (number[] | null)[]; ids: number[] };

const SETS = 4;
const RANKS = [0, 1, 2, 3, 4, 5, 6, 7, 8] as const;
const RUN_STARTS = [0, 1, 2, 3, 4, 5, 6] as const;
const NUMBER_SUITS = [0, 1, 2] as const;
const DRAGONS = [31, 32, 33] as const;
const WINDS = [27, 28, 29, 30] as const;
const GREENS: ReadonlySet<TileKind> = new Set([19, 20, 21, 23, 25, 32]);
const CHUUREN_COUNTS = [3, 1, 1, 1, 1, 1, 1, 1, 3];

const always = () => true;
const never = () => false;
const using = (isUsable: (kind: TileKind) => boolean): Rule =>
  ({ run: (kind) => [0, 1, 2].every((offset) => isUsable(kind + offset)), triplet: isUsable, head: isUsable });
const isEdgeRun = (kind: TileKind) => kind % 9 === 0 || kind % 9 === 6;
const isTerminal = (kind: TileKind) => isYaochu(kind) && !isHonor(kind);
const isSimple = (kind: TileKind) => !isYaochu(kind);

const run = (kind: TileKind): Block => ({ type: "run", kind });
const triplet = (kind: TileKind): Block => ({ type: "triplet", kind });
const head = (kind: TileKind): Block => ({ type: "head", kind });

const ANY: Rule = { run: always, triplet: always, head: always };
const TRIPLETS: Rule = { run: never, triplet: always, head: always };

const variants = new Map<Rule, Map<string, number>>();
let variantCount = 0;
function patternOf(rule: Rule, blocks: readonly Block[] = []): Pattern {
  const fixed = [0, 1, 2, 3].map((suit) => {
    const own = blocks.filter(({ kind }) => Math.floor(kind / 9) === suit);
    if (own.length === 0) return null;
    const used = new Array<number>(9).fill(0);
    for (const { type, kind } of own) {
      if (type === "run") for (const offset of [0, 1, 2]) used[(kind % 9) + offset]!++;
      else used[kind % 9]! += type === "head" ? 2 : 3;
    }
    return used;
  });
  const known = variants.get(rule) ?? new Map<string, number>();
  variants.set(rule, known);
  const ids = fixed.map((used) => {
    const key = used?.join("") ?? "";
    if (!known.has(key)) known.set(key, variantCount++);
    return known.get(key)!;
  });
  return { rule, blocks, heads: blocks.filter(({ type }) => type === "head").length, fixed, ids };
}

const runsOf = (...starts: TileKind[]) => patternOf(ANY, starts.map(run));
const tripletsOf = (...kinds: TileKind[]) => patternOf(ANY, kinds.map(triplet));
const pairedWith = (kinds: readonly TileKind[]) => kinds.map((pair) => patternOf(ANY, kinds.map((kind) => (kind === pair ? head(kind) : triplet(kind)))));
const ALL_RUNS = NUMBER_SUITS.flatMap((suit) => RUN_STARTS.map((rank) => suit * 9 + rank));
const PATTERNS = {
  any: patternOf(ANY),
  triplets: patternOf(TRIPLETS),
  simples: patternOf(using(isSimple)),
  greens: patternOf(using((kind) => GREENS.has(kind))),
  honors: patternOf(using(isHonor)),
  edges: patternOf({ run: isEdgeRun, triplet: isYaochu, head: isYaochu }),
  terminals: patternOf({ run: isEdgeRun, triplet: isTerminal, head: isTerminal }),
  yaochuTriplets: patternOf(using(isYaochu)),
  terminalTriplets: patternOf(using(isTerminal)),
  twins: patternOf({ run: always, triplet: never, head: always, isPaired: true }),
  pure: NUMBER_SUITS.map((suit) => patternOf(using((kind) => Math.floor(kind / 9) === suit))),
  mixed: NUMBER_SUITS.map((suit) => patternOf(using((kind) => isHonor(kind) || Math.floor(kind / 9) === suit))),
  sameRuns: ALL_RUNS.map((kind) => runsOf(kind, kind)),
  straights: [0, 9, 18].map((start) => runsOf(start, start + 3, start + 6)),
  threeColorRuns: RUN_STARTS.map((rank) => runsOf(rank, rank + 9, rank + 18)),
  threeColorTriplets: RANKS.map((rank) => tripletsOf(rank, rank + 9, rank + 18)),
  tripletsAndRun: ALL_RUNS.map((kind) => patternOf(TRIPLETS, [run(kind)])),
  dragons: DRAGONS.map((kind) => tripletsOf(kind)),
  winds: WINDS.map((kind) => tripletsOf(kind)),
  smallDragons: pairedWith(DRAGONS), bigDragons: tripletsOf(...DRAGONS),
  smallWinds: pairedWith(WINDS), bigWinds: tripletsOf(...WINDS),
};
/** 場風と自風で変わる、ピンフの雀頭の決まり */
const PINFU = WINDS.map((seat) => [27, 28].map((round) =>
  patternOf({ run: always, triplet: never, head: (kind) => !isDragon(kind) && kind !== seat && kind !== round })));

type Counted = { counts: number[]; codes: number[]; melds: { type: "run" | "triplet"; kind: TileKind }[]; isMenzen: boolean };
function countedOf(hand: Hand): Counted {
  const counts = countKinds(hand.concealed);
  const codes = [0, 0, 0, 0];
  counts.forEach((count, kind) => { codes[Math.floor(kind / 9)] = codes[Math.floor(kind / 9)]! * 5 + count; });
  return {
    counts, codes, isMenzen: isMenzen(hand),
    melds: hand.melds.map(({ type, tiles }) => ({ type: type === "chi" ? "run" : "triplet", kind: Math.min(...tiles.map(kindOf)) })),
  };
}

type Weights = { all: number; yaku: [YakuId, number][] };
type Seat = { seat: TileKind; round: TileKind };

/**
 * 手から届く完成形をすべて数え、役ごとに重みを足す。一つの完成形の重みは、足りない牌を見えていない枚数から選ぶ組み合わせに、
 * 一枚につきreachを掛けたもの。足りない枚数が少なく、欲しい牌が多く残っているほど重い。
 */
function createWeigher({ unseen }: Pick<Sight, "unseen">, { seat, round }: Seat, reach: number) {
  const tables = [0, 1, 2, 3].map(() => new Map<number, Float64Array[]>());
  const reached = [1, reach, reach ** 2, reach ** 3, reach ** 4];

  function weightOf(kind: TileKind, held: number, used: number): number {
    const missing = used - held;
    if (missing <= 0) return 1;
    const left = unseen[kind]!;
    if (missing > left) return 0;
    const ways = missing === 1 ? left : missing === 2 ? (left * (left - 1)) / 2 : missing === 3 ? (left * (left - 1) * (left - 2)) / 6 : 1;
    return ways * reached[missing]!;
  }

  /** 一色で作れる面子の数(雀頭があれば+5)ごとの重み */
  function tableOf({ counts, codes }: Counted, { rule, fixed, ids }: Pattern, suit: number): Float64Array {
    const code = codes[suit]!;
    let known = tables[suit]!.get(code);
    if (!known) tables[suit]!.set(code, (known = []));
    return (known[ids[suit]!] ??= countSuit(counts, fixed[suit]!, suit * 9, suit === 3 ? 7 : 9, rule));
  }

  /** 途中の状態は (前の牌から始まる順子の数 × 3 + 二つ前の数) × 10 + 面子の数(雀頭があれば+5) */
  function countSuit(counts: readonly number[], fixed: readonly number[] | null, start: number, length: number, rule: Rule): Float64Array {
    let states = new Float64Array(90);
    let next = new Float64Array(90);
    const weights = [0, 0, 0, 0, 0];
    const step = rule.isPaired ? 2 : 1;
    states[0] = 1;
    for (let rank = 0; rank < length; rank++) {
      const kind = start + rank;
      const base = fixed ? fixed[rank]! : 0;
      for (let used = 0; used <= 4; used++) weights[used] = weightOf(kind, counts[kind]!, used);
      const maxRuns = length === 9 && rank < 7 && rule.run(kind) ? 2 : 0;
      const canTriplet = rule.triplet(kind);
      const canHead = rule.head(kind);
      next.fill(0);
      for (let state = 0; state < 90; state++) {
        const weight = states[state]!;
        if (weight === 0) continue;
        const runs = (state / 10) | 0;
        const made = state - runs * 10;
        const last = (runs / 3) | 0;
        const open = SETS - (made % 5);
        const before = base + runs - last * 2;
        for (let begun = 0; begun <= maxRuns && begun <= open; begun += step) {
          const used = before + begun;
          if (used > 4) break;
          const at = (begun * 3 + last) * 10 + made + begun;
          next[at]! += weight * weights[used]!;
          if (used > 2) continue;
          if (canHead && made < 5) next[at + 5]! += weight * weights[used + 2]!;
          if (canTriplet && used < 2 && begun < open) next[at + 1]! += weight * weights[used + 3]!;
        }
      }
      [states, next] = [next, states];
    }
    return states.slice(0, 10);
  }

  /** 鳴いた面子がblocksにあれば使い、なければruleに合うかを見る */
  function withMelds(pattern: Pattern, melds: Counted["melds"]): Pattern | null {
    const rest = [...pattern.blocks];
    for (const { type, kind } of melds) {
      const at = rest.findIndex((block) => block.type === type && block.kind === kind);
      if (at >= 0) rest.splice(at, 1);
      else if (!pattern.rule[type](kind)) return null;
    }
    return rest.length === pattern.blocks.length ? pattern : patternOf(pattern.rule, rest);
  }

  function standard(hand: Counted, whole: Pattern): number {
    const pattern = hand.melds.length > 0 ? withMelds(whole, hand.melds) : whole;
    if (!pattern) return 0;
    const { blocks, heads } = pattern;
    const needed = SETS - hand.melds.length - (blocks.length - heads);
    if (needed < 0) return 0;
    const low = merge(tableOf(hand, pattern, 0), tableOf(hand, pattern, 1));
    const high = merge(tableOf(hand, pattern, 2), tableOf(hand, pattern, 3));
    let total = 0;
    for (let sets = 0; sets <= needed; sets++) {
      total += heads > 0 ? low[sets]! * high[needed - sets]! : low[sets + 5]! * high[needed - sets]! + low[sets]! * high[needed - sets + 5]!;
    }
    return total;
  }

  function pairs({ counts, melds }: Counted, isUsable: (kind: TileKind) => boolean): number {
    if (melds.length > 0) return 0;
    const chosen = [1, 0, 0, 0, 0, 0, 0, 0];
    for (let kind = 0; kind < KIND_COUNT; kind++) {
      if (!isUsable(kind)) continue;
      const weight = weightOf(kind, counts[kind]!, 2);
      for (let n = 7; n > 0; n--) chosen[n]! += chosen[n - 1]! * weight;
    }
    return chosen[7]!;
  }

  function orphans({ counts, melds }: Counted): number {
    if (melds.length > 0) return 0;
    let [single, paired] = [1, 0];
    for (let kind = 0; kind < KIND_COUNT; kind++) {
      if (!isYaochu(kind)) continue;
      const one = weightOf(kind, counts[kind]!, 1);
      [single, paired] = [single * one, paired * one + single * weightOf(kind, counts[kind]!, 2)];
    }
    return paired;
  }

  function nineGates({ counts, melds }: Counted): number {
    if (melds.length > 0) return 0;
    return sum(NUMBER_SUITS, (suit) => sum(RANKS, (extra) => RANKS.reduce<number>((product, rank) =>
      product * weightOf(suit * 9 + rank, counts[suit * 9 + rank]!, CHUUREN_COUNTS[rank]! + (rank === extra ? 1 : 0)), 1)));
  }

  function weigh(hand: Counted): Weights {
    const of = (pattern: Pattern) => standard(hand, pattern);
    const anyOf = (patterns: readonly Pattern[]) => sum(patterns, of);
    const [honors, terminals, triplets] = [of(PATTERNS.honors), of(PATTERNS.terminals), of(PATTERNS.triplets)];
    const [yaochuTriplets, terminalTriplets] = [of(PATTERNS.yaochuTriplets), of(PATTERNS.terminalTriplets)];
    const pure = anyOf(PATTERNS.pure);
    const chiitoitsu = pairs(hand, always);
    const kokushi = orphans(hand);
    const { isMenzen, melds } = hand;
    return {
      all: of(PATTERNS.any) + chiitoitsu + kokushi,
      yaku: [
        ["pinfu", melds.length === 0 ? of(PINFU[seat - 27]![round - 27]!) : 0],
        ["tanyao", of(PATTERNS.simples) + pairs(hand, isSimple)],
        ["iipeikou", isMenzen ? anyOf(PATTERNS.sameRuns) : 0],
        ["yakuhaiSeat", of(PATTERNS.winds[seat - 27]!)],
        ["yakuhaiRound", of(PATTERNS.winds[round - 27]!)],
        ["yakuhaiHaku", of(PATTERNS.dragons[0]!)],
        ["yakuhaiHatsu", of(PATTERNS.dragons[1]!)],
        ["yakuhaiChun", of(PATTERNS.dragons[2]!)],
        ["chanta", of(PATTERNS.edges) - terminals - yaochuTriplets + terminalTriplets],
        ["junchan", terminals - terminalTriplets],
        ["ittsuu", anyOf(PATTERNS.straights)],
        ["sanshokuDoujun", anyOf(PATTERNS.threeColorRuns)],
        ["sanshokuDoukou", anyOf(PATTERNS.threeColorTriplets)],
        ["toitoi", triplets],
        ["sanankou", melds.length === 0 ? anyOf(PATTERNS.tripletsAndRun) + triplets
          : melds.length === 1 ? standard({ ...hand, melds: [{ type: "triplet", kind: 0 }] }, PATTERNS.triplets) : 0],
        ["shousangen", anyOf(PATTERNS.smallDragons)],
        ["honroutou", yaochuTriplets - terminalTriplets - honors + pairs(hand, isYaochu)],
        ["chiitoitsu", chiitoitsu],
        ["honitsu", anyOf(PATTERNS.mixed) - pure - honors * 3 + sum(PATTERNS.mixed, ({ rule }) => pairs(hand, rule.head))],
        ["chinitsu", pure + sum(PATTERNS.pure, ({ rule }) => pairs(hand, rule.head))],
        ["ryanpeikou", isMenzen ? of(PATTERNS.twins) : 0],
        ["daisangen", of(PATTERNS.bigDragons)],
        ["suuankou", isMenzen ? triplets : 0],
        ["tsuuiisou", honors + pairs(hand, isHonor)],
        ["ryuuiisou", of(PATTERNS.greens)],
        ["chinroutou", terminalTriplets],
        ["kokushi", kokushi],
        ["daisuushi", of(PATTERNS.bigWinds)],
        ["shousuushi", anyOf(PATTERNS.smallWinds)],
        ["chuuren", nineGates(hand)],
      ],
    };
  }

  return { weigh };
}

function merge(a: Float64Array, b: Float64Array): number[] {
  const merged = [0, 0, 0, 0, 0, 0, 0, 0, 0, 0];
  for (let m = 0; m <= SETS; m++) {
    const [plain, headed] = [a[m]!, a[m + 5]!];
    if (plain === 0 && headed === 0) continue;
    for (let n = 0; m + n <= SETS; n++) {
      merged[m + n]! += plain * b[n]!;
      merged[m + n + 5]! += headed * b[n]! + plain * b[n + 5]!;
    }
  }
  return merged;
}

function sum<T>(items: readonly T[], of: (item: T) => number): number {
  let total = 0;
  for (const item of items) total += of(item);
  return total;
}

const YAKUHAI = ["yakuhaiSeat", "yakuhaiRound", "yakuhaiHaku", "yakuhaiHatsu", "yakuhaiChun"] as const satisfies YakuId[];
/** [門前, 鳴き]の翻数。0は鳴くと付かない役。書いていない役は役満 */
export const HAN: Partial<Record<YakuId, readonly [closed: number, open: number]>> = {
  pinfu: [1, 0], tanyao: [1, 1], iipeikou: [1, 0], yakuhaiSeat: [1, 1], yakuhaiRound: [1, 1], yakuhaiHaku: [1, 1], yakuhaiHatsu: [1, 1], yakuhaiChun: [1, 1],
  chanta: [2, 1], junchan: [3, 2], ittsuu: [2, 1], sanshokuDoujun: [2, 1], sanshokuDoukou: [2, 2], toitoi: [2, 2], sanankou: [2, 2],
  shousangen: [2, 2], honroutou: [2, 2], chiitoitsu: [2, 0], honitsu: [3, 2], chinitsu: [6, 5], ryanpeikou: [3, 0],
};
const YAKUMAN_HAN = 13;
const RUN_YAKU: readonly YakuId[] = ["pinfu", "iipeikou", "ittsuu", "sanshokuDoujun", "chanta", "junchan", "ryanpeikou"];
const TRIPLET_YAKU: readonly YakuId[] = [...YAKUHAI, "toitoi", "sanankou", "sanshokuDoukou", "shousangen"];
/** 同じ手には付かないか、めったに付かない役の組 */
const APART: Partial<Record<YakuId, readonly YakuId[]>> = {
  pinfu: [...TRIPLET_YAKU, "chiitoitsu", "honroutou"],
  toitoi: [...RUN_YAKU, "chiitoitsu"],
  chiitoitsu: [...RUN_YAKU, ...TRIPLET_YAKU],
  tanyao: [...YAKUHAI, "chanta", "junchan", "honitsu", "ittsuu", "honroutou", "shousangen"],
  honitsu: ["sanshokuDoujun", "sanshokuDoukou", "junchan", "chinitsu"],
  chinitsu: [...YAKUHAI, "sanshokuDoujun", "sanshokuDoukou", "chanta", "honroutou", "shousangen"],
  ittsuu: ["sanshokuDoujun", "sanshokuDoukou", "chanta", "junchan", "sanankou", "iipeikou", "ryanpeikou"],
  junchan: [...YAKUHAI, "chanta", "honroutou", "shousangen"],
  honroutou: [...RUN_YAKU],
  ryanpeikou: [...TRIPLET_YAKU, "iipeikou"],
};
const isApart = (a: YakuId, b: YakuId) => a === b || (APART[a]?.includes(b) ?? false) || (APART[b]?.includes(a) ?? false);

/** その役の手に残せる牌。ドラを数えるときに使う */
function usableIn(id: YakuId, tiles: readonly TileFace[]): (kind: TileKind) => boolean {
  if (id === "tanyao") return isSimple;
  if (id !== "honitsu" && id !== "chinitsu") return always;
  const sizes = NUMBER_SUITS.map((suit) => tiles.filter((tile) => Math.floor(kindOf(tile) / 9) === suit).length);
  return PATTERNS[id === "honitsu" ? "mixed" : "pure"][sizes.indexOf(Math.max(...sizes))]!.rule.head;
}

type FarAimsInput = {
  hand: Hand;
  /** 局が続く見込みまで入れた、残りのツモの回数 */
  turns: number;
  /** 役を問わない期待点数。役ごとの点数は、これとの比で出す */
  points: number;
  pointsAt: (han: number, fu: number, isClosed: boolean) => number;
};

export function createFarAims(sight: Sight) {
  const { view, unseenTotal } = sight;
  const seat: Seat = { seat: 27 + ((view.me - view.dealer + 4) % 4), round: 27 + view.roundWind };
  const weighers = new Map<number, ReturnType<typeof createWeigher>>();

  function sharesOf(hand: Counted, turns: number): [YakuId, number][] {
    const reach = (FAR_AIMS.reach * turns) / unseenTotal;
    const weigher = weighers.get(reach) ?? createWeigher(sight, seat, reach);
    weighers.set(reach, weigher);
    const { all, yaku } = weigher.weigh(hand);
    if (all === 0) return [];
    const shares = yaku.map(([id, weight]): [YakuId, number] => {
      const raw = Math.min(1, Math.max(0, weight / all));
      return [id, raw === 0 ? 0 : 1 / (1 + ((1 - raw) / raw) * Math.exp(-(FAR_AIMS.odds[id] ?? 0)))];
    });
    if (hand.isMenzen) return shares;
    // 鳴いた手は役がなければアガれないので、どれかの役が付く手の中での割合にする。
    const some = 1 - noneOf(shares);
    return some === 0 ? [] : shares.map(([id, share]) => [id, Math.min(1, share / some)]);
  }

  return function farAimsOf({ hand, turns, points, pointsAt }: FarAimsInput): Forecast["aims"] {
    const counted = countedOf(hand);
    const shares = sharesOf(counted, turns);
    const tiles = tilesOf(hand);
    const { coming, othersWeight, called } = FAR_VALUE;
    const calledIn = (id: YakuId) => (counted.isMenzen ? called[id] ?? 0 : 1);
    const hanOf = (id: YakuId, isOpen: boolean) => HAN[id]?.[isOpen ? 1 : 0] ?? 0;
    const doraIn = (isUsable: (kind: TileKind) => boolean) => countDora(tiles.filter((tile) => isUsable(kindOf(tile))), view.doraIndicators);

    function valueAt(han: number, openChance: number, others: (isOpen: boolean) => number, fu = 30): number {
      const at = (isOpen: boolean) => pointsAt(han + (isOpen ? coming.open : coming.closed) + others(isOpen), fu, !isOpen);
      return (openChance < 1 ? (1 - openChance) * at(false) : 0) + (openChance > 0 ? openChance * at(true) : 0);
    }
    function valueOf(id: YakuId): number {
      if (!HAN[id]) return pointsAt(YAKUMAN_HAN, 30, false);
      const others = (isOpen: boolean) => hanOf(id, isOpen) + othersWeight * sum(shares, ([other, share]) => (isApart(id, other) ? 0 : share * hanOf(other, isOpen)));
      return valueAt(doraIn(usableIn(id, tiles)), calledIn(id), others, id === "chiitoitsu" ? 25 : 30);
    }
    const dora = doraIn(always);
    const someCalled = 1 - noneOf(shares.map(([id, share]) => [id, share * calledIn(id)]));
    const whole = valueAt(dora, someCalled, (isOpen) => sum(shares, ([id, share]) => share * hanOf(id, isOpen)));

    const listed = shares.filter(([, share]) => share > 0);
    const common = counted.isMenzen ? Math.max(1 - sum(listed, ([, share]) => share), noneOf(shares) ** FAR_AIMS.commonPower) : 0;
    return [
      // その役のアガリだけで全体の平均を超えることはない。
      ...listed.map(([id, share]) => ({ id, share, points: points * Math.min(valueOf(id) / whole, 1 / share) })),
      ...(common > 0 ? [{ id: "commonOnly" as const, share: common, points: (points * valueAt(dora, 0, () => 0)) / whole }] : []),
    ];
  };
}

const noneOf = (shares: readonly [YakuId, number][]) => shares.reduce((none, [, share]) => none * (1 - share), 1);

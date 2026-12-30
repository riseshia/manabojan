import type { TileKind, WinContext, WinValue, YakuId } from "../contract/types.ts";
import type { Group, Reading, StandardReading } from "./reading.ts";
import { CHUN, HAKU, HATSU, isDragon, isHonor, isTerminal, isWind, isYaochu } from "./tiles.ts";

type Yaku = WinValue["yaku"][number];
export type WinShape = {
  reading: Reading;
  isMenzen: boolean;
  hasMelds: boolean;
  kinds: TileKind[]; // 화료패와 후로를 포함한 모든 패
  concealedCounts: number[]; // 화료패를 포함하고 후로를 뺀 장수
  winKind: TileKind;
};

const GREEN_KINDS: ReadonlySet<TileKind> = new Set([19, 20, 21, 23, 25, HATSU]);
const CHUUREN_COUNTS = [3, 1, 1, 1, 1, 1, 1, 1, 3];

function isTripletLike(group: Group): boolean {
  return group.type !== "run";
}

function yakumanChuuren({ concealedCounts, hasMelds, winKind }: WinShape): YakuId | null {
  if (hasMelds || isHonor(winKind)) return null;
  const start = winKind - (winKind % 9);
  const counts = concealedCounts.slice(start, start + 9);
  if (counts.reduce((sum, count) => sum + count, 0) !== 14) return null;
  if (counts.some((count, i) => count < CHUUREN_COUNTS[i]!)) return null;
  const rank = winKind - start;
  return counts[rank] === CHUUREN_COUNTS[rank]! + 1 ? "chuuren9" : "chuuren";
}

function yakumanOfGroups({ groups, pair, wait }: StandardReading): YakuId[] {
  const ids: YakuId[] = [];
  const triplets = groups.filter(isTripletLike);
  if (triplets.filter((group) => isDragon(group.kind)).length === 3) ids.push("daisangen");
  if (triplets.filter((group) => group.isConcealed).length === 4) {
    ids.push(wait === "tanki" ? "suuankouTanki" : "suuankou");
  }
  const winds = triplets.filter((group) => isWind(group.kind)).length;
  if (winds === 4) ids.push("daisuushi");
  if (winds === 3 && isWind(pair)) ids.push("shousuushi");
  if (groups.filter((group) => group.type === "quad").length === 4) ids.push("suukantsu");
  return ids;
}

export function yakumanOf(shape: WinShape, ctx: WinContext): Yaku[] {
  const { reading, kinds } = shape;
  const ids: YakuId[] = [];
  if (ctx.firstTurn && ctx.method === "tsumo") ids.push(ctx.seatWind === 0 ? "tenhou" : "chiihou");
  if (reading.form === "kokushi") {
    ids.push(reading.isThirteenWait ? "kokushi13" : "kokushi");
  } else {
    if (kinds.every(isHonor)) ids.push("tsuuiisou");
    if (kinds.every((kind) => GREEN_KINDS.has(kind))) ids.push("ryuuiisou");
    if (kinds.every(isTerminal)) ids.push("chinroutou");
  }
  if (reading.form === "standard") {
    ids.push(...yakumanOfGroups(reading));
    const chuuren = yakumanChuuren(shape);
    if (chuuren) ids.push(chuuren);
  }
  return ids.map((id) => ({ id, han: 0 }));
}

function situationalYaku({ isMenzen }: WinShape, ctx: WinContext): Yaku[] {
  const yaku: Yaku[] = [];
  const isTsumo = ctx.method === "tsumo";
  const isRinshan = isTsumo && ctx.rinshan;
  if (ctx.riichi === "riichi") yaku.push({ id: "riichi", han: 1 });
  if (ctx.riichi === "double") yaku.push({ id: "doubleRiichi", han: 2 });
  if (ctx.riichi !== "none" && ctx.ippatsu && !isRinshan) yaku.push({ id: "ippatsu", han: 1 });
  if (isTsumo && isMenzen) yaku.push({ id: "menzenTsumo", han: 1 });
  if (isRinshan) yaku.push({ id: "rinshan", han: 1 });
  if (!isTsumo && ctx.chankan) yaku.push({ id: "chankan", han: 1 });
  if (isTsumo && ctx.lastTile && !isRinshan) yaku.push({ id: "haitei", han: 1 });
  if (!isTsumo && ctx.lastTile) yaku.push({ id: "houtei", han: 1 });
  return yaku;
}

function tileYaku({ kinds, isMenzen }: WinShape): Yaku[] {
  const yaku: Yaku[] = [];
  if (!kinds.some(isYaochu)) yaku.push({ id: "tanyao", han: 1 });
  if (kinds.every(isYaochu)) yaku.push({ id: "honroutou", han: 2 });
  const suits = new Set(kinds.filter((kind) => !isHonor(kind)).map((kind) => Math.floor(kind / 9)));
  if (suits.size === 1) {
    if (kinds.some(isHonor)) yaku.push({ id: "honitsu", han: isMenzen ? 3 : 2 });
    else yaku.push({ id: "chinitsu", han: isMenzen ? 6 : 5 });
  }
  return yaku;
}

function identicalRunPairs(runs: Group[]): number {
  const counts = new Map<TileKind, number>();
  for (const { kind } of runs) counts.set(kind, (counts.get(kind) ?? 0) + 1);
  return [...counts.values()].reduce((sum, count) => sum + Math.floor(count / 2), 0);
}

function hasAllSuits(groups: Group[]): boolean {
  const kinds = new Set(groups.map((group) => group.kind).filter((kind) => !isHonor(kind)));
  return [...kinds].some((kind) => kind < 9 && kinds.has(kind + 9) && kinds.has(kind + 18));
}

function hasStraight(runs: Group[]): boolean {
  const kinds = new Set(runs.map((run) => run.kind));
  return [0, 9, 18].some((start) => kinds.has(start) && kinds.has(start + 3) && kinds.has(start + 6));
}

function groupHasYaochu({ type, kind }: Group): boolean {
  return type === "run" ? isTerminal(kind) || isTerminal(kind + 2) : isYaochu(kind);
}

function yakuhai(triplets: Group[], ctx: WinContext): Yaku[] {
  const candidates: [YakuId, TileKind][] = [
    ["yakuhaiSeat", 27 + ctx.seatWind],
    ["yakuhaiRound", 27 + ctx.roundWind],
    ["yakuhaiHaku", HAKU],
    ["yakuhaiHatsu", HATSU],
    ["yakuhaiChun", CHUN],
  ];
  return candidates
    .filter(([, kind]) => triplets.some((group) => group.kind === kind))
    .map(([id]) => ({ id, han: 1 }));
}

export function pairFu(pair: TileKind, ctx: WinContext): number {
  const windFu = (pair === 27 + ctx.seatWind ? 2 : 0) + (pair === 27 + ctx.roundWind ? 2 : 0);
  return isDragon(pair) ? 2 : windFu;
}

export function isPinfu({ reading, hasMelds }: WinShape, ctx: WinContext): boolean {
  return (
    reading.form === "standard" &&
    !hasMelds &&
    reading.wait === "ryanmen" &&
    reading.groups.every((group) => group.type === "run") &&
    pairFu(reading.pair, ctx) === 0
  );
}

function groupYaku(reading: StandardReading, shape: WinShape, ctx: WinContext): Yaku[] {
  const { groups, pair } = reading;
  const { isMenzen, kinds } = shape;
  const closedHan = (han: number) => (isMenzen ? han : han - 1);
  const runs = groups.filter((group) => group.type === "run");
  const triplets = groups.filter(isTripletLike);

  const yaku = yakuhai(triplets, ctx);
  if (isPinfu(shape, ctx)) yaku.push({ id: "pinfu", han: 1 });
  if (isMenzen) {
    const runPairs = identicalRunPairs(runs);
    if (runPairs === 1) yaku.push({ id: "iipeikou", han: 1 });
    if (runPairs === 2) yaku.push({ id: "ryanpeikou", han: 3 });
  }
  if (runs.length > 0 && isYaochu(pair) && groups.every(groupHasYaochu)) {
    if (kinds.some(isHonor)) yaku.push({ id: "chanta", han: closedHan(2) });
    else yaku.push({ id: "junchan", han: closedHan(3) });
  }
  if (hasStraight(runs)) yaku.push({ id: "ittsuu", han: closedHan(2) });
  if (hasAllSuits(runs)) yaku.push({ id: "sanshokuDoujun", han: closedHan(2) });
  if (hasAllSuits(triplets)) yaku.push({ id: "sanshokuDoukou", han: 2 });
  if (triplets.filter((group) => group.type === "quad").length === 3) yaku.push({ id: "sankantsu", han: 2 });
  if (triplets.length === 4) yaku.push({ id: "toitoi", han: 2 });
  if (triplets.filter((group) => group.isConcealed).length === 3) yaku.push({ id: "sanankou", han: 2 });
  if (triplets.filter((group) => isDragon(group.kind)).length === 2 && isDragon(pair)) {
    yaku.push({ id: "shousangen", han: 2 });
  }
  return yaku;
}

export function yakuOf(shape: WinShape, ctx: WinContext): Yaku[] {
  const yaku = [...situationalYaku(shape, ctx), ...tileYaku(shape)];
  if (shape.reading.form === "chiitoi") yaku.push({ id: "chiitoitsu", han: 2 });
  if (shape.reading.form === "standard") yaku.push(...groupYaku(shape.reading, shape, ctx));
  return yaku;
}

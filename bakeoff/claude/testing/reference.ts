import { createRequire } from "node:module";
import type { Hand, Meld, TileFace, TileKind, WinContext, WinValue, YakuId } from "../../contract/types.ts";
import { core } from "../index.ts";
import { FULL_SET, isMenzen, kindOf, removeTiles, sortTiles } from "../tiles.ts";
import { type Random, pick, randomInt, shuffle } from "./random.ts";

type Shoupai = { _zimo: string | null };
type ReferenceWin = {
  hupai?: { name: string; fanshu: number | string }[];
  fu?: number;
  fanshu?: number;
  damanguan?: number;
  defen: number;
};
type Majiang = {
  rule(param?: Record<string, unknown>): Record<string, unknown>;
  Shoupai: { fromString(text: string): Shoupai };
  Util: {
    xiangting(shoupai: Shoupai): number;
    xiangting_yiban(shoupai: Shoupai): number;
    xiangting_qidui(shoupai: Shoupai): number;
    xiangting_guoshi(shoupai: Shoupai): number;
    tingpai(shoupai: Shoupai): string[];
    hule(shoupai: Shoupai, ronTile: string | null, param: unknown): ReferenceWin | undefined;
    hule_param(param: Record<string, unknown>): unknown;
  };
};

// 타입 선언이 없는 패키지라 쓰는 부분만 여기서 적는다.
const Majiang = createRequire(import.meta.url)("@kobalab/majiang-core") as Majiang;

const YAKU_NAMES: Record<YakuId, string> = {
  riichi: "立直", doubleRiichi: "ダブル立直", ippatsu: "一発", menzenTsumo: "門前清自摸和", pinfu: "平和",
  tanyao: "断幺九", iipeikou: "一盃口", yakuhaiSeat: "自風", yakuhaiRound: "場風", yakuhaiHaku: "翻牌 白",
  yakuhaiHatsu: "翻牌 發", yakuhaiChun: "翻牌 中", rinshan: "嶺上開花", chankan: "槍槓", haitei: "海底摸月",
  houtei: "河底撈魚", chanta: "混全帯幺九", ittsuu: "一気通貫", sanshokuDoujun: "三色同順",
  sanshokuDoukou: "三色同刻", sankantsu: "三槓子", toitoi: "対々和", sanankou: "三暗刻", shousangen: "小三元",
  honroutou: "混老頭", chiitoitsu: "七対子", junchan: "純全帯幺九", honitsu: "混一色", ryanpeikou: "二盃口",
  chinitsu: "清一色", tenhou: "天和", chiihou: "地和", daisangen: "大三元", suuankou: "四暗刻",
  suuankouTanki: "四暗刻単騎", tsuuiisou: "字一色", ryuuiisou: "緑一色", chinroutou: "清老頭",
  kokushi: "国士無双", kokushi13: "国士無双十三面", daisuushi: "大四喜", shousuushi: "小四喜",
  suukantsu: "四槓子", chuuren: "九蓮宝燈", chuuren9: "純正九蓮宝燈",
};
const RULE = Majiang.rule({ ダブル役満あり: false });

function suitText(tiles: readonly TileFace[]): string {
  return tiles.map((tile) => tile[1]! + tile[0]!).join("");
}

function meldText({ type, tiles, calledTile }: Meld): string {
  const suit = tiles[0]![1]!;
  const ranks = (faces: readonly TileFace[]) => faces.map((tile) => tile[0]).join("");
  if (type === "ankan") return suit + ranks(tiles);
  if (type === "chi") {
    return suit + tiles.map((tile) => tile[0]! + (tile === calledTile ? "-" : "")).join("");
  }
  const others = removeTiles(tiles, [calledTile!]);
  if (type === "kakan") return `${suit}${ranks(others.slice(0, 2))}${calledTile![0]}-${others[2]![0]}`;
  return `${suit}${ranks(others)}${calledTile![0]}-`;
}

function toShoupai(hand: Hand, drawn?: TileFace): Shoupai {
  const melds = hand.melds.map((meld) => `,${meldText(meld)}`).join("");
  // 손패가 14장이면 마지막 패가 쯔모패로 읽힌다.
  return Majiang.Shoupai.fromString(suitText(hand.concealed) + (drawn ? suitText([drawn]) : "") + melds);
}

function finite(value: number): number | null {
  return Number.isFinite(value) ? value : null;
}

function tileText(tile: TileFace): string {
  return suitText([tile]);
}

type GroupPlan = { kind: TileKind; type: "run" | "triplet" | "quad" };

function randomGroup(random: Random, allowed: readonly TileKind[]): GroupPlan {
  const kind = pick(random, allowed);
  if (random() < 0.45 && kind < 27 && kind % 9 <= 6) return { kind, type: "run" };
  return { kind, type: random() < 0.3 ? "quad" : "triplet" };
}

function kindsOfGroup({ kind, type }: GroupPlan): TileKind[] {
  if (type === "run") return [kind, kind + 1, kind + 2];
  return new Array<TileKind>(type === "quad" ? 4 : 3).fill(kind);
}

/** 역만과 비싼 역이 충분히 나오도록 쓸 수 있는 패를 자주 좁힌다 */
function randomTheme(random: Random): TileKind[] {
  const all = Array.from({ length: 34 }, (_, kind) => kind);
  const suit = randomInt(random, 3);
  const themes: ((kind: TileKind) => boolean)[] = [
    () => true,
    () => true,
    (kind) => Math.floor(kind / 9) === suit,
    (kind) => Math.floor(kind / 9) === suit || kind >= 27,
    (kind) => kind >= 27 || kind % 9 === 0 || kind % 9 === 8,
    (kind) => kind < 27 && kind % 9 % 3 === 0,
    (kind) => kind >= 27,
    (kind) => [19, 20, 21, 23, 25, 32].includes(kind),
    (kind) => kind < 27 && [0, 6, 8].includes(kind % 9),
    (kind) => kind >= 27 || kind % 9 === suit,
  ];
  return all.filter(pick(random, themes));
}

type WinningHand = { hand: Hand; tile: TileFace };

function takeKinds(random: Random, pool: TileFace[], kinds: TileKind[]): TileFace[] | null {
  const taken: TileFace[] = [];
  for (const kind of kinds) {
    const candidates = pool.filter((tile) => kindOf(tile) === kind);
    if (candidates.length === 0) return null;
    const tile = pick(random, candidates);
    pool.splice(pool.indexOf(tile), 1);
    taken.push(tile);
  }
  return taken;
}

function randomSpecialKinds(random: Random): TileKind[] {
  const yaochu = [0, 8, 9, 17, 18, 26, 27, 28, 29, 30, 31, 32, 33];
  if (random() < 0.2) return [...yaochu, pick(random, yaochu)];
  if (random() < 0.3) {
    const start = pick(random, [0, 9, 18]);
    return [0, 0, 0, 1, 2, 3, 4, 5, 6, 7, 8, 8, 8, randomInt(random, 9)].map((rank) => start + rank);
  }
  return shuffle(random, randomTheme(random)).slice(0, 7).flatMap((kind) => [kind, kind]);
}

export function randomWin(random: Random): WinningHand {
  for (;;) {
    const pool: TileFace[] = [...FULL_SET];
    const melds: Meld[] = [];
    const concealed: TileFace[] = [];
    let isPossible = true;
    if (random() < 0.12) {
      const tiles = takeKinds(random, pool, randomSpecialKinds(random));
      isPossible = tiles?.length === 14;
      concealed.push(...(tiles ?? []));
    } else {
      const allowed = randomTheme(random);
      const openRate = pick(random, [0, 0, 0.4, 0.9]);
      for (let i = 0; i < 4 && isPossible; i++) {
        const group = randomGroup(random, allowed);
        const taken = takeKinds(random, pool, kindsOfGroup(group));
        if (!taken) isPossible = false;
        else if (group.type === "quad") {
          const type = random() < openRate ? pick(random, ["minkan", "kakan"] as const) : "ankan";
          melds.push(toMeld(random, type, taken));
        } else if (random() < openRate) melds.push(toMeld(random, group.type === "run" ? "chi" : "pon", taken));
        else concealed.push(...taken);
      }
      const pair = takeKinds(random, pool, new Array<TileKind>(2).fill(pick(random, allowed)));
      if (!pair) isPossible = false;
      concealed.push(...(pair ?? []));
    }
    if (!isPossible) continue;
    const tile = pick(random, concealed);
    return { hand: { concealed: sortTiles(removeTiles(concealed, [tile])), melds }, tile };
  }
}

function toMeld(random: Random, type: Meld["type"], tiles: TileFace[]): Meld {
  const sorted = sortTiles(tiles);
  if (type === "ankan") return { type, tiles: sorted, calledTile: null, from: null, seq: null };
  return { type, tiles: sorted, calledTile: pick(random, tiles), from: 0, seq: type === "kakan" ? 0 : null };
}

export function randomContext(random: Random, hand: Hand, tile: TileFace): WinContext {
  const rest = shuffle(random, removeTiles(FULL_SET, [...hand.concealed, tile, ...hand.melds.flatMap((m) => m.tiles)]));
  const kans = hand.melds.filter((meld) => meld.tiles.length === 4).length;
  const method = pick(random, ["tsumo", "ron"] as const);
  const riichi = isMenzen(hand) ? pick(random, ["none", "none", "riichi", "double"] as const) : "none";
  const isRinshan = method === "tsumo" && kans > 0 && random() < 0.3;
  const firstTurn = method === "tsumo" && hand.melds.length === 0 && riichi === "none" && random() < 0.05;
  return {
    method,
    seatWind: pick(random, [0, 1, 2, 3] as const),
    roundWind: pick(random, [0, 1] as const),
    riichi,
    ippatsu: riichi !== "none" && !isRinshan && random() < 0.3,
    rinshan: isRinshan,
    chankan: method === "ron" && random() < 0.05,
    lastTile: !isRinshan && !firstTurn && random() < 0.05,
    firstTurn,
    doraIndicators: rest.slice(0, kans + 1),
    uraIndicators: rest.slice(5, kans + 6),
  };
}

function winPoints({ points }: WinValue): number {
  if ("ron" in points) return points.ron;
  return points.fromDealer === null ? points.fromNonDealer * 3 : points.fromDealer + points.fromNonDealer * 2;
}

function yakuNames(value: WinValue, ctx: WinContext): string[] {
  const winds = ["東", "南", "西", "北"];
  return value.yaku
    .map(({ id, han }) => {
      const wind = id === "yakuhaiSeat" ? ctx.seatWind : id === "yakuhaiRound" ? ctx.roundWind : null;
      return `${YAKU_NAMES[id]}${wind === null ? "" : ` ${winds[wind]}`}:${value.yakuman > 0 ? "*" : han}`;
    })
    .concat(
      value.dora.dora > 0 ? [`ドラ:${value.dora.dora}`] : [],
      value.dora.red > 0 ? [`赤ドラ:${value.dora.red}`] : [],
      value.dora.ura > 0 ? [`裏ドラ:${value.dora.ura}`] : [],
    )
    .sort();
}

type Comparison = { isSame: boolean; yaku: string[]; detail: unknown };

export function compareWin(hand: Hand, tile: TileFace, ctx: WinContext): Comparison {
  const ours = core.evaluateWin(hand, tile, ctx);
  const isTsumo = ctx.method === "tsumo";
  const theirs = Majiang.Util.hule(
    toShoupai(hand, isTsumo ? tile : undefined),
    isTsumo ? null : `${tileText(tile)}-`,
    Majiang.Util.hule_param({
      rule: RULE,
      zhuangfeng: ctx.roundWind,
      menfeng: ctx.seatWind,
      lizhi: { none: 0, riichi: 1, double: 2 }[ctx.riichi],
      yifa: ctx.ippatsu,
      qianggang: ctx.chankan,
      lingshang: ctx.rinshan,
      haidi: ctx.lastTile ? (isTsumo ? 1 : 2) : 0,
      tianhu: ctx.firstTurn ? (ctx.seatWind === 0 ? 1 : 2) : 0,
      baopai: ctx.doraIndicators.map(tileText),
      fubaopai: ctx.riichi === "none" ? null : ctx.uraIndicators.map(tileText),
    }),
  );
  const detail = { hand, tile, ctx, ours, theirs };
  if (!ours.ok) return { isSame: ours.reason === "noYaku" && theirs !== undefined && !theirs.hupai, yaku: [], detail };
  const theirNames = (theirs?.hupai ?? []).map(({ name, fanshu }) => `${name}:${fanshu}`).sort();
  const isSame =
    winPoints(ours) === theirs?.defen &&
    ours.fu === (theirs.fu ?? 0) &&
    ours.han === (theirs.fanshu ?? 0) &&
    ours.yakuman === (theirs.damanguan ?? 0) &&
    yakuNames(ours, ctx).join() === theirNames.join();
  return { isSame, yaku: ours.yaku.map(({ id }) => id), detail };
}

/** 내역만으로 판, 부, 지불액을 다시 계산해 맞춘다. 제품 코드의 점수 함수는 쓰지 않는다. */
export function isConsistent(value: WinValue, ctx: WinContext): boolean {
  const han = value.yaku.reduce((sum, yaku) => sum + yaku.han, 0) + value.dora.dora + value.dora.red + value.dora.ura;
  const rawFu = value.fuItems.reduce((sum, { fu }) => sum + fu, 0);
  const fu = value.fuItems[0]?.id === "chiitoi" ? 25 : Math.ceil(rawFu / 10) * 10;
  if (value.han !== han || value.fu !== fu) return false;

  const byHan: [number, number, string][] = [
    [13, 8000, "yakuman"], [11, 6000, "sanbaiman"], [8, 4000, "baiman"], [6, 3000, "haneman"], [5, 2000, "mangan"],
  ];
  const row = byHan.find(([minimum]) => han >= minimum);
  const raw = fu * 4 * 2 ** han;
  let base = row ? row[1] : Math.min(raw, 2000);
  let limit = row ? row[2] : raw >= 2000 ? "mangan" : null;
  if (value.yakuman > 0) {
    base = value.yakuman * 8000;
    limit = "yakuman";
  }
  const up = (points: number) => Math.ceil(points / 100) * 100;
  const isDealer = ctx.seatWind === 0;
  const points =
    ctx.method === "ron"
      ? { ron: up(base * (isDealer ? 6 : 4)) }
      : { fromDealer: isDealer ? null : up(base * 2), fromNonDealer: up(base * (isDealer ? 2 : 1)) };
  return value.limit === limit && JSON.stringify(value.points) === JSON.stringify(points);
}

/** 완성에 가까운 손도 나오도록 화료 손에서 몇 장을 바꾼다 */
export function randomHand(random: Random): Hand {
  if (random() < 0.4) {
    const suits = pick(random, [["m"], ["m", "z"], ["m", "p", "s", "z"], ["m", "p", "s", "z"]]);
    const melds = shuffle(random, FULL_SET.filter((tile) => suits.includes(tile[1]!)));
    return { concealed: sortTiles(melds.slice(0, pick(random, [13, 14]))), melds: [] };
  }
  const { hand, tile } = randomWin(random);
  const rest = shuffle(random, removeTiles(FULL_SET, [...hand.concealed, tile, ...hand.melds.flatMap((m) => m.tiles)]));
  const isFull = random() < 0.5;
  const kept = shuffle(random, isFull ? [...hand.concealed, tile] : hand.concealed);
  const swaps = Math.min(randomInt(random, 6), kept.length);
  return { concealed: sortTiles([...kept.slice(swaps), ...rest.slice(0, swaps)]), melds: hand.melds };
}

export function compareShanten(hand: Hand): boolean {
  const shoupai = toShoupai(hand);
  const { min, standard, chiitoi, kokushi } = core.shanten(hand);
  const isSame =
    min === Majiang.Util.xiangting(shoupai) &&
    standard === Majiang.Util.xiangting_yiban(shoupai) &&
    chiitoi === finite(Majiang.Util.xiangting_qidui(shoupai)) &&
    kokushi === finite(Majiang.Util.xiangting_guoshi(shoupai));
  if (!isSame || shoupai._zimo) return isSame;

  const own = [...hand.concealed, ...hand.melds.flatMap((m) => m.tiles)].map(kindOf);
  const improving = Majiang.Util.tingpai(shoupai).map((text) => kindOf(text[1]! + text[0]!));
  const available = improving.filter((kind) => own.filter((k) => k === kind).length < 4);
  const { tiles } = core.ukeire(hand, new Array<number>(34).fill(0));
  const isSameUkeire = tiles.map(({ kind }) => kind).join() === available.join();
  return isSameUkeire && (min > 0 || core.waits(hand).join() === improving.join());
}


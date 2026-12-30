import Majiang from "@kobalab/majiang-core";
import type { Hand, Meld, ShantenResult, TileFace, WinContext, WinValue, YakuId } from "../contract/types.ts";
import { sortFaces } from "./tiles.ts";

const RULE = Majiang.rule({ "ダブル役満あり": false });

const YAKU_BY_NAME: Record<string, YakuId> = {
  "立直": "riichi", "ダブル立直": "doubleRiichi", "一発": "ippatsu", "門前清自摸和": "menzenTsumo",
  "平和": "pinfu", "断幺九": "tanyao", "一盃口": "iipeikou", "場風 東": "yakuhaiRound", "場風 南": "yakuhaiRound",
  "自風 東": "yakuhaiSeat", "自風 南": "yakuhaiSeat", "自風 西": "yakuhaiSeat", "自風 北": "yakuhaiSeat",
  "翻牌 白": "yakuhaiHaku", "翻牌 發": "yakuhaiHatsu", "翻牌 中": "yakuhaiChun", "嶺上開花": "rinshan",
  "槍槓": "chankan", "海底摸月": "haitei", "河底撈魚": "houtei", "混全帯幺九": "chanta", "一気通貫": "ittsuu",
  "三色同順": "sanshokuDoujun", "三色同刻": "sanshokuDoukou", "三槓子": "sankantsu", "対々和": "toitoi",
  "三暗刻": "sanankou", "小三元": "shousangen", "混老頭": "honroutou", "七対子": "chiitoitsu",
  "純全帯幺九": "junchan", "混一色": "honitsu", "二盃口": "ryanpeikou", "清一色": "chinitsu", "天和": "tenhou",
  "地和": "chiihou", "大三元": "daisangen", "四暗刻": "suuankou", "四暗刻単騎": "suuankouTanki", "字一色": "tsuuiisou",
  "緑一色": "ryuuiisou", "清老頭": "chinroutou", "国士無双": "kokushi", "国士無双十三面": "kokushi13",
  "大四喜": "daisuushi", "小四喜": "shousuushi", "四槓子": "suukantsu", "九蓮宝燈": "chuuren", "純正九蓮宝燈": "chuuren9",
};
const DORA_NAMES: Record<string, "dora" | "red" | "ura"> = { "ドラ": "dora", "赤ドラ": "red", "裏ドラ": "ura" };

const toMajiangTile = (face: TileFace) => `${face[1]}${face[0]}`;

function meldNotation(meld: Meld): string {
  const suit = meld.tiles[0]![1]!;
  const digits = (faces: readonly TileFace[]) => faces.map((face) => face[0]).join("");
  // majiang-core는 깡의 적5를 마지막 자리(가깡에서 더한 패) 앞에 두어야 받아들인다.
  const tiles = [...meld.tiles];
  switch (meld.type) {
    case "ankan": return `${suit}${digits(tiles)}`;
    case "minkan": return `${suit}${digits(tiles)}-`;
    case "kakan": return `${suit}${digits(tiles.slice(0, 3))}-${digits(tiles.slice(3))}`;
    case "pon": return `${suit}${digits(tiles)}-`;
    case "chi": return `${suit}${digits(tiles)}`.replace(meld.calledTile![0]!, `${meld.calledTile![0]}-`);
  }
}

function toShoupai(hand: Hand, drawn: TileFace | null) {
  const concealed = [...sortFaces(hand.concealed), ...(drawn ? [drawn] : [])].map(toMajiangTile).join("");
  return Majiang.Shoupai.fromString([concealed, ...hand.melds.map(meldNotation)].join(","));
}

export function oracleShanten(hand: Hand): ShantenResult {
  const shoupai = toShoupai(hand, null);
  const standard = Majiang.Util.xiangting_yiban(shoupai);
  if (hand.melds.length > 0) return { min: standard, standard, chiitoi: null, kokushi: null };
  const chiitoi = Majiang.Util.xiangting_qidui(shoupai);
  const kokushi = Majiang.Util.xiangting_guoshi(shoupai);
  return { min: Math.min(standard, chiitoi, kokushi), standard, chiitoi, kokushi };
}

export type OracleWin =
  | { ok: false; reason: "notComplete" | "noYaku" }
  | { ok: true; yaku: string[]; dora: WinValue["dora"]; han: number; yakuman: number; fu: number; total: number };

export function oracleWin(hand: Hand, tile: TileFace, context: WinContext): OracleWin {
  const isTsumo = context.method === "tsumo";
  const param = Majiang.Util.hule_param({
    rule: RULE,
    zhuangfeng: context.roundWind,
    menfeng: context.seatWind,
    lizhi: { none: 0, riichi: 1, double: 2 }[context.riichi],
    yifa: context.ippatsu,
    lingshang: context.rinshan,
    qianggang: context.chankan,
    haidi: context.lastTile ? (isTsumo ? 1 : 2) : 0,
    tianhu: context.firstTurn ? (context.seatWind === 0 ? 1 : 2) : 0,
    baopai: context.doraIndicators.map(toMajiangTile),
    fubaopai: context.riichi === "none" ? [] : context.uraIndicators.map(toMajiangTile),
  });
  const won = Majiang.Util.hule(toShoupai(hand, isTsumo ? tile : null), isTsumo ? null : `${toMajiangTile(tile)}-`, param);
  if (!won) return { ok: false, reason: "notComplete" };
  if (!won.hupai) return { ok: false, reason: "noYaku" };
  const dora = { dora: 0, red: 0, ura: 0 };
  const yaku: string[] = [];
  for (const { name, fanshu } of won.hupai) {
    const doraKey = DORA_NAMES[name];
    if (doraKey) dora[doraKey] = Number(fanshu);
    else {
      const id = YAKU_BY_NAME[name];
      if (!id) throw new Error(`대조표에 없는 역: ${name}`);
      yaku.push(`${id}:${won.damanguan ? 0 : fanshu}`);
    }
  }
  return { ok: true, yaku: yaku.sort(), dora, han: won.fanshu ?? 0, yakuman: won.damanguan ?? 0, fu: won.fu ?? 0, total: won.defen };
}

export function isYaochu(kind: number): boolean {
  return kind >= 27 || kind % 9 === 0 || kind % 9 === 8;
}


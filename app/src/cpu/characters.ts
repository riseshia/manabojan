import type { PlayerIndex } from "@contract";
import type { Lang } from "../i18n/lang";
import type { SkillId, Taste } from "./rules";

/** 癖。鳴きやリーチの決まり(rules.ts)での好みの違い */
export const TASTES = {
  plain: { call: 0, riichi: 0 },
  manyCalls: { call: 1, riichi: 0 },
  manyRiichi: { call: -1, riichi: 1 },
  manyDama: { call: 0, riichi: -1 },
} satisfies Record<string, Taste>;
export type TasteId = keyof typeof TASTES;

/** 相手になる人。名前は仮で、人を足すときも減らすときも、強さを変えるときも、この表だけを直す */
export const CHARACTERS = {
  haru: { name: { ja: "ハル", ko: "하루" }, taste: "manyCalls", skill: "casual" },
  nagi: { name: { ja: "ナギ", ko: "나기" }, taste: "manyCalls", skill: "casual" },
  aoi: { name: { ja: "アオイ", ko: "아오이" }, taste: "manyRiichi", skill: "casual" },
  ren: { name: { ja: "レン", ko: "렌" }, taste: "manyRiichi", skill: "casual" },
  shizu: { name: { ja: "シズ", ko: "시즈" }, taste: "manyDama", skill: "casual" },
  yuki: { name: { ja: "ユキ", ko: "유키" }, taste: "manyDama", skill: "casual" },
  mio: { name: { ja: "ミオ", ko: "미오" }, taste: "plain", skill: "casual" },
  sora: { name: { ja: "ソラ", ko: "소라" }, taste: "plain", skill: "casual" },
  kai: { name: { ja: "カイ", ko: "카이" }, taste: "plain", skill: "casual" },
} satisfies Record<string, { name: Record<Lang, string>; taste: TasteId; skill: SkillId }>;
export type CharacterId = keyof typeof CHARACTERS;

/** PlayerIndex順。nullはプレイヤーの席 */
export type Cast = (CharacterId | null)[];

/** 癖のない人が必ず一人は入り、同じ癖の人は同じ卓に座らない。どの席が癖のない人かは決まっていない */
export function castFor(me: PlayerIndex, random: () => number = Math.random): Cast {
  const everyone = Object.keys(CHARACTERS) as CharacterId[];
  const plain = everyone.filter((id) => CHARACTERS[id].taste === "plain");
  const picked = [pickFrom(plain, random)];
  while (picked.length < 3) {
    picked.push(pickFrom(everyone.filter((id) => !picked.includes(id)
      && (plain.includes(id) || picked.every((other) => CHARACTERS[other].taste !== CHARACTERS[id].taste))), random));
  }
  return ([0, 1, 2, 3] as const).map((player) => (player === me ? null : picked.splice(Math.floor(random() * picked.length), 1)[0]!));
}

const pickFrom = (ids: CharacterId[], random: () => number) => ids[Math.floor(random() * ids.length)]!;

/** PlayerIndex順。自分の席はnull。表から消えた人の記録も読めるよう、名前も持つ */
export type Opponents = ({ id: string; name: Record<Lang, string> } | null)[];

export const opponentsOf = (cast: Cast): Opponents => cast.map((id) => id && { id, name: CHARACTERS[id].name });

/** 下家、対面、上家の順。だれが座っているか分からなければ番号で呼ぶ */
export function namesFrom(opponents: Opponents | undefined, me: PlayerIndex, lang: Lang): string[] {
  return [1, 2, 3].map((offset) => opponents?.[(me + offset) % 4]?.name[lang] ?? `CPU ${offset}`);
}

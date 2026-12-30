import type { YakuId } from "@contract";
import { YAKU_RUBIES } from "../../explain/yaku";
import type { Lang } from "../lang";

/** 読みがある語は「[語 読み]」の形にして、画面がふりがなを付けられるようにする */
export const markup = ({ text, reading }: { text: string; reading: string | null }) => (reading ? `[${text} ${reading}]` : text);

export const yakuTexts = (lang: Lang) =>
  Object.fromEntries(Object.entries(YAKU_RUBIES[lang]).map(([id, ruby]) => [id, markup(ruby)])) as Record<YakuId, string>;

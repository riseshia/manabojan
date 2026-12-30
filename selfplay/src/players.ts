import type { Action, PlayerView } from "../../bakeoff/contract/types.ts";
import { core } from "../../bakeoff/claude/index.ts";

export type Player = (view: PlayerView) => Action | Promise<Action>;

/** リポジトリに入れないプレイヤー。この環境変数が指すモジュールが`PLAYERS`をエクスポートする。ワーカースレッドにも伝わる */
const externalModule = process.env.SELFPLAY_PLAYERS;
const external = externalModule ? ((await import(externalModule)) as { PLAYERS: Record<string, Player> }).PLAYERS : {};

/** ワーカースレッドには関数を渡せないので名前で選ぶ。新しいAIはここに足す */
export const PLAYERS: Record<string, Player> = {
  simpleCpu: core.simpleCpu,
  ...external,
};

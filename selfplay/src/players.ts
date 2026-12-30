import type { Action, PlayerView } from "../../bakeoff/contract/types.ts";
import { core } from "../../bakeoff/claude/index.ts";

export type Player = (view: PlayerView) => Action | Promise<Action>;

/** 저장소에 넣지 않는 플레이어. 이 환경 변수가 가리키는 모듈이 `PLAYERS`를 내보낸다. 작업자 스레드에도 전해진다 */
const externalModule = process.env.SELFPLAY_PLAYERS;
const external = externalModule ? ((await import(externalModule)) as { PLAYERS: Record<string, Player> }).PLAYERS : {};

/** 작업자 스레드에는 함수를 넘길 수 없어 이름으로 고른다. 새 AI는 여기에 더한다 */
export const PLAYERS: Record<string, Player> = {
  simpleCpu: core.simpleCpu,
  ...external,
};

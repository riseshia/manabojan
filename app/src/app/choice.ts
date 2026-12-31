import type { Action } from "@contract";

const countOf = (actions: Action[]) => new Set(actions.map((action) => JSON.stringify(action.type === "discard" ? { ...action, tsumogiri: false } : action))).size;

/** 自分で選ぶ番か。リーチのあとの、引いた牌を切るしかない番には、教えることも振り返ることもない */
export const hasChoice = (legal: Action[]) => countOf(legal) > 1;

/** 切る牌が一つに決まっている番か。リーチのあとにツモやカンができる番は、その行動だけを解説する */
export const isDiscardForced = (legal: Action[]) => countOf(legal.filter(({ type }) => type === "discard")) === 1;

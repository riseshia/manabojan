import type { Action, Hand, PlayerIndex, TileFace, TileKind } from "../contract/types.ts";
import { shanten } from "./shanten.ts";
import { isCompletedBy, waits } from "./shape.ts";
import {
  MAX_KANS, RIICHI_STICK, type ResponseAction, type RoundState, furitenOf, handOf, isFirstTurn, isFourKansByMany,
  playerAfter, wallCountOf, winContextOf,
} from "./state.ts";
import { countKinds, isMenzen, isYaochu, kindOf, removeTiles, sortTiles, uniqueFaces } from "./tiles.ts";
import { evaluateWin } from "./win.ts";

const MIN_WALL_FOR_RIICHI = 4;
const KYUUSHU_KINDS = 9;

type DiscardChoice = { tile: TileFace; tsumogiri: boolean };

function canWin(state: RoundState, player: PlayerIndex, tile: TileFace, method: "tsumo" | "ron"): boolean {
  const hand = handOf(state, player);
  return isCompletedBy(hand, kindOf(tile)) && evaluateWin(hand, tile, winContextOf(state, player, method)).ok;
}

function canKan(state: RoundState): boolean {
  return state.kanCount < MAX_KANS && wallCountOf(state) > 0;
}

function riichiDiscards(state: RoundState, player: PlayerIndex, choices: DiscardChoice[]): DiscardChoice[] {
  const hand = handOf(state, player);
  const drawn = state.players[player].drawn!;
  if (!isMenzen(hand) || state.scores[player] < RIICHI_STICK || wallCountOf(state) < MIN_WALL_FOR_RIICHI) return [];
  const full: Hand = { ...hand, concealed: [...hand.concealed, drawn.tile] };
  if (shanten(full).min > 0) return [];
  const isTenpaiWithout = new Map(
    uniqueFaces(full.concealed).map((tile) => [
      tile,
      waits({ ...hand, concealed: removeTiles(full.concealed, [tile]) }).length > 0,
    ]),
  );
  return choices.filter(({ tile }) => isTenpaiWithout.get(tile));
}

function keepsWaitsAfterAnkan(hand: Hand, kind: TileKind): boolean {
  const after: Hand = {
    concealed: hand.concealed.filter((tile) => kindOf(tile) !== kind),
    melds: [...hand.melds, { type: "ankan", tiles: [], calledTile: null, from: null, seq: null }],
  };
  return waits(hand).join() === waits(after).join();
}

function kanActions(state: RoundState, player: PlayerIndex): Action[] {
  if (!canKan(state)) return [];
  const { riichi, drawn, melds, concealed } = state.players[player];
  const tiles = [...concealed, drawn!.tile];
  const drawnKind = kindOf(drawn!.tile);

  const ankan = countKinds(tiles).flatMap((count, kind): Action[] => {
    if (count !== 4) return [];
    const isAllowed =
      riichi.status === "none" || (kind === drawnKind && keepsWaitsAfterAnkan(handOf(state, player), kind));
    return isAllowed ? [{ type: "ankan", kind }] : [];
  });
  const ponKinds = melds.filter((meld) => meld.type === "pon").map((meld) => kindOf(meld.tiles[0]!));
  const kakan = tiles
    .filter((tile) => ponKinds.includes(kindOf(tile)))
    .map((tile): Action => ({ type: "kakan", tile }));
  return [...ankan, ...kakan];
}

function canDeclareKyuushu(state: RoundState, player: PlayerIndex): boolean {
  if (!isFirstTurn(state, player)) return false;
  const { concealed, drawn } = state.players[player];
  return new Set([...concealed, drawn!.tile].map(kindOf).filter(isYaochu)).size >= KYUUSHU_KINDS;
}

export function turnActions(state: RoundState, player: PlayerIndex, forbiddenKinds: TileKind[]): Action[] {
  const { concealed, drawn, riichi } = state.players[player];
  const toAction = (isRiichi: boolean) => (choice: DiscardChoice): Action => ({
    type: "discard", ...choice, riichi: isRiichi,
  });
  const fromHand = uniqueFaces(concealed)
    .filter((tile) => !forbiddenKinds.includes(kindOf(tile)))
    .map((tile) => ({ tile, tsumogiri: false }));
  if (!drawn) return fromHand.map(toAction(false));

  const tsumogiri = { tile: drawn.tile, tsumogiri: true };
  const isRiichi = riichi.status === "accepted";
  const choices = isRiichi ? [tsumogiri] : [...fromHand, tsumogiri];
  const actions = choices.map(toAction(false));
  if (!isRiichi) actions.push(...riichiDiscards(state, player, choices).map(toAction(true)));
  if (canWin(state, player, drawn.tile, "tsumo")) actions.push({ type: "tsumo" });
  actions.push(...kanActions(state, player));
  if (canDeclareKyuushu(state, player)) actions.push({ type: "kyuushu" });
  return actions;
}

/** 치한 직후에 낼 수 없는 종류: 같은 패와, 슌쯔의 반대쪽 끝 */
function forbiddenAfterChi(called: TileKind, used: TileKind[]): TileKind[] {
  const rank = called % 9;
  if (called < Math.min(...used) && rank + 3 <= 8) return [called, called + 3];
  if (called > Math.max(...used) && rank - 3 >= 0) return [called, called - 3];
  return [called];
}

export function forbiddenAfterCall(type: "chi" | "pon", called: TileFace, used: TileFace[]): TileKind[] {
  return type === "pon" ? [kindOf(called)] : forbiddenAfterChi(kindOf(called), used.map(kindOf));
}

function ponChoices(concealed: TileFace[], called: TileFace): [TileFace, TileFace][] {
  const same = concealed.filter((tile) => kindOf(tile) === kindOf(called));
  const pairs = same.flatMap((a, i) => same.slice(i + 1).map((b): [TileFace, TileFace] => [a, b]));
  return [...new Map(pairs.map((pair) => [pair.join(), pair])).values()];
}

function chiChoices(concealed: TileFace[], called: TileFace): [TileFace, TileFace][] {
  const kind = kindOf(called);
  if (kind >= 27) return [];
  const facesAt = (offset: number) => {
    const rank = (kind % 9) + offset;
    if (rank < 0 || rank > 8) return [];
    return uniqueFaces(concealed.filter((tile) => kindOf(tile) === kind + offset));
  };
  return ([[-2, -1], [-1, 1], [1, 2]] as const).flatMap(([low, high]) =>
    facesAt(low).flatMap((a) => facesAt(high).map((b): [TileFace, TileFace] => [a, b])),
  );
}

function callActions(state: RoundState, player: PlayerIndex, from: PlayerIndex, called: TileFace): ResponseAction[] {
  const { concealed, riichi } = state.players[player];
  if (riichi.status !== "none" || wallCountOf(state) === 0 || isFourKansByMany(state)) return [];

  const leavesDiscard = (type: "chi" | "pon") => (use: [TileFace, TileFace]) => {
    const forbidden = forbiddenAfterCall(type, called, use);
    return removeTiles(concealed, use).some((tile) => !forbidden.includes(kindOf(tile)));
  };
  const actions: ResponseAction[] = ponChoices(concealed, called)
    .filter(leavesDiscard("pon"))
    .map((use) => ({ type: "pon", use }));
  const sameCount = concealed.filter((tile) => kindOf(tile) === kindOf(called)).length;
  if (sameCount === 3 && canKan(state)) actions.push({ type: "minkan" });
  if (player === playerAfter(from, 1)) {
    const chi = chiChoices(concealed, called).filter(leavesDiscard("chi"));
    actions.push(...chi.map((use): ResponseAction => ({ type: "chi", use })));
  }
  return actions;
}

/** 할 일이 없으면 빈 배열, 있으면 pass를 포함한 선택지 */
export function responseActions(state: RoundState, player: PlayerIndex): ResponseAction[] {
  if (state.phase.type !== "response" || state.phase.from === player) return [];
  const { from, tile, kind } = state.phase;
  const actions: ResponseAction[] = [];
  if (canWin(state, player, tile, "ron")) {
    const furiten = furitenOf(state, player);
    if (!furiten.discard && !furiten.temporary && !furiten.riichi) actions.push({ type: "ron" });
  }
  if (kind === "discard") actions.push(...callActions(state, player, from, tile));
  return actions.length > 0 ? [...actions, { type: "pass" }] : [];
}

export function isSameAction(a: Action, b: Action): boolean {
  switch (a.type) {
    case "discard":
      return b.type === a.type && a.tile === b.tile && a.tsumogiri === b.tsumogiri && a.riichi === b.riichi;
    case "ankan":
      return b.type === a.type && a.kind === b.kind;
    case "kakan":
      return b.type === a.type && a.tile === b.tile;
    case "pon":
    case "chi":
      return b.type === a.type && sortTiles(a.use).join() === sortTiles(b.use).join();
    default:
      return a.type === b.type;
  }
}

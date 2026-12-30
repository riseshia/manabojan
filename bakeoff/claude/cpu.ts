import type { Action, Hand, PlayerView, TileFace, UkeireResult } from "../contract/types.ts";
import { shanten, ukeire } from "./shanten.ts";
import { countKinds, isDragon, isMenzen, kindOf, removeTiles } from "./tiles.ts";

type Discard = Extract<Action, { type: "discard" }>;

function visibleCounts({ players, doraIndicators, me }: PlayerView): number[] {
  return countKinds([
    ...doraIndicators,
    ...players.flatMap(({ river }) => river.filter(({ calledBy }) => calledBy === null).map(({ tile }) => tile)),
    ...players.flatMap(({ melds }, player) => (player === me ? [] : melds.flatMap((meld) => meld.tiles))),
  ]);
}

function isEfficient(a: UkeireResult, b: UkeireResult): boolean {
  return a.shanten < b.shanten || (a.shanten === b.shanten && a.total > b.total);
}

function chooseDiscard(view: PlayerView, discards: Discard[]): Discard {
  const { hand, drawn } = view;
  const tiles = drawn ? [...hand.concealed, drawn.tile] : hand.concealed;
  const handWithout = (tile: TileFace): Hand => ({ ...hand, concealed: removeTiles(tiles, [tile]) });
  const target = Math.min(...discards.map(({ tile }) => shanten(handWithout(tile)).min));
  const visible = visibleCounts(view);

  let best: { discard: Discard; result: UkeireResult } | null = null;
  // 값이 같으면 자패와 뒤쪽 패부터 버린다.
  for (const discard of [...discards].sort((a, b) => kindOf(b.tile) - kindOf(a.tile))) {
    const rest = handWithout(discard.tile);
    if (shanten(rest).min > target) continue;
    const result = ukeire(rest, visible);
    if (!best || isEfficient(result, best.result)) best = { discard, result };
  }
  return best!.discard;
}

function isYakuhai(kind: number, { me, dealer, roundWind }: PlayerView): boolean {
  return isDragon(kind) || kind === 27 + roundWind || kind === 27 + ((me - dealer + 4) % 4);
}

/** 역패가 확보되는 울기 가운데 샹텐이 줄어드는 것만 한다 */
function chooseCall(view: PlayerView): Action {
  const { hand, respondingTo, legalActions } = view;
  const called = respondingTo!.tile;
  const current = shanten(hand).min;
  const hasYakuhai = hand.melds.some((meld) => meld.type !== "chi" && isYakuhai(kindOf(meld.tiles[0]!), view));

  const useful = legalActions.find((action) => {
    if (action.type !== "pon" && action.type !== "chi") return false;
    if (!hasYakuhai && !(action.type === "pon" && isYakuhai(kindOf(called), view))) return false;
    const after: Hand = {
      concealed: removeTiles(hand.concealed, action.use),
      melds: [...hand.melds, { type: action.type, tiles: [...action.use, called], calledTile: called, from: respondingTo!.from, seq: null }],
    };
    return shanten(after).min < current;
  });
  return useful ?? { type: "pass" };
}

export function simpleCpu(view: PlayerView): Action {
  const { legalActions, respondingTo, hand } = view;
  const win = legalActions.find(({ type }) => type === "tsumo" || type === "ron");
  if (win) return win;
  if (respondingTo) return chooseCall(view);

  const discards = legalActions.filter((action) => action.type === "discard");
  const riichi = isMenzen(hand) ? discards.filter((action) => action.riichi) : [];
  return chooseDiscard(view, riichi.length > 0 ? riichi : discards);
}

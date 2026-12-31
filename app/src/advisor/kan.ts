import { core } from "@core";
import type { Action, Hand, Meld } from "@contract";
import type { Sight } from "./sight";
import { countKinds, isMenzen, kindOf, removeTiles, tilesOf } from "./tiles";
import type { Candidate, Kan } from "./types";

const isKan = (action: Action): action is Kan["action"] => ["ankan", "kakan", "minkan"].includes(action.type);

export function kansOf({ view, unseen }: Sight, candidates: Candidate[]): Kan[] {
  const { hand, respondingTo } = view;
  const held = { ...hand, concealed: [...hand.concealed, ...(view.drawn ? [view.drawn.tile] : [])] };

  function progressOf(each: Hand): Kan["before"] {
    const own = countKinds(tilesOf(each));
    return { shanten: core.shanten(each).min, ukeire: core.ukeire(each, own.map((count, kind) => 4 - count - unseen[kind]!)) };
  }

  function handAfter(action: Kan["action"]): Hand {
    if (action.type === "kakan") {
      const kind = kindOf(action.tile);
      const melds = held.melds.map((meld): Meld => (meld.type === "pon" && kindOf(meld.tiles[0]!) === kind ? { ...meld, type: "kakan", tiles: [...meld.tiles, action.tile] } : meld));
      return { concealed: removeTiles(held.concealed, [action.tile]), melds };
    }
    const called = action.type === "minkan" ? respondingTo!.tile : null;
    const kind = action.type === "ankan" ? action.kind : kindOf(called!);
    const used = held.concealed.filter((tile) => kindOf(tile) === kind);
    const meld: Meld = { type: action.type, tiles: [...used, ...(called ? [called] : [])], calledTile: called ?? null, from: called ? respondingTo!.from : null, seq: null };
    return { concealed: removeTiles(held.concealed, used), melds: [...held.melds, meld] };
  }

  /** 自分の番なら、カンしないときに最も早い切り方と比べる */
  const [quickest] = candidates.filter(({ plan }) => plan !== "win").sort((a, b) => a.shanten - b.shanten || b.ukeire.total - a.ukeire.total);
  return view.legalActions.filter(isKan).map((action) => ({
    action, before: respondingTo || !quickest ? progressOf(hand) : { shanten: quickest.shanten, ukeire: quickest.ukeire }, after: progressOf(handAfter(action)),
    losesRiichi: action.type === "minkan" && isMenzen(hand),
  }));
}

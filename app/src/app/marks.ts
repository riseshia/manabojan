import type { Action, PlayerIndex, PlayerView, TileFace, TileKind } from "@contract";
import type { Candidate, TileRef } from "../advisor/index";
import type { TableMark, TableScene } from "../table/types";
import { SIDES } from "./scene";
import { faceOf } from "./Tile";

export type AbsentTile = { player: PlayerIndex; kind: TileKind };

export function sideOf(player: PlayerIndex, me: PlayerIndex) {
  return SIDES[(player - me + 4) % 4]!;
}

/** facesを1枚ずつ別の牌に割り当てる。同じ牌が複数あればpreferredを先に使う */
function handKeys({ seats }: TableScene, faces: TileFace[], preferred: string | null): string[] {
  const { hand, drawn } = seats.me;
  const pool = drawn ? [...hand, drawn] : [...hand];
  pool.sort((a, b) => Number(b.key === preferred) - Number(a.key === preferred));
  return faces.flatMap((face) => {
    // Shape reasons name a run by its kinds, so a red five there is written as a plain five.
    const exact = pool.findIndex((tile) => tile.face === face);
    const index = exact >= 0 ? exact : pool.findIndex((tile) => tile.face?.replace("0", "5") === face);
    return index < 0 ? [] : [pool.splice(index, 1)[0]!.key];
  });
}

export function evidenceKeys(evidence: TileRef[], view: PlayerView, scene: TableScene, preferred: string | null): string[] {
  const inHand = evidence.flatMap((ref) => (ref.at === "hand" ? [ref.tile] : []));
  const onTable = evidence.flatMap((ref): string[] => {
    switch (ref.at) {
      case "river": {
        const index = view.players[ref.player].river.findIndex(({ seq }) => seq === ref.seq);
        const tile = scene.seats[sideOf(ref.player, view.me)].river[index];
        return tile ? [tile.key] : [];
      }
      case "meld":
        return scene.seats[sideOf(ref.player, view.me)].melds[ref.meldIndex]?.tiles.map(({ key }) => key) ?? [];
      case "indicator": {
        // The wall is listed in drawing order, and new indicators open towards its start.
        const opened = scene.wall.filter(({ face }) => face !== null).reverse()[ref.index];
        return opened ? [opened.key] : [];
      }
      default:
        return [];
    }
  });
  return [...new Set([...handKeys(scene, inHand, preferred), ...onTable])];
}

export function absentTiles(evidence: TileRef[]): AbsentTile[] {
  const absent = evidence.flatMap((ref) => (ref.at === "absent" ? [{ player: ref.player, kind: ref.kind }] : []));
  return absent.filter(({ player, kind }, i) => absent.findIndex((a) => a.player === player && a.kind === kind) === i);
}

function usedTiles(action: Action): TileFace[] {
  switch (action.type) {
    case "pon":
    case "chi":
      return action.use;
    case "ankan":
      return Array<TileFace>(4).fill(faceOf(action.kind));
    case "kakan":
      return [action.tile];
    default:
      return [];
  }
}

/** 鳴きに使う牌と、そのあとに切る牌 */
export function stepMarks(
  { steps: [first, discard] }: Pick<Candidate, "steps">, scene: TableScene, labels: Record<"use" | "discard", string>,
): TableMark[] {
  const use = usedTiles(first);
  const keys = handKeys(scene, use.length > 0 && discard ? [...use, discard.tile] : use, null);
  return keys.map((key, i) => (i < use.length ? { key, kind: "use", label: labels.use } : { key, kind: "discard", label: labels.discard }));
}

/** 鳴くかロンするかを決めている相手の牌 */
export function respondingKey(view: PlayerView, scene: TableScene): string | null {
  const { from, kind, seq } = view.respondingTo!;
  if (kind === "discard") return evidenceKeys([{ at: "river", player: from, seq }], view, scene, null)[0] ?? null;
  const index = view.players[from].melds.findIndex((meld) => meld.seq === seq);
  return scene.seats[sideOf(from, view.me)].melds[index]?.tiles.find(({ isStacked }) => isStacked)?.key ?? null;
}

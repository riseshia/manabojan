import type { Action, PlayerView } from "../contract/types";
import { counts, kind, shanten, ukeire, waits, type Cache } from "./hand";
export function simpleCpu(v: PlayerView): Action {
  const actions = v.legalActions;
  const win = actions.find((a) => a.type === "ron" || a.type === "tsumo");
  if (win) return win;
  const pass = actions.find((a) => a.type === "pass");
  if (pass) return pass;
  if (actions.length === 1) return actions[0]!;
  const visible = counts(
    v.doraIndicators.concat(
      v.players.flatMap((p, i) => [
        ...p.river.filter((r) => r.calledBy === null).map((r) => r.tile),
        ...(i === v.me ? [] : p.melds.flatMap((m) => m.tiles)),
      ]),
    ),
  );
  const tiles = v.hand.concealed.concat(v.drawn ? [v.drawn.tile] : []);
  const own = counts(tiles);
  const cache: Cache = new Map();
  const candidates = [];
  const seen = new Set<number>();
  let min = 99;
  for (const a of actions)
    if (a.type === "discard") {
      const k = kind(a.tile);
      if (seen.has(k)) continue;
      seen.add(k);
      const concealed = tiles.slice();
      concealed.splice(concealed.indexOf(a.tile), 1);
      const h = { concealed, melds: v.hand.melds };
      const distance = shanten(h, cache).min;
      if (distance > min) continue;
      if (distance < min) candidates.length = 0;
      min = distance;
      let support = (own[k]! - 1) * 4;
      if (k < 27)
        for (const offset of [-2, -1, 1, 2]) {
          if (Math.floor((k + offset) / 9) === Math.floor(k / 9))
            support += own[k + offset]! * (3 - Math.abs(offset));
        }
      candidates.push({ a, h, k, support });
    }
  const shortlist =
    min === 0 ? candidates : candidates.sort((a, b) => a.support - b.support).slice(0, 2);
  let best = shortlist[0]!.a,
    max = -1;
  if (shortlist.length > 1)
    for (const { a, h, k } of shortlist) {
      visible[k]!++;
      const n =
        min === 0
          ? waits(h).reduce((n, i) => n + 4 - visible[i]! - own[i]! + Number(i === k), 0)
          : ukeire(h, visible, cache).total;
      visible[k]!--;
      if (n > max) {
        max = n;
        best = a;
      }
    }
  return actions.find((b) => b.type === "discard" && b.tile === best.tile && b.riichi) ?? best;
}

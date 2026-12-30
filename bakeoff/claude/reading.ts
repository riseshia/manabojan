import type { Hand, Meld, TileFace, TileKind, WinContext } from "../contract/types.ts";
import { type ConcealedSet, decompose, isChiitoi, isKokushi } from "./shape.ts";
import { countKinds, kindOf } from "./tiles.ts";

export type Group = { type: "run" | "triplet" | "quad"; kind: TileKind; isConcealed: boolean };
export type Wait = "ryanmen" | "kanchan" | "penchan" | "tanki" | "shanpon";
/** 완성된 손을 읽는 한 가지 방법. 같은 손도 나누는 법과 화료패의 자리에 따라 값이 다르다. */
export type Reading =
  | { form: "standard"; pair: TileKind; groups: Group[]; wait: Wait }
  | { form: "chiitoi" }
  | { form: "kokushi"; isThirteenWait: boolean };
export type StandardReading = Extract<Reading, { form: "standard" }>;

function meldGroup(meld: Meld): Group {
  const kind = Math.min(...meld.tiles.map(kindOf));
  if (meld.type === "chi") return { type: "run", kind, isConcealed: false };
  if (meld.type === "pon") return { type: "triplet", kind, isConcealed: false };
  return { type: "quad", kind, isConcealed: meld.type === "ankan" };
}

function runWait(run: ConcealedSet, winKind: TileKind): Wait {
  const position = winKind - run.kind;
  if (position === 1) return "kanchan";
  const isPenchan = (position === 2 && run.kind % 9 === 0) || (position === 0 && run.kind % 9 === 6);
  return isPenchan ? "penchan" : "ryanmen";
}

function includesKind(set: ConcealedSet, kind: TileKind): boolean {
  return set.type === "triplet" ? set.kind === kind : kind >= set.kind && kind <= set.kind + 2;
}

export function readings(hand: Hand, tile: TileFace, method: WinContext["method"]): Reading[] {
  const winKind = kindOf(tile);
  const counts = countKinds([...hand.concealed, tile]);
  const melded = hand.melds.map(meldGroup);
  const results: Reading[] = [];

  for (const { pair, sets } of decompose(counts)) {
    const concealed = sets.map((set): Group => ({ ...set, isConcealed: true }));
    if (pair === winKind) {
      results.push({ form: "standard", pair, groups: [...concealed, ...melded], wait: "tanki" });
    }
    sets.forEach((set, index) => {
      if (!includesKind(set, winKind)) return;
      const isTriplet = set.type === "triplet";
      const groups = concealed.map((group, i) =>
        i === index && isTriplet && method === "ron" ? { ...group, isConcealed: false } : group,
      );
      const wait = isTriplet ? "shanpon" : runWait(set, winKind);
      results.push({ form: "standard", pair, groups: [...groups, ...melded], wait });
    });
  }
  if (hand.melds.length === 0) {
    if (isChiitoi(counts)) results.push({ form: "chiitoi" });
    if (isKokushi(counts)) results.push({ form: "kokushi", isThirteenWait: counts[winKind] === 2 });
  }
  return results;
}

import type { PlayerIndex, TileFace, TileKind } from "@contract";
import { type Sight, genbutsuOf, locationsOf } from "./sight";
import type { Exposure } from "./dealIn";
import { EVEN_THREAT, TELLING_OPEN_HAND } from "./constants";
import { isHonor, isYaochu, kindOf, shifted } from "./tiles";
import type { Danger, DangerByOpponent, DangerShape, PlayerSafety, Safety, SafetyLabel, SafeTurns, Threat, TileRef } from "./types";

/** 残る待ちがシャンポンと単騎だけのときに、ありうる最大の組み合わせの数(見えない牌が3枚: 3 + 3) */
const LOW_RISK_COMBINATIONS = 6;

type Path = Pick<DangerShape, "shape" | "holds" | "waits">;

/** この牌が入ると順子になる2枚の形 */
function runPaths(kind: TileKind): Path[] {
  const at = (offset: number) => shifted(kind, offset);
  const paths: Path[] = [];
  const add = (low: number, high: number) => {
    const holds = [at(low), at(high)];
    if (holds[0] === null || holds[1] === null) return;
    const opposite = low > 0 ? at(high + 1) : high < 0 ? at(low - 1) : null;
    const shape = low < 0 && high > 0 ? "kanchan" : opposite === null ? "penchan" : "ryanmen";
    const waits = opposite === null ? [kind] : [kind, opposite].sort((a, b) => a - b);
    paths.push({ shape, holds: holds as TileKind[], waits });
  };
  add(-2, -1);
  add(1, 2);
  add(-1, 1);
  return paths;
}

function labelOf(shapes: DangerShape[]): SafetyLabel {
  const ryanmen = shapes.filter(({ shape }) => shape === "ryanmen");
  if (ryanmen.every(({ blockedBy }) => blockedBy === "genbutsu")) return "suji";
  if (ryanmen.every(({ blockedBy }) => blockedBy !== null)) return "kabe";
  return ryanmen.some(({ blockedBy }) => blockedBy === "genbutsu") ? "katasuji" : "musuji";
}

function evidenceOf(
  sight: Sight, player: PlayerIndex, kind: TileKind, shapes: DangerShape[], safe: Map<TileKind, TileRef>,
): TileRef[] {
  const ryanmen = shapes.filter(({ shape }) => shape === "ryanmen");
  const opposite = (shape: DangerShape) => shape.waits.find((wait) => wait !== kind)!;
  return ryanmen.flatMap((shape): TileRef[] => {
    if (shape.blockedBy === "genbutsu") return [safe.get(opposite(shape))!];
    if (shape.blockedBy === "exhausted") {
      return shape.holds.filter((held) => sight.unseen[held] === 0).flatMap((held) => locationsOf(sight, held));
    }
    return [{ at: "absent", player, kind: opposite(shape) }];
  });
}

export function dangerOf(sight: Sight, player: PlayerIndex, kind: TileKind): DangerByOpponent {
  const { unseen } = sight;
  const safe = genbutsuOf(sight, player);
  const left = unseen[kind]!;
  const paths: (Path & { possible: number })[] = [
    ...runPaths(kind).map((path) => ({ ...path, possible: unseen[path.holds[0]!]! * unseen[path.holds[1]!]! })),
    { shape: "shanpon", holds: [kind, kind], waits: [kind], possible: (left * (left - 1)) / 2 },
    { shape: "tanki", holds: [kind], waits: [kind], possible: left },
  ];
  const shapes = paths.map(({ possible, ...path }): DangerShape => {
    const isGenbutsu = path.waits.some((wait) => safe.has(wait));
    const blockedBy = isGenbutsu ? "genbutsu" : possible === 0 ? "exhausted" : null;
    return { ...path, combinations: blockedBy ? 0 : possible, blockedBy };
  });
  const combinations = shapes.reduce((sum, shape) => sum + shape.combinations, 0);
  const ownRef = safe.get(kind);
  if (ownRef) return { player, label: "genbutsu", combinations, shapes, evidence: [ownRef] };
  if (isHonor(kind)) return { player, label: "honor", combinations, shapes, evidence: locationsOf(sight, kind) };
  return {
    player, label: labelOf(shapes), combinations, shapes, evidence: evidenceOf(sight, player, kind, shapes, safe),
  };
}

/** この牌が、その人のどの形に当たるか。もう当たらなければnull */
export function threatOf(sight: Sight, { player, melds }: Omit<PlayerSafety, "label">, tile: TileFace): { threat: Threat; danger: DangerByOpponent } | null {
  const danger = dangerOf(sight, player, kindOf(tile));
  const { shapes } = danger;
  const open = shapes.filter(({ combinations }) => combinations > 0);
  if (open.length === 0) return null;
  const holds = open.filter(({ shape }) => shape === "ryanmen").map((each) => each.holds);
  const isRiichi = sight.threats.includes(player);
  return { danger, threat: { player, isRiichi, melds, tile, holds, shapes: holds.length > 0 ? [] : open.map(({ shape, holds }) => ({ shape, holds })), cleared: holds.length > 0 ? null : clearedOf() } };

  /** 両面では当たらない理由。もともと両面のない字牌ならnull */
  function clearedOf(): Threat["cleared"] {
    const ryanmen = shapes.filter(({ shape }) => shape === "ryanmen");
    if (ryanmen.length === 0) return null;
    const kindsOf = (by: "genbutsu" | "exhausted", pick: (shape: DangerShape) => TileKind[]) => [...new Set(ryanmen.filter(({ blockedBy }) => blockedBy === by).flatMap(pick))];
    return { safe: kindsOf("genbutsu", ({ waits }) => waits.filter((wait) => wait !== kindOf(tile))), gone: kindsOf("exhausted", ({ holds }) => holds.filter((held) => sight.unseen[held] === 0)) };
  }
}

/**
 * この牌を切ると誰に当たりえて、リーチした人のうち誰に当たらないか。リーチした人は、当たる形が残っていれば必ずhitsに入れる。
 * 鳴いただけの人は、当たるリーチ者がいないときに、鳴きと危険の大きさがそろった一人だけ。鳴いていない人のことは、見える根拠がないので言わない。
 */
export function dangersOf(sight: Sight, exposures: Exposure[], tile: TileFace): Omit<Danger, "code"> & { evidence: TileRef[]; canBeKokushi: boolean } {
  const { view, threats, unseen } = sight;
  const kind = kindOf(tile);
  const seatOf = (player: PlayerIndex) => (player - view.me + 4) % 4;
  const rateOf = (player: PlayerIndex) => exposures.find((each) => each.player === player)?.rate ?? 0;
  const meldsOf = (player: PlayerIndex) => view.players[player].melds.filter(({ type }) => type !== "ankan").length;
  const evidence: TileRef[] = [];
  const hits: Threat[] = [];
  const safe: Safety[] = [];
  const addHit = (player: PlayerIndex, melds: number): boolean => {
    const found = threatOf(sight, { player, melds }, tile);
    if (!found) return false;
    hits.push(found.threat);
    evidence.push(...found.danger.evidence);
    return true;
  };
  for (const player of [...threats].sort((a, b) => seatOf(a) - seatOf(b))) {
    const ref = genbutsuOf(sight, player).get(kind);
    if (!ref && addHit(player, 0)) continue;
    safe.push({ player, by: !ref ? "NO_SHAPE" : ref.at === "river" && ref.player === player ? "OWN" : "PASSED" });
    evidence.push(...(ref ? [ref] : locationsOf(sight, kind)));
  }
  if (hits.length === 0) {
    const [caller] = exposures.filter(({ player, rate }) => !threats.includes(player) && meldsOf(player) >= TELLING_OPEN_HAND.melds && rate >= TELLING_OPEN_HAND.rate)
      .sort((a, b) => b.rate - a.rate);
    if (caller) addHit(caller.player, meldsOf(caller.player));
  }
  const [first, second] = [...hits].sort((a, b) => rateOf(b.player) - rateOf(a.player));
  const isEven = first && second && rateOf(second.player) >= rateOf(first.player) * EVEN_THREAT;
  // 国士無双は、ほかの么九牌を一枚ずつ持てなければ作れない
  const canBeKokushi = safe.some(({ player, by }) => by === "NO_SHAPE" && view.players[player].melds.length === 0)
    && isYaochu(kind) && unseen.every((count, each) => each === kind || !isYaochu(each) || count > 0);
  return { tile, hits, worst: first && !isEven ? first.player : null, safe, canBeKokushi, evidence: [...new Map(evidence.map((ref) => [JSON.stringify(ref), ref])).values()] };
}

/** いちばん当たりやすい人。差が小さければnull */
export const worstOf = ({ hits, worst }: Danger): Threat | null => hits.find(({ player }) => player === worst) ?? null;
/** 当たりうる人の全員が、同じ形で待ちうる */
export const isSameForms = ({ hits }: Danger): boolean => new Set(hits.map(({ holds, shapes }) => JSON.stringify([holds, shapes]))).size === 1;

export function isLowRisk({ label, combinations, shapes }: DangerByOpponent): boolean {
  if (label === "genbutsu") return true;
  const isOnlyPairWait = shapes.every(({ shape, combinations: count }) =>
    count === 0 || shape === "shanpon" || shape === "tanki",
  );
  return isOnlyPairWait && combinations <= LOW_RISK_COMBINATIONS;
}

/** この打牌を含めて、手にある安全牌でしのげる巡数 */
export function safeTurnsOf(discarded: TileKind, rest: TileKind[], dangers: Map<TileKind, DangerByOpponent[]>): SafeTurns {
  const isGenbutsu = (kind: TileKind) => dangers.get(kind)!.every(({ label }) => label === "genbutsu");
  const isLow = (kind: TileKind) => dangers.get(kind)!.every(isLowRisk);
  const turns = (isSafe: (kind: TileKind) => boolean) =>
    isSafe(discarded) ? 1 + rest.filter(isSafe).length : 0;
  return { genbutsu: turns(isGenbutsu), lowRisk: turns(isLow) };
}

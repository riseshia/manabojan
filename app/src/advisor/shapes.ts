import type { Hand, TileFace, TileKind } from "@contract";
import { countKinds, faceOf, isHonor, kindOf, shifted } from "./tiles";
import type { ReasonBody, Remake, WaitShape } from "./types";

type BrokenShape = Extract<ReasonBody, { code: "SHAPE_BROKEN" }>;

/** 0番から読んで、残りの牌をすべてメンツに分けられるか */
function isAllMelds(counts: number[]): boolean {
  const kind = counts.findIndex((count) => count > 0);
  if (kind < 0) return true;
  const without = (kinds: number[]) => {
    const rest = [...counts];
    for (const each of kinds) rest[each]!--;
    return rest.every((count) => count >= 0) && isAllMelds(rest);
  };
  if (counts[kind]! >= 3 && without([kind, kind, kind])) return true;
  const [second, third] = [shifted(kind, 1), shifted(kind, 2)];
  return second !== null && third !== null && without([kind, second, third]);
}

function isMeldsAndPair(counts: number[]): boolean {
  return counts.some((count, kind) => {
    if (count < 2) return false;
    const rest = [...counts];
    rest[kind]! -= 2;
    return isAllMelds(rest);
  });
}

function shapesOf(counts: number[], wait: TileKind): Set<WaitShape> {
  const shapes = new Set<WaitShape>();
  const rest = (kinds: TileKind[]) => {
    const left = [...counts];
    for (const kind of kinds) left[kind]!--;
    return left.every((count) => count >= 0) ? left : null;
  };
  const check = (shape: WaitShape, kinds: (TileKind | null)[], isDone: (counts: number[]) => boolean) => {
    if (kinds.some((kind) => kind === null)) return;
    const left = rest(kinds as TileKind[]);
    if (left && isDone(left)) shapes.add(shape);
  };
  const at = (offset: number) => shifted(wait, offset);
  check("tanki", [wait], isAllMelds);
  check("shanpon", [wait, wait], isMeldsAndPair);
  check("kanchan", [at(-1), at(1)], isMeldsAndPair);
  check(at(3) === null ? "penchan" : "ryanmen", [at(1), at(2)], isMeldsAndPair);
  check(at(-3) === null ? "penchan" : "ryanmen", [at(-2), at(-1)], isMeldsAndPair);
  return shapes;
}

/** 待ちの名前。一つの名前で呼べない形はmulti */
export function waitShapeOf(hand: Hand, waits: TileKind[]): WaitShape | "multi" {
  const counts = countKinds(hand.concealed);
  const shapes = waits.map((wait) => shapesOf(counts, wait));
  const isAll = (shape: WaitShape) => shapes.every((found) => found.has(shape));
  if (waits.length === 2) return isAll("ryanmen") ? "ryanmen" : isAll("shanpon") ? "shanpon" : "multi";
  if (waits.length !== 1) return "multi";
  const [only] = shapes;
  if (only!.size === 0) return "tanki"; // メンツに分けられない1種類の待ちは七対子(国士無双の1種類待ちはまれなので、分けて扱わない)
  // もう片方の待ちが全部見えている両面は、1種類だけが残る。名前は両面のまま。
  return only!.size === 1 ? [...only!][0]! : "multi";
}

/** メンツを2点、2枚の形を1点として測った、手のまとまり */
function blockScore(counts: number[]): number {
  const kind = counts.findIndex((count) => count > 0);
  if (kind < 0) return 0;
  const take = (kinds: (TileKind | null)[], score: number): number => {
    const rest = [...counts];
    for (const each of kinds) {
      if (each === null || rest[each]! === 0) return 0;
      rest[each]!--;
    }
    return score + blockScore(rest);
  };
  const [second, third] = [shifted(kind, 1), shifted(kind, 2)];
  return Math.max(
    take([kind], 0), take([kind, kind, kind], 2), take([kind, second, third], 2),
    take([kind, kind], 1), take([kind, second], 1), take([kind, third], 1),
  );
}

/** そろった面子の最大の数 */
function meldsIn(counts: number[]): number {
  const kind = counts.findIndex((count) => count > 0);
  if (kind < 0) return 0;
  const take = (kinds: (TileKind | null)[], melds: number): number => {
    const rest = [...counts];
    for (const each of kinds) {
      if (each === null || rest[each]! === 0) return 0;
      rest[each]!--;
    }
    return melds + meldsIn(rest);
  };
  return Math.max(take([kind], 0), take([kind, kind, kind], 1), take([kind, shifted(kind, 1), shifted(kind, 2)], 1));
}

/** この形を崩したせいで作り直すもの。残りの対子を雀頭に回せるなら、雀頭を作り直すとは言えないのでnull */
export function remakeOf(before: TileFace[], discarded: TileFace, { shape }: Pick<BrokenShape, "shape">, canPon: (kind: TileKind) => boolean): Remake | null {
  const counts = countKinds(before);
  const after = [...counts];
  after[kindOf(discarded)]!--;
  if (shape === "run" || shape === "triplet") return meldsIn(after) < meldsIn(counts) ? { code: "SET" } : null;
  if (shape !== "pair") return null;
  const pairs = after.flatMap((count, kind) => (count >= 2 ? [kind] : []));
  // 3枚そろった面子から二枚を借りれば雀頭はできるが、その面子を作り直すことになる
  if (pairs.every((kind) => isHonor(kind) && after[kind]! >= 3)) return { code: "HEAD" };
  const [only] = pairs;
  return pairs.length === 1 && after[only!] === 2 && canPon(only!) ? { code: "VALUE", tile: faceOf(only!) } : null;
}

/** この牌を切って崩れる形。余った牌で何も崩れなければnull */
export function brokenShape(before: TileFace[], discarded: TileFace): BrokenShape | null {
  const kind = kindOf(discarded);
  // 同じ色だけを見れば足りる。
  const suit = before.filter((tile) => Math.floor(kindOf(tile) / 9) === Math.floor(kind / 9));
  const counts = countKinds(suit);
  const after = [...counts];
  after[kind]!--;
  if (blockScore(after) >= blockScore(counts)) return null;
  const has = (offset: number) => {
    const near = shifted(kind, offset);
    return near !== null && counts[near]! > 0;
  };
  const faces = (offsets: number[]) =>
    offsets.map((offset) => (offset === 0 ? discarded : faceOf(kind + offset))).sort((a, b) => kindOf(a) - kindOf(b));
  const broken = (shape: BrokenShape["shape"], offsets: number[]): BrokenShape =>
    ({ code: "SHAPE_BROKEN", shape, tiles: faces(offsets) });

  const meldsLost = blockScore(counts) - blockScore(after);
  if (counts[kind]! >= 3) return broken("triplet", [0, 0, 0]);
  if (counts[kind] === 1 && meldsLost > 0) {
    const run = [[-1, 0, 1], [0, 1, 2], [-2, -1, 0]].find((offsets) => offsets.every((offset) => offset === 0 || has(offset)));
    if (run) return broken("run", run);
  }
  if (counts[kind] === 2) return broken("pair", [0, 0]);
  for (const offsets of [[0, 1], [-1, 0]]) {
    if (!has(offsets[0]! + offsets[1]!)) continue;
    const edge = shifted(kind, offsets[0]! - 1) === null || shifted(kind, offsets[1]! + 1) === null;
    return broken(edge ? "penchan" : "ryanmen", offsets);
  }
  if (has(2)) return broken("kanchan", [0, 2]);
  return has(-2) ? broken("kanchan", [-2, 0]) : null;
}

export function isIsolated(rest: TileFace[], discarded: TileFace): boolean {
  const kind = kindOf(discarded);
  const counts = countKinds(rest);
  if (counts[kind]! > 0) return false;
  return isHonor(kind) || [-2, -1, 1, 2].every((offset) => {
    const near = shifted(kind, offset);
    return near === null || counts[near] === 0;
  });
}

import type { Hand, TileFace, TileKind } from "@contract";
import { countKinds, faceOf, isHonor, kindOf, shifted } from "./tiles";
import type { ReasonBody, WaitShape } from "./types";

type BrokenShape = Extract<ReasonBody, { code: "SHAPE_BROKEN" }>;

/** 0번부터 읽어 남은 패를 모두 멘쯔로 나눌 수 있는가 */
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

/** 대기의 이름. 이름 하나로 부를 수 없는 모양은 multi */
export function waitShapeOf(hand: Hand, waits: TileKind[]): WaitShape | "multi" {
  const counts = countKinds(hand.concealed);
  const shapes = waits.map((wait) => shapesOf(counts, wait));
  const isAll = (shape: WaitShape) => shapes.every((found) => found.has(shape));
  if (waits.length === 2) return isAll("ryanmen") ? "ryanmen" : isAll("shanpon") ? "shanpon" : "multi";
  if (waits.length !== 1) return "multi";
  const [only] = shapes;
  if (only!.size === 0) return "tanki"; // 멘쯔로 나뉘지 않는 한 종류 대기는 치또이쯔(국사 단면은 드물어 따로 두지 않는다)
  // 다른 대기가 다 보인 양면은 한 종류만 남는다. 이름은 양면 그대로다.
  return only!.size === 1 ? [...only!][0]! : "multi";
}

/** 멘쯔 2점, 두 장 모양 1점으로 잰 손의 짜임새 */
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

/** 이 패를 버려서 무너지는 모양. 남는 패라 아무것도 무너지지 않으면 null */
export function brokenShape(before: TileFace[], discarded: TileFace): BrokenShape | null {
  const kind = kindOf(discarded);
  // 같은 색만 보면 충분하다.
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

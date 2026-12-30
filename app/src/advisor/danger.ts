import type { PlayerIndex, TileKind } from "@contract";
import { DANGER_TURN, DANGER_WEIGHT, HONOR_DANGER_WEIGHT, MAX_DEAL_IN } from "./constants";
import { type Sight, genbutsuOf, locationsOf } from "./sight";
import { isHonor, shifted } from "./tiles";
import type { DangerByOpponent, DangerShape, SafetyLabel, SafeTurns, TileRef } from "./types";

/** 남은 대기가 샨퐁과 단기뿐일 때 나올 수 있는 가장 큰 가짓수(안 보이는 3장: 3 + 3) */
const LOW_RISK_COMBINATIONS = 6;

type Path = Pick<DangerShape, "shape" | "holds" | "waits">;

/** 이 패를 끼워 슌쯔가 완성되는 두 장 모양 */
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

export function isLowRisk({ label, combinations, shapes }: DangerByOpponent): boolean {
  if (label === "genbutsu") return true;
  const isOnlyPairWait = shapes.every(({ shape, combinations: count }) =>
    count === 0 || shape === "shanpon" || shape === "tanki",
  );
  return isOnlyPairWait && combinations <= LOW_RISK_COMBINATIONS;
}

/** 이번 타패를 포함해, 손에 있는 안전패로 버티는 턴 수 */
export function safeTurnsOf(discarded: TileKind, rest: TileKind[], dangers: Map<TileKind, DangerByOpponent[]>): SafeTurns {
  const isGenbutsu = (kind: TileKind) => dangers.get(kind)!.every(({ label }) => label === "genbutsu");
  const isLow = (kind: TileKind) => dangers.get(kind)!.every(isLowRisk);
  const turns = (isSafe: (kind: TileKind) => boolean) =>
    isSafe(discarded) ? 1 + rest.filter(isSafe).length : 0;
  return { genbutsu: turns(isGenbutsu), lowRisk: turns(isLow) };
}

/** 방총 확률의 추정 */
export function dealInRate({ label, shapes }: DangerByOpponent, turn: number): number {
  const raw = shapes.reduce((sum, { shape, combinations }) =>
    sum + combinations * (label === "honor" ? HONOR_DANGER_WEIGHT : DANGER_WEIGHT[shape]), 0);
  return Math.min(MAX_DEAL_IN, raw * Math.max(DANGER_TURN.min, DANGER_TURN.perTurn * turn));
}

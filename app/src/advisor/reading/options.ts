import { core } from "@core";
import type { PlayerView, TileFace, TileKind } from "@contract";
import { FUTURE_DEAL_IN, MIN_WALL_FOR_RIICHI } from "../constants";
import { KIND_COUNT, PLAYERS, countKinds, doraKindOf, faceOf, isRed, kindOf } from "../tiles";
import { type Graph, type GraphShared, createGraph, createGraphShared } from "./graph";
import type { MeldShape } from "./melds";
import { MODES, type Mode, type Model, QUIET, RIICHI_STICK, type Risk, THREAT, createModel } from "./model";
import NET from "./net.json";
import { type NetWeights, createNetLeaf, situationOf } from "./net";
import { type PlayoutResult, type RiichiChoice, playOut } from "./playout";
import { type Policy, solvePolicy } from "./policy";
import { averageOf, riskOf } from "./risk";
import TABLES from "./tables.json";
import { createWinPoints } from "./winPoints";

export type Settings = { reach: number; maxStates: number; depth: number; tenpaiDepth: number };
const SETTINGS: Settings = { reach: 1, maxStates: 300_000, depth: 1, tenpaiDepth: 1 };
/** オリているあいだの、一巡ごとの放銃の割合。リーチがなければ、オリた人の放銃はまれ。リーチがあれば、安全な牌があるときとないときの真ん中 */
const FOLD_RATES = [0.002, (FUTURE_DEAL_IN.foldLowRisk + FUTURE_DEAL_IN.foldNoSafeTile) / 2] as const;

/** 一つの図で比べる候補。callは鳴いて使う二枚で、鳴かないならnull。discardsは、何も切らないならnull */
export type Group = {
  call: { type: "pon" | "chi"; use: [TileKind, TileKind] } | null;
  discards: TileKind[] | null;
  graph: Graph;
  policy: Policy;
  model: Model;
};
/** 赤とツモ切りは区別しない。idは "discard:5p"、"pon:5z5z>discard:1p"、"pass" の形 */
export type Option = { id: string; group: Group; root: number; discard: TileKind | null };

const countsOf = (faces: readonly TileFace[]) => Uint8Array.from(countKinds(faces));
const shapeOf = ({ type, tiles }: PlayerView["hand"]["melds"][number]): MeldShape =>
  ({ type: type === "kakan" ? "minkan" : type, kind: Math.min(...tiles.map(kindOf)) });
const FIVES: readonly TileKind[] = [4, 13, 22];

/** 候補ごとに打ち方を決める。採点はしない */
export function optionsOf(view: PlayerView, { reach, maxStates, depth, tenpaiDepth }: Settings = SETTINGS): Option[] {
  const { me, dealer, roundWind, players, doraIndicators, respondingTo } = view;
  const held = [...view.hand.concealed, ...(view.drawn ? [view.drawn.tile] : [])];
  const ownMelds = view.hand.melds;
  const mine = [...held, ...ownMelds.flatMap(({ tiles }) => tiles)];
  const visible = [
    ...mine, ...doraIndicators,
    ...players.flatMap(({ river, melds }, player) => [...river.filter(({ calledBy }) => calledBy === null).map(({ tile }) => tile), ...(player === me ? [] : melds.flatMap(({ tiles }) => tiles))]),
  ];
  const unseen = Uint8Array.from(countsOf(visible), (count) => 4 - count);
  const seatWind = (me - dealer + 4) % 4;
  const isThreatened = players.some(({ riichi }, player) => player !== me && riichi.status !== "none");
  const river = players[me]!.river.map(({ tile }) => kindOf(tile));
  const melds = ownMelds.map(shapeOf);
  const heldCounts = countsOf(mine);
  const redShare = new Map(FIVES.flatMap((kind): [TileKind, number][] => {
    const isSeen = visible.includes(`0${faceOf(kind)[1]}` as TileFace);
    return isSeen || unseen[kind] === 0 ? [] : [[kind, 1 / unseen[kind]!]];
  }));
  const meldTiles = ownMelds.flatMap(({ tiles }) => tiles);
  const sharedWith = (taken: readonly TileFace[]) => createGraphShared(createWinPoints({
    seatWind, roundWind, doraIndicators, reds: new Set(held.filter(isRed).map(kindOf)),
    calledReds: [...meldTiles, ...taken].filter(isRed).length, called: countsOf([...meldTiles, ...taken]), held: heldCounts, redShare,
  }));
  const main = sharedWith([]);
  // 赤五を鳴くと、同じ形でも点が変わる。鳴かない図と点の表を分ける。
  const withTarget = respondingTo && isRed(respondingTo.tile) ? sharedWith([respondingTo.tile]) : main;
  const concealed = countsOf(held);
  const dora = new Uint8Array(KIND_COUNT);
  for (const indicator of doraIndicators) dora[doraKindOf(indicator)]!++;
  /** 今の捨て牌が待ちなら、ロンしなかった時点で同巡フリテンになる。鳴いて切っても解けない */
  const isMissing = view.furiten.temporary || (respondingTo !== null && completes(view, respondingTo.tile));
  // 宣言牌がロンされずに通れば、鳴いても見送ってもリーチは成立する。
  const isDeclaring = respondingTo !== null && players[respondingTo.from]!.riichi.status === "declared";

  const risks = new Map<number, Risk>();
  function riskAt(turn: number, mode: Mode): Risk {
    const key = turn * MODES + (isThreatened ? THREAT : mode);
    const found = risks.get(key);
    if (found) return found;
    const others = PLAYERS.filter((player) => player !== me);
    const risk = isThreatened || mode === QUIET ? riskOf(view, turn, null) : averageOf(others.map((player) => riskOf(view, turn, player)));
    risks.set(key, risk);
    return risk;
  }

  function groupOf(call: Group["call"], concealed: Uint8Array, groupMelds: MeldShape[], discards: TileKind[] | null, before: number): Group {
    const turn = river.length + (discards ? 1 : 0);
    const shared = call ? withTarget : main;
    const reds = [...mine, ...(call && respondingTo ? [respondingTo.tile] : [])].filter(isRed).map(kindOf);
    const model = createModel({
      tables: TABLES, unseen, before, wallCount: view.wallCount, turn,
      opponentTiles: players.reduce((sum, { melds }, player) => sum + (player === me ? 0 : 13 - 3 * melds.length), 0), seatWind, roundWind, honba: view.honba, deposits: view.deposits + Number(isDeclaring), isThreatened, river,
      isPassing: discards === null, isFuriten: isMissing && !view.drawn,
      canRiichi: view.scores[me]! >= RIICHI_STICK && view.wallCount >= MIN_WALL_FOR_RIICHI, riskNow: riskOf(view, turn, null), riskAt, foldRates: FOLD_RATES,
    });
    const whole = concealed.slice();
    for (const { tiles } of ownMelds) for (const tile of tiles) whole[kindOf(tile)]!++;
    if (call && respondingTo) for (const kind of [...call.use, kindOf(respondingTo.tile)]) whole[kind]!++;
    const graph = createGraph({ hand: { concealed, melds: groupMelds }, discards, unseen, reach, maxStates, depth, tenpaiDepth, seatWind, roundWind, shared });
    const policy = solvePolicy(graph, model, whole, createNetLeaf(graph, situationOf(model, dora, reds), NET satisfies NetWeights));
    return { call, discards, graph, policy, model };
  }
  const nameOf = (name: string, discard: TileKind | null) => (discard === null ? name : `${name}${name ? ">" : ""}discard:${faceOf(discard)}`);
  const optionsIn = (group: Group, name: string): Option[] => (group.discards ?? [null]).map((discard, root) => ({
    id: nameOf(name, discard), group, root, discard,
  }));
  const kindsIn = (concealed: Uint8Array, banned: number[] = []) => [...concealed.keys()].filter((kind) => concealed[kind]! > 0 && !banned.includes(kind));

  // 鳴いた直後の打牌では、喰い替えになる牌が手にあっても切れない。
  const legalKinds = new Set(view.legalActions.flatMap((action) => (action.type === "discard" ? [kindOf(action.tile)] : [])));
  if (!respondingTo) return optionsIn(groupOf(null, concealed, melds, [...legalKinds].sort((a, b) => a - b), 3), "");
  const target = kindOf(respondingTo.tile);
  const passes = optionsIn(groupOf(null, concealed, melds, null, ((me - respondingTo.from + 4) % 4) - 1), "pass");
  const calls = new Map(view.legalActions.flatMap((action) => {
    if (action.type !== "pon" && action.type !== "chi") return [];
    const use = action.use.map(kindOf).sort((a, b) => a - b) as [number, number];
    return [[`${action.type}:${use.map(faceOf).join("")}`, { type: action.type, use } as NonNullable<Group["call"]>]];
  }));
  return [...passes, ...[...calls].flatMap(([name, call]) => {
    const rest = concealed.slice();
    for (const kind of call.use) rest[kind]!--;
    const lowest = Math.min(target, ...call.use);
    const banned = [target];
    if (call.type === "chi" && target === lowest && target % 9 < 6) banned.push(target + 3);
    if (call.type === "chi" && target === lowest + 2 && target % 9 > 2) banned.push(target - 3);
    const discards = kindsIn(rest, banned);
    return discards.length === 0 ? [] : optionsIn(groupOf(call, rest, [...melds, { type: call.type, kind: lowest }], discards, 3), name);
  })];
}

/** この牌で和了の形になるか。役は問わない */
function completes({ hand }: PlayerView, tile: TileFace): boolean {
  const { standard, chiitoi, kokushi } = core.shanten({ ...hand, concealed: [...hand.concealed, tile] });
  return Math.min(standard, chiitoi ?? standard, kokushi ?? standard) < 0;
}

export function play({ group: { graph, policy, model }, root, discard }: Option, walls: number, seed: number, riichi: RiichiChoice = "free"): PlayoutResult {
  return playOut(graph, policy, model, { state: graph.rootIds[root]!, discard: discard ?? -1, riichi }, walls, seed);
}

/** 山を引かずに、解いた値だけで見た収支。並びを決めるのに使う */
export function solvedGain({ group: { graph, policy, model }, root, discard }: Option): number {
  const value = policy.startValue(graph.rootIds[root]!);
  if (discard === null) return value;
  const rate = model.riskNow.rate[discard]!;
  return (1 - rate) * value - rate * model.riskNow.loss[discard]!;
}

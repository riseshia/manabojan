import { core } from "@core";
import type { Action, Hand, PlayerIndex, PlayerView, RiverTile, TileFace } from "@contract";
import { kindOf, isMenzen, removeTiles, sortTiles, uniqueFaces } from "../tiles";

/** "123m0p1z" → ["1m", "2m", "3m", "0p", "1z"] */
export function parse(text: string): TileFace[] {
  return [...text.matchAll(/(\d+)([mpsz])/g)].flatMap(([, ranks, suit]) => [...ranks!].map((rank) => rank + suit));
}

type Position = {
  /** 동/남/서/북 순서. "*"는 바로 앞 패가 리치 선언패라는 뜻 */
  rivers: [string, string, string, string];
  hand: string;
  me: "東" | "南" | "西" | "北";
  dora: string;
  roundNumber?: 1 | 2 | 3 | 4;
  /** 동/남/서/북 순서 */
  scores?: [number, number, number, number];
  deposits?: number;
  drawn?: TileFace;
  /** 이 바람의 마지막 버림패에 응답한다 */
  respondTo?: "東" | "南" | "西" | "北";
};

const WINDS = ["東", "南", "西", "北"] as const;

/** 예문처럼 적은 국면을 PlayerView로 만든다. 울기가 없는 국면만 다룬다 */
export function positionView(position: Position): PlayerView {
  const { rivers, dora, roundNumber = 1, scores = [25000, 25000, 25000, 25000], deposits = 0, respondTo } = position;
  const dealer = (roundNumber - 1) as PlayerIndex;
  const playerAt = (wind: number) => ((dealer + wind) % 4) as PlayerIndex;
  const windOf = (player: number) => (player - dealer + 4) % 4;
  const me = playerAt(WINDS.indexOf(position.me));

  const riverOf = (wind: number): RiverTile[] =>
    [...rivers[wind]!.matchAll(/(\d)([mpsz])(\*?)/g)].map(([, rank, suit, star], turn) => ({
      tile: rank! + suit!, seq: turn * 4 + wind, tsumogiri: false, riichi: star === "*", calledBy: null,
    }));
  const all = sortTiles(parse(position.hand));
  const from = respondTo === undefined ? null : playerAt(WINDS.indexOf(respondTo));
  const drawnTile = from === null ? (position.drawn ?? parse(position.hand).at(-1)!) : null;
  const hand: Hand = { concealed: drawnTile ? removeTiles(all, [drawnTile]) : all, melds: [] };
  const last = from === null ? null : riverOf(windOf(from)).at(-1)!;
  const byPlayer = <T,>(create: (player: PlayerIndex) => T): [T, T, T, T] => [create(0), create(1), create(2), create(3)];
  const riverTotal = rivers.reduce((sum, _, wind) => sum + riverOf(wind).length, 0);

  return {
    ruleset: "tenhou-dan-east",
    decisionId: 0,
    me, dealer, roundWind: 0, roundNumber, honba: 0, deposits,
    scores: byPlayer((player) => scores[windOf(player)]!),
    wallCount: 70 - riverTotal - (from === null ? 1 : 0),
    doraIndicators: parse(dora),
    hand,
    drawn: drawnTile ? { tile: drawnTile, from: "wall" } : null,
    players: byPlayer((player) => {
      const river = riverOf(windOf(player));
      const isRiichi = river.some(({ riichi }) => riichi);
      return { river, melds: [], riichi: { status: isRiichi ? "accepted" : "none", double: false, ippatsu: false } };
    }),
    furiten: { discard: false, temporary: false, riichi: false },
    respondingTo: last && from !== null ? { from, tile: last.tile, kind: "discard", seq: last.seq } : null,
    legalActions: last ? callActions(hand, last.tile, (me - from! + 4) % 4 === 1) : discardActions(hand, drawnTile!),
    opponentStyles: byPlayer((player) => (player === me ? null : "hidden")),
  };
}

function discardActions(hand: Hand, drawn: TileFace): Action[] {
  const tiles = sortTiles([...hand.concealed, drawn]);
  return uniqueFaces(tiles).flatMap((tile): Action[] => {
    const rest = { ...hand, concealed: removeTiles(tiles, [tile]) };
    const discard = { type: "discard", tile, tsumogiri: tile === drawn } as const;
    const canRiichi = isMenzen(rest) && core.waits(rest).length > 0;
    return [{ ...discard, riichi: false }, ...(canRiichi ? [{ ...discard, riichi: true }] : [])];
  });
}

function callActions({ concealed }: Hand, called: TileFace, isNext: boolean): Action[] {
  const kind = kindOf(called);
  const pairs = concealed.flatMap((a, i) => concealed.slice(i + 1).map((b): [TileFace, TileFace] => [a, b]));
  const unique = [...new Map(pairs.map((pair) => [pair.join(), pair])).values()];
  const isRun = (kinds: number[]) => {
    const [a, b, c] = [...kinds].sort((x, y) => x - y);
    return a! < 27 && b === a! + 1 && c === a! + 2 && Math.floor(a! / 9) === Math.floor(c! / 9);
  };
  return [
    ...unique.filter((pair) => pair.every((tile) => kindOf(tile) === kind)).map((use): Action => ({ type: "pon", use })),
    ...unique.filter((pair) => isNext && isRun([kind, ...pair.map(kindOf)])).map((use): Action => ({ type: "chi", use })),
    { type: "pass" },
  ];
}

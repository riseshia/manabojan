import type { Action, Hand, Meld, PlayerView, RoundResult, WinValue } from "../contract/types.ts";
import { canonical } from "./compare.ts";
import { compareFaces, kindOf } from "./tiles.ts";

/** 계약에 없는 필드는 숨은 정보가 새는 통로가 될 수 있으므로, 빠진 필드뿐 아니라 남는 필드도 위반이다. */
function requireKeys(value: object, keys: readonly string[], where: string): string[] {
  const actual = Object.keys(value).sort().join(",");
  const expected = [...keys].sort().join(",");
  return actual === expected ? [] : [`${where}의 필드: ${actual} (계약: ${expected})`];
}

function requireSorted(faces: readonly string[], where: string): string[] {
  const isValid = faces.every((face) => /^([0-9][mps]|[1-7]z)$/.test(face));
  if (!isValid) return [`${where}의 패 표기: ${canonical(faces)}`];
  const isSorted = faces.every((face, index) => index === 0 || compareFaces(faces[index - 1]!, face) <= 0);
  return isSorted ? [] : [`${where}의 정렬: ${canonical(faces)}`];
}

function meldProblems(meld: Meld, where: string): string[] {
  const isQuad = meld.type === "minkan" || meld.type === "kakan" || meld.type === "ankan";
  const kinds = meld.tiles.map(kindOf);
  const isShapeValid = meld.type === "chi"
    ? kinds.length === 3 && kinds[1] === kinds[0]! + 1 && kinds[2] === kinds[0]! + 2
    : kinds.length === (isQuad ? 4 : 3) && new Set(kinds).size === 1;
  const isSourceValid = meld.type === "ankan"
    ? meld.calledTile === null && meld.from === null
    : meld.calledTile !== null && meld.tiles.includes(meld.calledTile) && meld.from !== null;
  return [
    ...requireKeys(meld, ["type", "tiles", "calledTile", "from", "seq"], where),
    ...requireSorted(meld.tiles, `${where}.tiles`),
    ...(isShapeValid ? [] : [`${where}의 모양: ${canonical(meld)}`]),
    ...(isSourceValid ? [] : [`${where}의 calledTile/from: ${canonical(meld)}`]),
    ...((meld.type === "kakan") === (meld.seq !== null) ? [] : [`${where}의 seq: ${canonical(meld)}`]),
  ];
}

export function handProblems(hand: Hand, where: string): string[] {
  return [
    ...requireKeys(hand, ["concealed", "melds"], where),
    ...requireSorted(hand.concealed, `${where}.concealed`),
    ...hand.melds.flatMap((meld, index) => meldProblems(meld, `${where}.melds[${index}]`)),
  ];
}

const ACTION_KEYS: Record<Action["type"], readonly string[]> = {
  discard: ["type", "tile", "tsumogiri", "riichi"],
  tsumo: ["type"],
  ankan: ["type", "kind"],
  kakan: ["type", "tile"],
  kyuushu: ["type"],
  ron: ["type"],
  pon: ["type", "use"],
  chi: ["type", "use"],
  minkan: ["type"],
  pass: ["type"],
};

export function legalProblems(legal: readonly Action[], where: string): string[] {
  const keys = legal.map(canonical);
  return [
    ...(new Set(keys).size === keys.length ? [] : [`${where}에 같은 행동이 중복: ${keys.join(" ")}`]),
    ...legal.flatMap((action) => [
      ...requireKeys(action, ACTION_KEYS[action.type] ?? [], `${where}.${action.type}`),
      ...("use" in action ? requireSorted(action.use, `${where}.${action.type}.use`) : []),
    ]),
  ];
}

const VIEW_KEYS = [
  "ruleset", "decisionId", "me", "roundWind", "roundNumber", "dealer", "honba", "deposits", "scores",
  "wallCount", "doraIndicators", "hand", "drawn", "players", "furiten", "respondingTo", "legalActions",
  "opponentStyles",
];

export function viewProblems(view: PlayerView): string[] {
  const isDeciding = view.legalActions.length > 0;
  const seqs = view.players.flatMap(({ river, melds }) => [
    ...river.map(({ seq }) => seq),
    ...melds.flatMap(({ seq }) => (seq === null ? [] : [seq])),
  ]);
  // 가깡에 응답하는 동안 seq가 후로에도 보이는지는 구현마다 다를 수 있다.
  const expectedSeqs = view.respondingTo?.kind === "kakan" ? new Set([...seqs, view.respondingTo.seq]) : new Set(seqs);
  return [
    ...requireKeys(view, VIEW_KEYS, "view"),
    ...handProblems(view.hand, "view.hand"),
    ...legalProblems(view.legalActions, "view.legalActions"),
    ...(isDeciding === (view.decisionId !== null) ? [] : [`decisionId ${view.decisionId}와 legalActions가 어긋남`]),
    ...(view.drawn ? requireKeys(view.drawn, ["tile", "from"], "view.drawn") : []),
    ...(view.respondingTo ? requireKeys(view.respondingTo, ["from", "tile", "kind", "seq"], "view.respondingTo") : []),
    ...requireKeys(view.furiten, ["discard", "temporary", "riichi"], "view.furiten"),
    ...view.players.flatMap((player, index) => [
      ...requireKeys(player, ["river", "melds", "riichi"], `view.players[${index}]`),
      ...requireKeys(player.riichi, ["status", "double", "ippatsu"], `view.players[${index}].riichi`),
      ...player.river.flatMap((tile) => requireKeys(tile, ["tile", "seq", "tsumogiri", "riichi", "calledBy"], "river")),
      ...player.melds.flatMap((meld) => meldProblems(meld, `view.players[${index}].melds`)),
    ]),
    ...(expectedSeqs.size === Math.max(-1, ...expectedSeqs) + 1 ? [] : [`공개 순번이 0부터 이어지지 않음: ${seqs.join(",")}`]),
  ];
}

export function winValueProblems(value: WinValue): string[] {
  return [
    ...requireKeys(value, ["ok", "yaku", "dora", "han", "yakuman", "fu", "fuItems", "limit", "points"], "WinValue"),
    ...requireKeys(value.dora, ["dora", "red", "ura"], "WinValue.dora"),
    ...value.fuItems.flatMap((item) => requireKeys(item, ["id", "fu", "kind"], "fuItems")),
  ];
}

export function resultProblems(result: RoundResult): string[] {
  const wins = result.outcome.type === "win" ? result.outcome.wins : [];
  return [
    ...requireKeys(result, ["outcome", "deltas", "scores", "deposits", "dealerContinues", "nextHonba"], "result"),
    ...wins.flatMap((win) => [
      ...requireKeys(win, ["winner", "from", "tile", "hand", "value", "uraIndicators", "pao", "payments"], "win"),
      ...handProblems(win.hand, "win.hand"),
      ...winValueProblems(win.value),
    ]),
  ];
}


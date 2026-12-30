import type { Action, Hand, Meld, PlayerView, RoundResult, WinValue } from "../contract/types.ts";
import { canonical } from "./compare.ts";
import { compareFaces, kindOf } from "./tiles.ts";

/** 契約にないフィールドは隠し情報が漏れる経路になりうるので、欠けたフィールドだけでなく余分なフィールドも違反。 */
function requireKeys(value: object, keys: readonly string[], where: string): string[] {
  const actual = Object.keys(value).sort().join(",");
  const expected = [...keys].sort().join(",");
  return actual === expected ? [] : [`${where}のフィールド: ${actual} (契約: ${expected})`];
}

function requireSorted(faces: readonly string[], where: string): string[] {
  const isValid = faces.every((face) => /^([0-9][mps]|[1-7]z)$/.test(face));
  if (!isValid) return [`${where}の牌表記: ${canonical(faces)}`];
  const isSorted = faces.every((face, index) => index === 0 || compareFaces(faces[index - 1]!, face) <= 0);
  return isSorted ? [] : [`${where}の整列: ${canonical(faces)}`];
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
    ...(isShapeValid ? [] : [`${where}の形: ${canonical(meld)}`]),
    ...(isSourceValid ? [] : [`${where}のcalledTile/from: ${canonical(meld)}`]),
    ...((meld.type === "kakan") === (meld.seq !== null) ? [] : [`${where}のseq: ${canonical(meld)}`]),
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
    ...(new Set(keys).size === keys.length ? [] : [`${where}に同じ行動が重複: ${keys.join(" ")}`]),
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
  // 加槓に応答する間、seqが副露にも見えるかは実装ごとに異なりうる。
  const expectedSeqs = view.respondingTo?.kind === "kakan" ? new Set([...seqs, view.respondingTo.seq]) : new Set(seqs);
  return [
    ...requireKeys(view, VIEW_KEYS, "view"),
    ...handProblems(view.hand, "view.hand"),
    ...legalProblems(view.legalActions, "view.legalActions"),
    ...(isDeciding === (view.decisionId !== null) ? [] : [`decisionId ${view.decisionId} とlegalActionsが食い違う`]),
    ...(view.drawn ? requireKeys(view.drawn, ["tile", "from"], "view.drawn") : []),
    ...(view.respondingTo ? requireKeys(view.respondingTo, ["from", "tile", "kind", "seq"], "view.respondingTo") : []),
    ...requireKeys(view.furiten, ["discard", "temporary", "riichi"], "view.furiten"),
    ...view.players.flatMap((player, index) => [
      ...requireKeys(player, ["river", "melds", "riichi"], `view.players[${index}]`),
      ...requireKeys(player.riichi, ["status", "double", "ippatsu"], `view.players[${index}].riichi`),
      ...player.river.flatMap((tile) => requireKeys(tile, ["tile", "seq", "tsumogiri", "riichi", "calledBy"], "river")),
      ...player.melds.flatMap((meld) => meldProblems(meld, `view.players[${index}].melds`)),
    ]),
    ...(expectedSeqs.size === Math.max(-1, ...expectedSeqs) + 1 ? [] : [`公開順番が0から連続していない: ${seqs.join(",")}`]),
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


import type { TileFace } from "@contract";
import type { MeldSceneTile, RiverSceneTile, SceneTile, SeatScene, Side, TableMark, TableScene, TableWin, WallSceneTile } from "../../table/types.ts";

export type DemoCase = { title: string; scene: TableScene; marks?: TableMark[]; wins?: TableWin[]; selectableKeys?: string[] };

const list = (text: string): TileFace[] => (text === "" ? [] : text.split(" "));

const hand = (id: string, text: string): SceneTile[] => list(text).map((face, index) => ({ key: `${id}-h${index}`, face }));
const hidden = (id: string, count: number): SceneTile[] => Array.from({ length: count }, (_, index) => ({ key: `${id}-h${index}`, face: null }));

/** *=リーチ宣言牌、_=ツモ切り、!=鳴かれた牌 */
const river = (id: string, text: string): RiverSceneTile[] =>
  list(text).map((token, index) => ({
    key: `${id}-r${index}`,
    face: token.slice(0, 2),
    sideways: token.includes("*"),
    isTsumogiri: token.includes("_"),
    isCalled: token.includes("!"),
  }));

/** -=横向き、+=加槓で重ねた牌、xx=裏向き */
const melds = (id: string, texts: string[]): SeatScene["melds"] =>
  texts.map((text, meldIndex) => ({
    key: `${id}-m${meldIndex}`,
    tiles: list(text).map((token, index): MeldSceneTile => ({
      key: `${id}-m${meldIndex}-${index}`,
      face: token.startsWith("xx") ? null : token.slice(0, 2),
      sideways: /[-+]/.test(token),
      isStacked: token.includes("+"),
    })),
  }));

const CLOCKWISE: Side[] = ["me", "left", "across", "right"];

/** openingは開門位置。ツモはそこから時計回りに進み、王牌はその手前7列 */
function wall(opening: number, drawn: number, rinshan: number, indicators: string): WallSceneTile[] {
  const faces = list(indicators);
  const live = 122 - drawn - rinshan;
  return Array.from({ length: 136 }, (_, index) => index)
    .filter((index) => index >= drawn && index < 136 - rinshan)
    // 嶺上牌は開門側の上段から取るので、最後の列だけ上下の順が逆になる
    .map((index) => {
      const isRinshanStack = index >= 132;
      const isUpper = isRinshanStack ? index % 2 === 1 : index % 2 === 0;
      const position = (opening + Math.floor(index / 2)) % 68;
      const fromEnd = 67 - Math.floor(index / 2);
      return {
        key: `w${index}`,
        side: CLOCKWISE[Math.floor(position / 17)]!,
        column: position % 17,
        layer: isUpper ? "upper" : "lower",
        isDeadWall: index >= drawn + live,
        face: isUpper ? (faces[fromEnd - 2] ?? null) : null,
      };
    });
}

type SeatInput = Partial<SeatScene> & Pick<SeatScene, "hand">;

function scene(seats: Record<Side, SeatInput>, rest: Partial<TableScene> & Pick<TableScene, "wall">, turn: Side = "me"): TableScene {
  const seat = (side: Side, name: string, wind: SeatScene["wind"]): SeatScene => ({
    name,
    wind,
    score: 25000,
    isDealer: wind === "東",
    isTurn: side === turn,
    riichi: "none",
    drawn: null,
    river: [],
    melds: [],
    ...seats[side],
  });
  return {
    seats: { me: seat("me", "あなた", "南"), right: seat("right", "下家", "西"), across: seat("across", "対面", "北"), left: seat("left", "上家", "東") },
    roundLabel: "東1局",
    wallCount: rest.wall.filter((tile) => !tile.isDeadWall).length,
    honba: 0,
    deposits: 0,
    ...rest,
  };
}

const drawn = (id: string, face: TileFace | null): SceneTile => ({ key: `${id}-drawn`, face });

const study = scene(
  {
    me: { hand: hand("me", "3m 4m 5m 7m 8m 2p 2p 3p 4p 0p 2s 6s 6s"), drawn: drawn("me", "7s"), river: river("me", "2z 4z 1m 9s 7z 6z_ 1s 8p_") },
    right: { hand: hidden("right", 13), score: 24000, riichi: "accepted", river: river("right", "9p 3z 1m 6s 8p 2z* 1z_ 4m_") },
    across: { hand: hidden("across", 13), river: river("across", "5z 9p 6z 1z 4z 1p 3s 1s") },
    left: { hand: hidden("left", 13), river: river("left", "4z 9s 1z 2z 1m 9m 7z 3z 5z") },
  },
  { wall: wall(46, 86, 0, "3z"), deposits: 1 },
);

const kans = scene(
  {
    me: { hand: hand("me", "5z"), drawn: drawn("me", "5z"), melds: melds("me", ["xx 1m 1m xx", "0p 5p- 5p+ 5p", "9s- 9s 9s 9s", "3z 3z 3z 3z-"]) },
    right: { hand: hidden("right", 1), drawn: drawn("right", null), melds: melds("right", ["2m- 2m 2m 2m", "3m 3m- 3m 3m", "4m 4m 4m 4m-", "xx 6m 6m xx"]) },
    across: { hand: hidden("across", 1), drawn: drawn("across", null), melds: melds("across", ["1p 1p- 1p+ 1p", "2p- 2p+ 2p 2p", "3p 3p 3p- 3p+", "4p 4p 4p 4p-"]) },
    left: { hand: hidden("left", 1), drawn: drawn("left", null), melds: melds("left", ["1s 1s 1s 1s-", "2s- 2s 2s 2s", "xx 3s 3s xx", "4s 4s- 4s 4s"]) },
  },
  { wall: wall(46, 60, 4, "3z 0m 7s 5z 1m") },
);

const mixedCalls = scene(
  {
    me: { hand: hand("me", "3m 4m 5m 6p 7p 8p 2s"), drawn: drawn("me", "2s"), melds: melds("me", ["6z 6z- 6z", "3s- 1s 2s"]), river: river("me", "9m 1p_ 4z 9p") },
    right: { hand: hidden("right", 10), melds: melds("right", ["0m- 4m 6m"]), river: river("right", "1z 6z! 9s 2p") },
    across: { hand: hidden("across", 4), melds: melds("across", ["7z 7z 7z-", "xx 8s 8s xx", "2m 2m- 2m+ 2m"]), river: river("across", "3s! 1m 0m! 8p_ 9p") },
    left: { hand: hidden("left", 7), melds: melds("left", ["1z- 1z 1z", "7p 7p- 7p"]), river: river("left", "7z! 2m! 3p 4s 6m_") },
  },
  { wall: wall(24, 78, 1, "9m 4p"), honba: 3, roundLabel: "東3局" },
  "right",
);

const LONG = "1m 2m 3m_ 4m_ 5m 6m 7m_ 8m* 9m_ 1p_ 2p_ 3p_ 4p_ 5p_ 6p_ 7p_ 8p_ 9p_ 1s_ 2s_ 3s_ 4s_";
const longRivers = scene(
  {
    me: { hand: hand("me", "1m 1m 2m 3m 4m 5m 6m 7m 8m 9m 9m 9m 5z"), drawn: drawn("me", "5z"), river: river("me", LONG), riichi: "accepted", score: 24000 },
    right: { hand: hidden("right", 13), river: river("right", LONG), riichi: "accepted", score: 24000 },
    across: { hand: hidden("across", 13), river: river("across", LONG), riichi: "accepted", score: 24000 },
    left: { hand: hidden("left", 13), river: river("left", LONG), riichi: "accepted", score: 103000 },
  },
  { wall: wall(8, 121, 0, "2z"), deposits: 4 },
);

const fullWall = scene(
  { me: { hand: hand("me", "1m 4m 9m 1p 0p 8p 2s 7s 9s 1z 3z 6z 7z") }, right: { hand: hidden("right", 13) }, across: { hand: hidden("across", 13) }, left: { hand: hidden("left", 13), drawn: drawn("left", null) } },
  { wall: wall(3, 53, 0, "4p") },
  "left",
);

const finished = scene(
  {
    me: { hand: hand("me", "3m 4m 5m 6p 7p 8p 2s 2s 6s 7s"), melds: melds("me", ["6z 6z- 6z"]), river: river("me", "9m 1p_ 4z 9p") },
    right: { hand: hand("right", "2p 3p 4p 0s 6s 7s 7m 8m 9m 3z 3z 5m 6m"), drawn: drawn("right", "7m"), riichi: "accepted", score: 32700, river: river("right", "1z 9s 2p 4z* 1s_") },
    across: { hand: hidden("across", 13), river: river("across", "3s 1m 8p_ 9p") },
    left: { hand: hand("left", "1s 1s 2s 3s 4s 7p 8p"), melds: melds("left", ["1z- 1z 1z", "7p 7p- 7p"]), score: -1200, river: river("left", "2m 3p 4s 6m_") },
  },
  { wall: wall(60, 90, 0, "3z") },
  "right",
);

export const DEMO_CASES: Record<string, DemoCase> = {
  study: { title: "例題の局面", scene: study },
  marks: {
    title: "強調と札",
    scene: study,
    marks: [
      { key: "me-h10", kind: "selected" },
      { key: "me-h10", kind: "discard", label: "推奨\n2位" },
      { key: "me-h11", kind: "discard", label: "推奨\n1位" },
      { key: "me-drawn", kind: "discard", label: "推奨\n3位" },
      { key: "right-r3", kind: "evidence", label: "現物" },
    ],
  },
  glow: {
    title: "四方の強調",
    scene: mixedCalls,
    marks: [
      { key: "me-h2", kind: "selected", label: "5萬", reading: "ウーワン" },
      { key: "me-h3", kind: "discard", label: "推奨" },
      { key: "me-h6", kind: "use" },
      { key: "me-r1", kind: "evidence", label: "根拠" },
      { key: "right-r1", kind: "evidence" },
      { key: "across-r3", kind: "evidence" },
      { key: "across-r4", kind: "target", label: "ポン" },
      { key: "left-r2", kind: "evidence" },
      { key: "left-r3", kind: "evidence" },
      { key: "right-r3", kind: "use" },
    ],
  },
  riichi: { title: "リーチ宣言で選べる牌だけ", scene: study, selectableKeys: ["me-h10", "me-h11", "me-h12"] },
  kans: { title: "全員が4つ副露、槓ドラ5枚", scene: kans },
  calls: { title: "副露と鳴かれた牌", scene: mixedCalls, marks: [{ key: "across-r4", kind: "target", label: "ポン" }, { key: "me-h5", kind: "use" }] },
  long: { title: "長い河と4人リーチ", scene: longRivers },
  opening: { title: "配牌の直後", scene: fullWall },
  finished: { title: "局の終わり", scene: finished },
  wins: { title: "ダブロン", scene: finished, wins: [{ side: "right", kind: "ron" }, { side: "left", kind: "ron" }] },
};

/** 手牌から1枚切って下家が引くまで。keyが同じ牌の動きを見る */
export function discardStep(from: TableScene, key: string): TableScene {
  const { me, right } = from.seats;
  const all = [...me.hand, ...(me.drawn ? [me.drawn] : [])];
  const tile = all.find((candidate) => candidate.key === key);
  if (!tile) return from;
  const next = from.wall.filter((candidate) => !candidate.isDeadWall)[0];
  const discarded: RiverSceneTile = { ...tile, sideways: false, isTsumogiri: tile.key === me.drawn?.key, isCalled: false };
  return {
    ...from,
    wall: from.wall.filter((candidate) => candidate !== next),
    wallCount: from.wallCount - 1,
    seats: {
      ...from.seats,
      me: { ...me, hand: all.filter((candidate) => candidate !== tile), drawn: null, river: [...me.river, discarded], isTurn: false },
      right: { ...right, drawn: next ? { key: next.key, face: null } : null, isTurn: true },
    },
  };
}

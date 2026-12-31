// 使い方: node src/styles/signs.ts <調整用のフォルダ> <確認用のフォルダ> <数える席のスタイル>。shownの牌譜を読み、リーチしていない相手がテンパイだった割合を公開情報の条件ごとに出す
import { join } from "node:path";
import { doraKindOf, isDragon, isHonor, kindOf } from "../../../core/tiles.ts";
import type { PlayerIndex, PlayerView, RiverTile, TileFace, TileKind } from "../../../core/contract.ts";
import { dangersOf } from "../danger.ts";
import { stateAfter } from "../decisions.ts";
import { type MatchRecord, filesIn, readJsonLines } from "../record.ts";
import { core } from "./fastCore.ts";

type Discard = RiverTile & { kind: TileKind; /** 鳴いた直後の打牌は、手出しでもツモ切りでもない */ from: "hand" | "draw" | "call" };
/** viewは見る人の視点で、targetの最後の打牌がその場で最も新しい河の牌になっている */
type Scene = { view: PlayerView; target: PlayerIndex; discards: Discard[]; doras: TileKind[] };
type Sign = { label: string; isOpenOnly?: true; holds: (scene: Scene) => boolean };

const LATE = 10;
const EARLY = 6;
const isMiddle = (kind: TileKind) => !isHonor(kind) && kind % 9 >= 3 && kind % 9 <= 5;
const isRed = (tile: TileFace) => tile[0] === "0";
const last = ({ discards }: Scene) => discards.at(-1)!;
const lastFew = ({ discards }: Scene, count: number) => (discards.length < count ? null : discards.slice(-count));
const isFromHand = ({ from }: Discard) => from === "hand";
const isDoraTile = ({ doras }: Scene, { kind, tile }: Pick<Discard, "kind" | "tile">) => doras.includes(kind) || isRed(tile);
const openMelds = ({ view, target }: Scene) => view.players[target].melds.filter(({ type }) => type !== "ankan");
const suitOf = (kind: TileKind) => Math.floor(kind / 9);

/** 最後の打牌が、ほかのリーチ者の現物でないか。skipSujiなら、スジの牌と字牌も安全に数える */
function isPushing({ view, target, discards }: Scene, skipSuji: boolean): boolean {
  const { kind, seq } = discards.at(-1)!;
  return view.players.some(({ river, riichi }, player) => {
    if (player === target || riichi.status === "none") return false;
    const declaredAt = river.find((tile) => tile.riichi)!.seq;
    const later = view.players.flatMap((other) => other.river).filter((tile) => tile.seq > declaredAt && tile.seq < seq);
    const safe = new Set([...river, ...later].map(({ tile }) => kindOf(tile)));
    if (safe.has(kind)) return false;
    if (!skipSuji) return true;
    if (isHonor(kind)) return false;
    return [-3, 3].some((offset) => Math.floor((kind % 9 + offset) / 9) === 0 && !safe.has(kind + offset));
  });
}

export const SIGNS: Record<string, Sign> = {
  draws3: { label: "直近3巡がすべてツモ切り", holds: (scene) => lastFew(scene, 3)?.every(({ from }) => from === "draw") ?? false },
  draws5: { label: "直近5巡がすべてツモ切り", holds: (scene) => lastFew(scene, 5)?.every(({ from }) => from === "draw") ?? false },
  hands3: { label: "直近3巡がすべて手出し", holds: (scene) => lastFew(scene, 3)?.every(isFromHand) ?? false },
  handAfterDraws: {
    label: "3巡以上ツモ切りのあと手出し",
    holds: (scene) => isFromHand(last(scene)) && (lastFew(scene, 4)?.slice(0, 3).every(({ from }) => from === "draw") ?? false),
  },
  lateMiddle: { label: "10巡目以降に4〜6を手出し", holds: (scene) => scene.discards.length >= LATE && isFromHand(last(scene)) && isMiddle(last(scene).kind) },
  lateHonor: { label: "10巡目以降に字牌を手出し", holds: (scene) => scene.discards.length >= LATE && isFromHand(last(scene)) && isHonor(last(scene).kind) },
  doraFromHand: { label: "ドラか赤を手出し", holds: (scene) => isFromHand(last(scene)) && isDoraTile(scene, last(scene)) },
  doraFromDraw: { label: "ドラか赤をツモ切り", holds: (scene) => last(scene).from === "draw" && isDoraTile(scene, last(scene)) },
  pairBroken: { label: "同じ牌を2巡続けて手出し", holds: (scene) => lastFew(scene, 2)?.every((each) => isFromHand(each) && each.kind === last(scene).kind) ?? false },
  shapeBroken: {
    label: "隣か一つ飛びの牌を2巡続けて手出し",
    holds: (scene) => {
      const [a, b] = lastFew(scene, 2) ?? [];
      if (!a || !b || !isFromHand(a) || !isFromHand(b) || isHonor(a.kind) || suitOf(a.kind) !== suitOf(b.kind)) return false;
      return [1, 2].includes(Math.abs(a.kind - b.kind));
    },
  },
  earlyMiddle: { label: "6巡目までに4〜6を2枚以上切った", holds: ({ discards }) => discards.slice(0, EARLY).filter(({ kind }) => isMiddle(kind)).length >= 2 },
  pushing: { label: "他家のリーチに現物でない牌を切った", holds: (scene) => isPushing(scene, false) },
  pushingHard: { label: "他家のリーチに無スジか片スジの数牌を切った", holds: (scene) => isPushing(scene, true) },
  yakuhaiMeld: {
    label: "役牌を鳴いている", isOpenOnly: true,
    holds: (scene) => {
      const { view, target } = scene;
      const yakuhai = [27 + ((target - view.dealer + 4) % 4), 27 + view.roundWind];
      return openMelds(scene).some(({ tiles }) => isDragon(kindOf(tiles[0]!)) || yakuhai.includes(kindOf(tiles[0]!)));
    },
  },
  doraMeld: {
    label: "鳴いたメンツにドラか赤が2枚以上", isOpenOnly: true,
    holds: (scene) => openMelds(scene).flatMap(({ tiles }) => tiles).filter((tile) => isDoraTile(scene, { tile, kind: kindOf(tile) })).length >= 2,
  },
  oneSuitMelds: {
    label: "2回以上鳴いて数牌が一色", isOpenOnly: true,
    holds: (scene) => {
      const suits = openMelds(scene).flatMap(({ tiles }) => tiles.map(kindOf)).filter((kind) => !isHonor(kind)).map(suitOf);
      return openMelds(scene).length >= 2 && new Set(suits).size === 1;
    },
  },
};
const NAMES = Object.keys(SIGNS);

export function sceneOf(view: PlayerView, target: PlayerIndex): Scene {
  const all = view.players.flatMap(({ river }) => river).sort((a, b) => a.seq - b.seq);
  const before = new Map(all.map((tile, index) => [tile.seq, all[index - 1]]));
  const discards = view.players[target].river.map((tile): Discard => ({
    ...tile, kind: kindOf(tile.tile),
    from: before.get(tile.seq)?.calledBy === target ? "call" : tile.tsumogiri ? "draw" : "hand",
  }));
  return { view, target, discards, doras: view.doraIndicators.map(doraKindOf) };
}

type Count = { all: number; tenpai: number; ronnable: number };
/** 対局 → 副露の数 → 巡目 → 条件(plainは何もない人、not:はその条件に当たらない人) */
type MatchCounts = Map<string, Count>;
const MELD_GROUPS = ["門前", "副露1", "副露2", "副露3以上"];
const MAX_TURN = 18;

function countMatch({ rounds, players }: MatchRecord, style: string): MatchCounts {
  const counts: MatchCounts = new Map();
  for (const { events } of rounds) {
    let state: ReturnType<typeof stateAfter> | null = null;
    for (const event of events) {
      state = stateAfter(state, event);
      if (event.type !== "discarded" || players[event.player] !== style || state.players[event.player].riichi.status !== "none") continue;
      const target = event.player;
      const viewer = ((target + 1) % 4) as PlayerIndex;
      const scene = sceneOf(core.viewFor(state, viewer), target);
      const { concealed, melds } = state.players[target];
      const isTenpai = core.shanten({ concealed, melds }).min === 0;
      const isRonnable = isTenpai && Object.keys(dangersOf({ state, player: viewer }).find(({ player }) => player === target)!.rons).length > 0;
      const group = Math.min(3, openMelds(scene).length);
      const held = NAMES.filter((name) => (group > 0 || !SIGNS[name]!.isOpenOnly) && SIGNS[name]!.holds(scene));
      const turn = Math.min(MAX_TURN, scene.discards.length);
      const labels = ["all", ...held, ...NAMES.filter((name) => !held.includes(name)).map((name) => `not:${name}`), ...(held.length === 0 ? ["plain"] : [])];
      for (const label of labels) {
        const key = `${group}/${turn}/${label}`;
        const known = counts.get(key) ?? { all: 0, tenpai: 0, ronnable: 0 };
        known.all++;
        known.tenpai += Number(isTenpai);
        known.ronnable += Number(isRonnable);
        counts.set(key, known);
      }
    }
  }
  return counts;
}

type Gap = { count: number; matches: number; rate: number; ronnable: number; base: number; diff: number; error: number };
/** 比べる相手がこれより少ない巡目は使わない */
const MIN_BASE = 30;

/** 巡目の構成をsignの側にそろえた、テンパイの割合の差。誤差は対局ごとのずれの和から求める */
export function gapOf(matches: MatchCounts[], group: number, sign: string, base: string): Gap {
  const total = (turn: number, label: string, key: keyof Count) => matches.reduce((sum, counts) => sum + (counts.get(`${group}/${turn}/${label}`)?.[key] ?? 0), 0);
  const turns = Array.from({ length: MAX_TURN }, (_, index) => {
    const turn = index + 1;
    const [count, baseCount] = [total(turn, sign, "all"), total(turn, base, "all")];
    return { turn, count, baseCount, rate: total(turn, sign, "tenpai") / count, baseRate: total(turn, base, "tenpai") / baseCount, ronnable: total(turn, sign, "ronnable") };
  }).filter(({ count, baseCount }) => count > 0 && baseCount >= MIN_BASE);
  const count = turns.reduce((sum, turn) => sum + turn.count, 0);
  const average = (of: (turn: (typeof turns)[number]) => number) => turns.reduce((sum, turn) => sum + (turn.count / count) * of(turn), 0);
  const shifts = matches.map((counts) => turns.reduce((sum, { turn, count: signCount, baseCount, rate, baseRate }) => {
    const [mine, others] = [counts.get(`${group}/${turn}/${sign}`), counts.get(`${group}/${turn}/${base}`)];
    const shift = (mine ? (mine.tenpai - rate * mine.all) / signCount : 0) - (others ? (others.tenpai - baseRate * others.all) / baseCount : 0);
    return sum + (signCount / count) * shift;
  }, 0));
  const [rate, baseRate] = [average((turn) => turn.rate), average((turn) => turn.baseRate)];
  return {
    count, matches: matches.filter((counts) => turns.some(({ turn }) => counts.has(`${group}/${turn}/${sign}`))).length,
    rate, base: baseRate, ronnable: average((turn) => turn.ronnable / turn.count), diff: rate - baseRate, error: Math.sqrt(shifts.reduce((sum, shift) => sum + shift ** 2, 0)),
  };
}

const [MIN_COUNT, MIN_MATCHES] = [100, 30];
const [Z95, Z99] = [1.96, 2.576];

export function verdictOf(tune: Gap, check: Gap): string {
  if ([tune, check].some(({ count, matches }) => count < MIN_COUNT || matches < MIN_MATCHES)) return "数が足りない";
  const isBig = check.diff >= 0.05 || check.rate >= check.base * 1.5;
  if (tune.diff - Z99 * tune.error > 0 && check.diff - Z95 * check.error > 0 && isBig) return "使える";
  if (tune.diff + Z99 * tune.error < 0 && check.diff + Z95 * check.error < 0) return "逆(テンパイが少ない)";
  return "使えない";
}

if (import.meta.main) {
  const [tuneDir, checkDir, style] = process.argv.slice(2) as [string, string, string];
  const read = (directory: string) => filesIn(join(directory, "shown")).flatMap((file) => readJsonLines<MatchRecord>(file).map((match) => countMatch(match, style)));
  const [tune, check] = [read(tuneDir), read(checkDir)];
  const percent = (value: number) => (value * 100).toFixed(1);
  const both = (of: (gap: Gap) => string, gaps: Gap[]) => gaps.map(of).join(" / ");
  console.log(`${style}。各欄は調整用 / 確認用、割合は%、±は95%区間の幅\n`);
  for (const [group, name] of MELD_GROUPS.entries()) {
    console.log(`### ${name}\n\n| 巡目 | テンパイの割合 | ロンできる割合 | 回数 |\n|---|---:|---:|---:|`);
    for (const [from, to] of [[1, 3], [4, 6], [7, 9], [10, 12], [13, 15], [16, 18]] as const) {
      const sums = [...tune, ...check].reduce((sum, counts) => {
        for (let turn = from; turn <= to; turn++) {
          const count = counts.get(`${group}/${turn}/all`);
          if (count) for (const key of ["all", "tenpai", "ronnable"] as const) sum[key] += count[key];
        }
        return sum;
      }, { all: 0, tenpai: 0, ronnable: 0 });
      if (sums.all > 0) console.log(`| ${from}〜${to} | ${percent(sums.tenpai / sums.all)} | ${percent(sums.ronnable / sums.all)} | ${sums.all} |`);
    }
    console.log("\n| 気配 | テンパイ | ロンできる | 何もない同じ巡目 | 差 | 当たらない人全部との差 | 回数 | 判定 |\n|---|---:|---:|---:|---:|---:|---:|---|");
    for (const sign of NAMES) {
      const gaps = [tune, check].map((matches) => gapOf(matches, group, sign, "plain"));
      if (gaps[0]!.count + gaps[1]!.count === 0) continue;
      const others = [tune, check].map((matches) => gapOf(matches, group, sign, `not:${sign}`));
      const diff = (gap: Gap) => `${gap.diff > 0 ? "+" : ""}${percent(gap.diff)}±${percent(Z95 * gap.error)}`;
      console.log(`| ${SIGNS[sign]!.label} | ${both(({ rate }) => percent(rate), gaps)} | ${both(({ ronnable }) => percent(ronnable), gaps)} | ${both(({ base }) => percent(base), gaps)} | ${both(diff, gaps)} | ${both(diff, others)} | ${both(({ count }) => String(count), gaps)} | ${verdictOf(gaps[0]!, gaps[1]!)} |`);
    }
    console.log("");
  }
}

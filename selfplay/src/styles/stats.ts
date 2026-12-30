import { readdirSync } from "node:fs";
import { join } from "node:path";
import { isMenzen } from "../../../bakeoff/claude/tiles.ts";
import type { PlayerIndex, WinRecord, YakuId } from "../../../bakeoff/contract/types.ts";
import { stateAfter } from "../decisions.ts";
import { type RoundRecord, readJsonLines } from "../record.ts";
import { core } from "./fastCore.ts";
import type { StyleMatch } from "./run.ts";

/** 비율은 [분자, 분모]로 더해 두고 마지막에 나눈다 */
type Sums = Record<string, [count: number, of: number]>;
type Metric = { value: number; low: number; high: number; count: number; of: number; /** 기준 엔진과의 차이의 99% 구간이 0을 벗어났는가 */ differs: "up" | "down" | null };
export type StyleReport = { style: string; matches: number; wins: number; metrics: Record<string, Metric> };

export const YAKU_GROUPS: Record<string, YakuId[]> = {
  riichi: ["riichi", "doubleRiichi"], pinfu: ["pinfu"], tanyao: ["tanyao"],
  yakuhai: ["yakuhaiSeat", "yakuhaiRound", "yakuhaiHaku", "yakuhaiHatsu", "yakuhaiChun"],
  menzenTsumo: ["menzenTsumo"], ippatsu: ["ippatsu"], iipeikou: ["iipeikou", "ryanpeikou"], flush: ["honitsu", "chinitsu"], toitoi: ["toitoi"], chiitoitsu: ["chiitoitsu"],
  straight: ["sanshokuDoujun", "ittsuu"], outside: ["chanta", "junchan"], sanankou: ["sanankou"],
};
/** 드문 역은 한쪽이 0회이기만 해도 오차 범위가 0으로 좁아져 다르다고 나온다. 두 쪽 모두 이만큼은 나올 만할 때만 견준다 */
const MIN_EXPECTED = 10;
const HAN_STEPS = [[1, 1], [2, 2], [3, 3], [4, 4], [5, 99]] as const;

export function readMatches(directory: string): StyleMatch[] {
  return readdirSync(directory).filter((name) => /^play-\d+\.jsonl\.gz$/.test(name)).sort()
    .flatMap((name) => readJsonLines<StyleMatch>(join(directory, name)));
}

export function pointsOf({ value: { points } }: WinRecord): number {
  if ("ron" in points) return points.ron;
  return points.fromDealer === null ? points.fromNonDealer * 3 : points.fromDealer + points.fromNonDealer * 2;
}

/** 그 국에서 사람마다 한 일. closedTenpai는 울지 않고 텐파이인 채로 패를 버린 적이 있는가 */
function roundFacts({ events }: RoundRecord) {
  const facts = ([0, 1, 2, 3] as const).map(() => ({ riichi: false, called: false, closedTenpai: false, kans: 0 }));
  let state: ReturnType<typeof stateAfter> | null = null;
  for (const event of events) {
    state = stateAfter(state, event);
    if (event.type === "discarded") {
      const fact = facts[event.player]!;
      const { concealed, melds } = state.players[event.player];
      if (event.riichi) fact.riichi = true;
      if (!fact.closedTenpai && isMenzen({ concealed, melds }) && core.shanten({ concealed, melds }).min === 0) fact.closedTenpai = true;
    }
    if (event.type === "called") {
      facts[event.player]!.called = true;
      if (event.meld.type === "minkan") facts[event.player]!.kans++;
    }
    if (event.type === "ankanDeclared" || event.type === "kakanDeclared") facts[event.player]!.kans++;
  }
  return facts;
}

export function sumsOf(match: StyleMatch): { style: string; sums: Sums }[] {
  const seats = match.players.map((style) => ({ style, sums: {} as Sums }));
  const add = (seat: number, name: string, count: number | boolean, of: number | boolean = 1) => {
    const known = (seats[seat]!.sums[name] ??= [0, 0]);
    known[0] += Number(count);
    known[1] += Number(of);
  };
  match.standings.forEach(({ player }, index) => {
    add(player, "rank", index + 1);
    for (const place of [1, 2, 3, 4]) add(player, `place${place}`, index + 1 === place);
  });
  for (const { player, decisions } of match.tallies) add(player, "deviation", match.deviations.filter((d) => d.player === player).length, decisions);
  for (const round of match.rounds) {
    const facts = roundFacts(round);
    const last = round.events.at(-1)!;
    if (last.type !== "roundEnded") throw new Error("끝나지 않은 국이다");
    const { outcome } = last.result;
    const wins = outcome.type === "win" ? outcome.wins : [];
    for (const player of [0, 1, 2, 3] as PlayerIndex[]) {
      const { riichi, called, closedTenpai, kans } = facts[player]!;
      const win = wins.find(({ winner }) => winner === player);
      const losses = wins.filter(({ from }) => from === player);
      add(player, "winRate", !!win);
      add(player, "dealInRate", losses.length > 0);
      if (losses.length > 0) add(player, "lossPoints", losses.reduce((sum, loss) => sum + pointsOf(loss), 0));
      add(player, "riichiRate", riichi);
      add(player, "callRate", called);
      add(player, "damaRate", closedTenpai && !riichi);
      add(player, "damaShare", closedTenpai && !riichi, closedTenpai);
      add(player, "kans", kans);
      add(player, "gain", last.result.deltas[player]);
      if (outcome.type === "exhaustive") add(player, "drawTenpai", outcome.tenpai[player]!);
      if (!win) continue;
      const { value, hand } = win;
      add(player, "winPoints", pointsOf(win));
      add(player, "tsumo", win.from === null);
      const isClosed = isMenzen(hand);
      add(player, "winRiichi", isClosed && riichi);
      add(player, "winDama", isClosed && !riichi);
      add(player, "winOpen", !isClosed);
      add(player, "dora", value.dora.dora + value.dora.red + value.dora.ura);
      for (const [name, ids] of Object.entries(YAKU_GROUPS)) add(player, `yaku:${name}`, value.yaku.some(({ id }) => ids.includes(id)));
      if (value.yakuman > 0) add(player, "yakuman", 1, 0);
      for (const [from, to] of HAN_STEPS) add(player, `han${from}`, value.yakuman > 0 ? from === 5 : value.han >= from && value.han <= to);
    }
  }
  return seats;
}

/** 대국 단위로 다시 뽑아 오차를 잰다. 한 대국의 국들은 서로 얽혀 있다 */
export function report(matches: StyleMatch[], resamples = 2000): { styles: StyleReport[]; pairs: { a: string; b: string; differing: string[] }[] } {
  const names = ["base", ...new Set(matches.flatMap(({ players }) => players))].filter((name, index, all) => all.indexOf(name) === index);
  const perMatch = matches.map((match) => {
    const merged = new Map<string, Sums>();
    for (const { style, sums } of sumsOf(match)) {
      const known = merged.get(style) ?? {};
      for (const [metric, [count, of]] of Object.entries(sums)) known[metric] = [(known[metric]?.[0] ?? 0) + count, (known[metric]?.[1] ?? 0) + of];
      merged.set(style, known);
    }
    return merged;
  });
  const metrics = [...new Set(perMatch.flatMap((seats) => [...seats.values()].flatMap(Object.keys)))].filter((name) => name !== "yakuman");
  let seed = 11;
  const random = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 2 ** 32;
  const draws = Array.from({ length: resamples }, () => perMatch.map(() => Math.floor(random() * perMatch.length)));
  const quantile = (sorted: number[], at: number) => sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * at))]!;

  const table = new Map<string, { value: number; count: number; of: number; samples: number[] }>();
  for (const style of names) for (const metric of metrics) {
    const pairs = perMatch.map((seats) => seats.get(style)?.[metric] ?? [0, 0]);
    const total = (indexes: Iterable<number>) => {
      let [count, of] = [0, 0];
      for (const i of indexes) { count += pairs[i]![0]!; of += pairs[i]![1]!; }
      return { count, of };
    };
    const all = total(pairs.keys());
    table.set(`${style}/${metric}`, { ...all, value: all.count / all.of, samples: draws.map((draw) => { const { count, of } = total(draw); return count / of; }) });
  }
  const direction = (a: string, b: string, metric: string): Metric["differs"] => {
    const [left, right] = [table.get(`${a}/${metric}`)!, table.get(`${b}/${metric}`)!];
    const pooled = (left.count + right.count) / (left.of + right.of);
    if (metric.startsWith("yaku:") && pooled * Math.min(left.of, right.of) < MIN_EXPECTED) return null;
    const gaps = left.samples.map((value, i) => value - right.samples[i]!).filter(Number.isFinite).sort((x, y) => x - y);
    if (gaps.length === 0) return null;
    return quantile(gaps, 0.005) > 0 ? "up" : quantile(gaps, 0.995) < 0 ? "down" : null;
  };
  const styles = names.map((style): StyleReport => ({
    style,
    matches: table.get(`${style}/rank`)!.of,
    wins: table.get(`${style}/winRate`)!.count,
    metrics: Object.fromEntries(metrics.map((metric) => {
      const { value, count, of, samples } = table.get(`${style}/${metric}`)!;
      const sorted = samples.filter(Number.isFinite).sort((a, b) => a - b);
      return [metric, { value, count, of, low: quantile(sorted, 0.025), high: quantile(sorted, 0.975), differs: style === "base" ? null : direction(style, "base", metric) }];
    })),
  }));
  const pairs = names.flatMap((a, i) => names.slice(i + 1).map((b) => ({ a, b, differing: metrics.filter((metric) => metric !== "deviation" && direction(a, b, metric)) })));
  return { styles, pairs };
}

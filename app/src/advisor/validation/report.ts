import { CURRENT_ROUND_WEIGHT } from "../constants";
import { placeChances } from "../scoring";
import type { AttackRecord } from "./attack";
import type { DangerRecord } from "./danger";
import type { ConsistencyRecord } from "./consistency";
import type { ForecastRecord, PlaceRecord } from "./forecast";
import type { HazardRecord } from "./hazard";
import type { RoundRecord } from "./match";
import type { ShapeRecord } from "./shape";

const mean = (values: number[]) => values.reduce((sum, value) => sum + value, 0) / Math.max(1, values.length);
export const standardError = (values: number[]) => {
  const average = mean(values);
  return Math.sqrt(mean(values.map((value) => (value - average) ** 2)) / Math.max(1, values.length - 1));
};
const withError = (values: number[]) => `${mean(values).toFixed(1)}±${standardError(values).toFixed(1)}`;

export function report(mode: string, records: unknown[], options: Record<string, string>): void {
  if (mode === "attack") reportAttack(records as AttackRecord[], Number(options.show ?? 10));
  if (mode === "consistency") reportConsistency(records as ConsistencyRecord[][]);
  if (mode === "forecast") reportForecast(records as ForecastRecord[]);
  if (mode === "place") reportPlace(records as PlaceRecord[]);
  if (mode === "danger") reportDanger(records as DangerRecord[]);
  if (mode === "hazard") reportHazard(records as HazardRecord[]);
  if (mode === "match") reportMatch(records as RoundRecord[][]);
  if (mode === "shape") reportShape((records as ShapeRecord[]).flat());
}

function reportShape(records: ShapeRecord): void {
  const bins = [0, 5, 9, 13, 17, 21, 26, 32, 40, 50, 200];
  for (const shanten of [0, 1, 2, 3, 4]) {
    const all = records.filter((record) => record.shanten === shanten);
    const arrived = all.filter(({ hasArrived }) => hasArrived);
    console.log(`${shanten}샹텐: 막 들어왔을 때 유효패 ${mean(arrived.map(({ width }) => width)).toFixed(1)}장, 전체 평균 ${mean(all.map(({ width }) => width)).toFixed(1)}장`);
    const linked = arrived.filter(({ previousWidth, width }) => previousWidth > 0 && width > 0);
    const before = linked.map(({ previousWidth }) => Math.log(previousWidth));
    const after = linked.map(({ width }) => Math.log(width));
    const [x, y] = [mean(before), mean(after)];
    const slope = mean(before.map((value, i) => (value - x) * (after[i]! - y))) / mean(before.map((value) => (value - x) ** 2));
    console.log(`   앞 샹텐의 유효패가 1% 넓으면 여기서 ${slope.toFixed(2)}% 넓다 (n=${linked.length})`);
    if (shanten === 0) continue;
    for (let i = 1; i < bins.length; i++) {
      const group = all.filter(({ width }) => width >= bins[i - 1]! && width < bins[i]!);
      if (group.length < 20) continue;
      const count = group.reduce((sum, record) => sum + record.upgradeCount, 0);
      const widened = group.reduce((sum, record) => sum + record.upgradeCount * record.upgradedWidth, 0) / Math.max(1, count);
      console.log(`   유효패 ${bins[i - 1]}~${bins[i]! - 1}장(평균 ${mean(group.map(({ width }) => width)).toFixed(1)}, n=${group.length}): 넓어지는 쯔모 ${mean(group.map(({ upgradeCount, unseen }) => upgradeCount / unseen)).toFixed(3)}, 넓어진 뒤 ${widened.toFixed(1)}장`);
    }
  }
}

function reportHazard(records: HazardRecord[]): void {
  const all = records.flat();
  const rate = (group: HazardRecord, key: "dealtIn" | "othersWon") => mean(group.map((each) => each[key])).toFixed(3);
  for (const threats of [0, 1, 2]) {
    const group = all.filter((each) => each.threats === threats);
    console.log(`상대 리치 ${threats}명 (n=${group.length}): 내 방총 ${rate(group, "dealtIn")}` +
      ` (리치한 내 손 ${rate(group.filter(({ isRiichi }) => isRiichi), "dealtIn")}), 남의 화료 ${rate(group, "othersWon")},` +
      ` 평균 실점 ${mean(group.filter(({ dealtIn }) => dealtIn).map(({ lost }) => lost)).toFixed(0)}`);
    for (let turn = 1; turn <= 18; turn++) {
      const at = group.filter((each) => each.turn === turn);
      if (at.length > 30) console.log(`   ${turn}순 방총 ${rate(at, "dealtIn")} 남의 화료 ${rate(at, "othersWon")} (n=${at.length})`);
    }
  }
}

function reportAttack(records: AttackRecord[], show: number): void {
  const groups: [string, (record: AttackRecord) => boolean][] = [
    ["전체", () => true],
    ...[0, 1, 2, 3, 4].map((shanten): [string, (record: AttackRecord) => boolean] =>
      [`${shanten}샹텐`, (record) => (shanten === 4 ? record.shanten >= 4 : record.shanten === shanten)]),
  ];
  console.log("손실 = 최선 타패 대비 국당 평균 득점 손실(점), ±표준오차");
  for (const [name, isIn] of groups) {
    const group = records.filter(isIn);
    if (group.length === 0) continue;
    const losses = (who: "engine" | "simple") => group.map((record) => record[who].loss);
    const backs = (who: "engine" | "simple") => group.filter((record) => record[who].isShantenBack).length;
    console.log(`${name.padEnd(5)} n=${group.length} 최선EV ${mean(group.map(({ results }) => results[0]!.ev)).toFixed(0)}` +
      ` | 엔진 ${withError(losses("engine"))} 최악 ${Math.max(...losses("engine")).toFixed(0)} 후퇴 ${backs("engine")}` +
      ` | 단순 ${withError(losses("simple"))} 최악 ${Math.max(...losses("simple")).toFixed(0)}` +
      ` | 후퇴금지최선 ${withError(group.map(({ bestForward }) => bestForward.loss))}` +
      ` | 엔진-단순 ${withError(group.map(({ engine, simple }) => engine.loss - simple.loss))}`);
  }
  console.log(`계산 시간 최대 ${Math.max(...records.map(({ elapsed }) => elapsed)).toFixed(0)}ms`);
  console.log("\n엔진이 가장 많이 잃은 국면");
  for (const record of [...records].sort((a, b) => b.engine.loss - a.engine.loss).slice(0, show)) {
    const detail = record.results.slice(0, 4).concat(record.results.filter(({ tile }, i) => i >= 4 && [record.engine.tile, record.simple.tile].includes(tile)))
      .map(({ tile, ev, winRate, averageWin }) => `${tile}:${ev.toFixed(0)}(${(winRate * 100).toFixed(0)}%×${averageWin.toFixed(0)})`);
    console.log(`seed ${record.seed} ${record.turn}순 ${record.shanten}샹텐 ${record.hand}\n   엔진 ${record.engine.tile} -${record.engine.loss.toFixed(0)}` +
      `${record.engine.isShantenBack ? " 후퇴" : ""} / 단순 ${record.simple.tile} -${record.simple.loss.toFixed(0)} | ${detail.join(" ")}`);
  }
}

function reportMatch(rounds: RoundRecord[][]): void {
  const names = rounds[0]!.map(({ player }) => player);
  const recordsOf = (name: string) => rounds.map((round) => round.find(({ player }) => player === name)!);
  const percent = (values: number[]) => `${(mean(values) * 100).toFixed(1)}±${(standardError(values) * 100).toFixed(1)}%`;
  console.log(`${rounds.length}국, ±표준오차. 상대 셋은 simpleCpu`);
  for (const name of names) {
    const own = recordsOf(name);
    const average = (total: (record: RoundRecord) => number, count: (record: RoundRecord) => number) =>
      (own.reduce((sum, record) => sum + total(record), 0) / Math.max(1, own.reduce((sum, record) => sum + count(record), 0))).toFixed(0);
    console.log(`${name.padEnd(7)} 국당 ${withError(own.map(({ gain }) => gain))} | 화료 ${percent(own.map(({ won }) => won))}` +
      ` | 방총 ${percent(own.map(({ dealtIn }) => dealtIn))} | 평균 화료 ${average(({ winPoints }) => winPoints, ({ won }) => won)}` +
      ` 평균 방총 ${average(({ lostPoints }) => lostPoints, ({ dealtIn }) => dealtIn)}` +
      ` | 리치 ${percent(own.map(({ riichi }) => riichi))} 후로 ${percent(own.map(({ called }) => called))}`);
  }
  for (const name of names.slice(1)) {
    const [base, other] = [recordsOf(names[0]!), recordsOf(name)];
    console.log(`${names[0]} - ${name}: 국당 ${withError(base.map(({ gain }, i) => gain - other[i]!.gain))}`);
  }
  const exposures = recordsOf(names[0]!).flatMap((record) => record.exposures);
  const show = (name: string, group: typeof exposures) => {
    if (group.length === 0) return;
    console.log(`${name}: ${group.length}번, 예측 방총률 ${percent(group.map(({ predicted }) => predicted))}, 실제 ${percent(group.map(({ actual }) => actual))}`);
  };
  for (const plan of ["push", "detour", "fold"] as const) {
    show(`리치 상대 타패 ${plan}`, exposures.filter((exposure) => exposure.riichi > 0 && exposure.plan === plan));
  }
  show("리치자 둘 이상", exposures.filter(({ riichi }) => riichi >= 2));
  show("리치 없이 3부로 이상", exposures.filter(({ riichi, melds }) => riichi === 0 && melds >= 3));
}

function reportDanger(records: DangerRecord[]): void {
  const discards = records.flatMap((record) => record.discards);
  const show = (name: string, group: typeof discards) => {
    if (group.length < 50) return;
    console.log(`${name.padEnd(22)} n=${group.length} 예측 ${(mean(group.map(({ predicted }) => predicted)) * 100).toFixed(1)}%` +
      ` 실제 ${(mean(group.map(({ actual }) => actual)) * 100).toFixed(1)}±${(standardError(group.map(({ actual }) => actual)) * 100).toFixed(1)}%`);
  };
  show("전체", discards);
  for (const label of ["genbutsu", "suji", "kabe", "katasuji", "musuji", "honor"]) {
    for (const [low, high] of [[0, 0], [1, 6], [7, 14], [15, 22], [23, 28], [29, 99]] as const) {
      show(`${label} ${low}~${high}가지`, discards.filter((each) => each.label === label && each.combinations >= low && each.combinations <= high));
    }
  }
  for (const [low, high] of [[1, 6], [7, 9], [10, 12], [13, 15], [16, 18]] as const) {
    show(`무스지 ${low}~${high}순`, discards.filter(({ label, turn }) => label === "musuji" && turn >= low && turn <= high));
  }
  const wins = records.flatMap(({ riichiWins }) => riichiWins);
  for (const hasRival of [false, true]) {
    const group = wins.filter((win) => win.hasRival === hasRival);
    const tsumo = group.filter(({ isTsumo }) => isTsumo).length;
    console.log(`리치 화료(${hasRival ? "다른 리치 있음" : "나만 리치"}) 론 ${group.length - tsumo} : 쯔모 ${tsumo}`);
  }
}

const BUCKETS = [0, 0.02, 0.05, 0.1, 0.15, 0.2, 0.3, 0.4, 0.5, 0.6, 0.8, 1.01];

/** "20~30%라고 했을 때 실제로 몇 %였나" */
function reportBuckets(name: string, pairs: { predicted: number; actual: number }[]): void {
  console.log(`${name}: n=${pairs.length}, 예측 평균 ${(mean(pairs.map(({ predicted }) => predicted)) * 100).toFixed(1)}%, 실제 ${(mean(pairs.map(({ actual }) => actual)) * 100).toFixed(1)}%`);
  for (let i = 1; i < BUCKETS.length; i++) {
    const group = pairs.filter(({ predicted }) => predicted >= BUCKETS[i - 1]! && predicted < BUCKETS[i]!);
    if (group.length < 20) continue;
    const actual = group.map((pair) => pair.actual);
    console.log(`   ${Math.round(BUCKETS[i - 1]! * 100)}~${Math.min(100, Math.round(BUCKETS[i]! * 100))}%: 예측 ${(mean(group.map(({ predicted }) => predicted)) * 100).toFixed(1)}` +
      ` 실제 ${(mean(actual) * 100).toFixed(1)}±${(standardError(actual) * 100).toFixed(1)} (n=${group.length})`);
  }
}

function reportForecast(records: ForecastRecord[]): void {
  const pairs = (key: "win" | "dealIn" | "top", actual: "won" | "dealtIn" | "topped", group = records) =>
    group.map((record) => ({ predicted: record.predicted[key], actual: record[actual] }));
  reportBuckets("화료율", pairs("win", "won"));
  reportBuckets("화료율(1위 행동)", pairs("win", "won", records.filter(({ isTop }) => isTop)));
  reportBuckets("화료율(무작위 행동)", pairs("win", "won", records.filter(({ isTop }) => !isTop)));
  for (const plan of ["build", "push", "detour", "fold"]) reportBuckets(`화료율(${plan})`, pairs("win", "won", records.filter((each) => each.plan === plan)));
  for (const shanten of [0, 1, 2, 3, 4]) reportBuckets(`화료율(${shanten}샹텐)`, pairs("win", "won", records.filter((each) => each.shanten === shanten)));
  reportBuckets("방총률", pairs("dealIn", "dealtIn"));
  for (const plan of ["build", "push", "detour", "fold"]) reportBuckets(`방총률(${plan})`, pairs("dealIn", "dealtIn", records.filter((each) => each.plan === plan)));
  reportBuckets("1등 확률", pairs("top", "topped"));
  const won = records.filter(({ won: hasWon, predicted }) => hasWon && predicted.points !== null);
  for (const [name, key, edges] of [["평균 타점", "points", [0, 2500, 4000, 5500, 7500, 99999]], ["평균 판수", "han", [0, 2, 3, 4, 5, 99]]] as const) {
    console.log(`${name}: 예측 ${mean(won.map(({ predicted }) => predicted[key]!)).toFixed(2)}, 실제 ${withError(won.map((record) => record[key]!))} (n=${won.length})`);
    for (let i = 1; i < edges.length; i++) {
      const group = won.filter(({ predicted }) => predicted[key]! >= edges[i - 1]! && predicted[key]! < edges[i]!);
      if (group.length < 20) continue;
      console.log(`   ${edges[i - 1]}~${edges[i]}: 예측 ${mean(group.map(({ predicted }) => predicted[key]!)).toFixed(2)} 실제 ${withError(group.map((record) => record[key]!))} (n=${group.length})`);
    }
  }
  const ids = [...new Set(won.flatMap(({ predicted, yaku }) => [...predicted.yaku.map(({ id }) => id as string), ...yaku]))];
  const listed = won.filter(({ predicted }) => predicted.yaku.length > 0);
  for (const id of ids) {
    const predicted = listed.map((record) => record.predicted.yaku.find((yaku) => yaku.id === id)?.chance ?? 0);
    const actual = listed.map(({ yaku }) => (yaku.includes(id) ? 1 : 0));
    if (mean(actual) > 0.02 || mean(predicted) > 0.02) console.log(`역 ${id}: 예측 ${(mean(predicted) * 100).toFixed(1)}% 실제 ${(mean(actual) * 100).toFixed(1)}±${(standardError(actual) * 100).toFixed(1)}% (n=${listed.length})`);
  }
}

function reportPlace(records: PlaceRecord[]): void {
  const all = records.flat();
  for (const roundsLeft of [3, 2, 1, 0]) {
    const group = all.filter((each) => each.roundsLeft === roundsLeft);
    reportBuckets(`남은 국 ${roundsLeft}`, group.flatMap(({ scores, order: [first] }) => ([0, 1, 2, 3] as const).map((player) =>
      ({ predicted: placeChances(scores, player, roundsLeft + CURRENT_ROUND_WEIGHT)[0]!, actual: player === first ? 1 : 0 }))));
  }
}

function reportConsistency(records: ConsistencyRecord[][]): void {
  const all = records.flat();
  console.log(`국면 ${all.length}개, 후보 ${all.reduce((sum, { seen }) => sum + seen, 0)}개`);
  for (const flaw of new Set(all.flatMap(({ found }) => Object.keys(found)))) {
    const hits = all.filter(({ found }) => found[flaw]);
    const candidates = hits.reduce((sum, { found }) => sum + found[flaw]!, 0);
    console.log(`${flaw}: 국면 ${hits.length}, 후보 ${candidates} (${hits.slice(0, 5).map(({ at }) => at).join(" ")})`);
  }
}

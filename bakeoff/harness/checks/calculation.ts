import type { Hand, TileKind } from "../../contract/types.ts";
import type { Check } from "../check.ts";
import { errorKind, errorMessage, Recorder } from "../check.ts";
import { canonical, describeDifference, isSame } from "../compare.ts";
import type { WinCase } from "../hands.ts";
import { randomHand, randomWinCase } from "../hands.ts";
import type { OracleWin } from "../oracle.ts";
import { oracleShanten, oracleWin } from "../oracle.ts";
import type { Random } from "../random.ts";
import { createRandom } from "../random.ts";
import type { AnyCore } from "../round.ts";
import { winValueProblems } from "../schema.ts";
import { breakdownProblems, totalPoints } from "../scoreTable.ts";
import { countKinds, faceOf, facesOfHand, isRed, kindOf, sortFaces } from "../tiles.ts";

const KINDS: readonly TileKind[] = Array.from({ length: 34 }, (_, kind) => kind);
const withTile = (hand: Hand, kind: TileKind): Hand => ({ concealed: sortFaces([...hand.concealed, faceOf(kind)]), melds: hand.melds });

function checkShanten(core: AnyCore, random: Random, recorder: Recorder): void {
  const hand = randomHand(random, random.pick([13, 14] as const));
  const expected = oracleShanten(hand);
  const actual = core.shanten(hand);
  recorder.cover("샹텐");
  if (!isSame(actual, expected)) recorder.fail("샹텐", describeDifference(actual, expected), { hand });
}

function checkUkeire(core: AnyCore, random: Random, recorder: Recorder): void {
  const hand = randomHand(random, 13);
  const own = countKinds(facesOfHand(hand));
  const visible = own.map((count) => random.int(5 - count));
  const { min } = oracleShanten(hand);
  const tiles = KINDS.flatMap((kind) => {
    const count = 4 - own[kind]! - visible[kind]!;
    return count > 0 && oracleShanten(withTile(hand, kind)).min < min ? [{ kind, count }] : [];
  });
  const expected = { shanten: min, tiles, total: tiles.reduce((sum, { count }) => sum + count, 0) };
  const actual = core.ukeire(hand, visible);
  recorder.cover("유효패");
  if (!isSame({ ...actual, tiles: [...actual.tiles].sort((a, b) => a.kind - b.kind) }, expected)) {
    recorder.fail("유효패", describeDifference(actual, expected), { hand, visible });
  }
}

function checkWaits(core: AnyCore, { hand, context }: WinCase, random: Random, recorder: Recorder): void {
  const concealed = countKinds(hand.concealed);
  const expected = KINDS.filter((kind) => concealed[kind]! < 4 && oracleShanten(withTile(hand, kind)).min === -1);
  const actual = [...core.waits(hand)].sort((a, b) => a - b);
  recorder.cover("대기");
  if (!isSame(actual, expected)) recorder.fail("대기", `${actual} ≠ ${expected}`, { hand });

  const own = facesOfHand(hand);
  const visible = random.next() < 0.5 ? [] : expected.slice(0, 1).map(faceOf).filter((face) => own.filter((other) => other === face).length < 3);
  const seen = [...own, ...visible];
  const values = expected.flatMap((kind) => {
    const normal = faceOf(kind);
    const red = `0${normal[1]}`;
    const hasRed = normal[0] === "5" && kind < 27;
    return [
      { tile: red, count: hasRed && !seen.includes(red) ? 1 : 0 },
      { tile: normal, count: (hasRed ? 3 : 4) - seen.filter((face) => face === normal).length },
    ].filter(({ count }) => count > 0).map(({ tile, count }) => ({
      tile,
      count,
      ron: core.evaluateWin(hand, tile, { ...context, method: "ron" }),
      tsumo: core.evaluateWin(hand, tile, { ...context, method: "tsumo" }),
    }));
  });
  // 론과 쯔모를 한 입력으로 받으므로 한쪽에만 성립하는 상황 역은 넣지 않는다.
  const neutral = { ...context, rinshan: false, chankan: false, firstTurn: false };
  if (!isSame(neutral, context)) return;
  const listed = [...core.waitValues(hand, visible, context)].sort((a, b) => kindOf(a.tile) - kindOf(b.tile) || Number(isRed(b.tile)) - Number(isRed(a.tile)));
  recorder.cover("대기별 점수");
  if (!isSame(listed, values)) recorder.fail("대기별 점수", describeDifference(listed, values), { hand, visible, context });
}

function summarize(core: AnyCore, { hand, tile, context }: WinCase, recorder: Recorder): OracleWin {
  const value = core.evaluateWin(hand, tile, context);
  if (!value.ok) return value;
  const problems = [
    ...winValueProblems(value),
    ...breakdownProblems(value, context.seatWind === 0, context.method === "tsumo"),
  ];
  for (const problem of problems) recorder.fail(`내역: ${problem.split(/[ :]/)[0]}`, problem, { hand, tile, context, value });
  return {
    ok: true,
    yaku: value.yaku.map(({ id, han }) => `${id}:${han}`).sort(),
    dora: value.dora,
    han: value.han,
    yakuman: value.yakuman,
    fu: value.fu,
    total: totalPoints(value.points),
  };
}

function yakumanAsContract(win: OracleWin): OracleWin {
  return win.ok && win.yakuman > 0 ? { ...win, dora: { dora: 0, red: 0, ura: 0 }, fu: 0, han: 0 } : win;
}

function checkWin(core: AnyCore, winCase: WinCase, recorder: Recorder): void {
  const { hand, tile, context } = winCase;
  const expected = yakumanAsContract(oracleWin(hand, tile, context));
  const actual = summarize(core, winCase, recorder);
  recorder.cover("화료 대조");
  if (hand.melds.length > 0) recorder.cover("후로·깡 있음");
  if (hand.melds.some(({ tiles }) => tiles.length === 4)) recorder.cover("깡 있음");
  if (!expected.ok) recorder.cover(expected.reason === "noYaku" ? "역 없음" : "미완성");
  else for (const yaku of expected.yaku) recorder.cover(`역 ${yaku.split(":")[0]}`);
  if (expected.ok && expected.yakuman > 0) recorder.cover("역만");
  if (isSame(actual, expected)) return;
  recorder.fail(expected.ok && actual.ok && actual.total === expected.total ? "화료 내역" : "화료 점수", describeDifference(actual, expected), {
    hand, tile, context, actual, expected: canonical(expected),
  });
}

const YAKU_COVERAGE = [
  "riichi", "doubleRiichi", "ippatsu", "menzenTsumo", "pinfu", "tanyao", "iipeikou", "yakuhaiRound", "yakuhaiSeat",
  "yakuhaiHaku", "yakuhaiHatsu", "yakuhaiChun", "rinshan", "chankan", "haitei", "houtei", "chanta", "ittsuu",
  "sanshokuDoujun", "sanshokuDoukou", "sankantsu", "toitoi", "sanankou", "shousangen", "honroutou", "chiitoitsu",
  "junchan", "honitsu", "ryanpeikou", "chinitsu", "tenhou", "chiihou", "daisangen", "suuankou", "suuankouTanki",
  "tsuuiisou", "ryuuiisou", "chinroutou", "kokushi", "kokushi13", "daisuushi", "shousuushi", "suukantsu", "chuuren", "chuuren9",
];

export const calculation: Check = {
  id: "calculation",
  contractItems: "7, 8",
  title: "majiang-core와 계산 대조, 내역 정합성",
  total: { full: 100000, quick: 3000 },
  shardSize: { full: 1000, quick: 200 },
  minimumCoverage: {
    "샹텐": { full: 100000, quick: 3000 },
    "화료 대조": { full: 100000, quick: 3000 },
    "후로·깡 있음": { full: 20000, quick: 500 },
    "깡 있음": { full: 5000, quick: 100 },
    "역만": { full: 1000, quick: 20 },
    ...Object.fromEntries(YAKU_COVERAGE.map((id) => [`역 ${id}`, { full: 5, quick: 0 }])),
  },
  run([core], { seed, count }) {
    const recorder = new Recorder();
    for (let index = seed; index < seed + count; index++) {
      const random = createRandom(index);
      const winCase = randomWinCase(random);
      const guarded = (run: () => void) => {
        try { run(); } catch (error) { recorder.fail(errorKind(error), errorMessage(error), { seed: index, winCase }); }
      };
      guarded(() => checkShanten(core!, random, recorder));
      guarded(() => checkWin(core!, winCase, recorder));
      if (index % 5 === 0) {
        guarded(() => checkUkeire(core!, random, recorder));
        guarded(() => checkWaits(core!, winCase, random, recorder));
      }
      recorder.report.checked++;
    }
    return recorder.report;
  },
};

import type { PlayerView } from "@contract";
import { expect, test } from "vitest";
import { explainGuide, plainText } from "../explain";
import { advise } from "./index";
import { isHeadless, isNewShape, narrowingOf, progressBy } from "./narrowing";
import { positionView } from "./testing/position";
import { roundViews } from "./testing/rounds";
import scenes from "./testing/studyScenes.json";
import { countKinds, kindOf, removeTiles, shifted } from "./tiles";
import type { Candidate, Narrowing } from "./types";

const headless = positionView({ rivers: ["1z9s", "4z", "3z", "2z"], hand: "34457m126779p458s", me: "南", dora: "4p", drawn: "1p" });
const views = [headless, ...(Object.values(scenes) as unknown as PlayerView[]), ...[41, 42, 43, 44, 45, 46, 47, 48].flatMap(roundViews)].filter(({ respondingTo }) => !respondingTo);

type Pair = { view: PlayerView; own: Candidate; other: Candidate; why: Narrowing };
const handOf = (view: PlayerView, { steps: [first] }: Candidate) =>
  ({ ...view.hand, concealed: removeTiles([...view.hand.concealed, ...(view.drawn ? [view.drawn.tile] : [])], first.type === "discard" ? [first.tile] : []) });
const pairs = views.flatMap((view): Pair[] => {
  const candidates = advise(view)!.candidates.filter(({ steps: [first] }) => first.type === "discard" && !first.riichi);
  const best = [...candidates].sort((a, b) => a.shanten - b.shanten || b.ukeire.total - a.ukeire.total)[0]!;
  return candidates.flatMap((own) => {
    const [first] = own.steps;
    if (own === best || own.shanten !== best.shanten || first.type !== "discard") return [];
    const why = narrowingOf({ hand: handOf(view, own), ukeire: own.ukeire }, { hand: handOf(view, best), ukeire: best.ukeire }, first.tile);
    return why ? [{ view, own, other: best, why }] : [];
  });
});
const of = <Code extends Narrowing["code"]>(code: Code) => pairs.filter((pair): pair is Pair & { why: Extract<Narrowing, { code: Code }> } => pair.why.code === code);
const kindsOf = ({ ukeire }: Candidate) => ukeire.tiles.map(({ kind }) => kind);
const lostOf = ({ own, other }: Pair) => other.ukeire.tiles.filter(({ kind }) => !kindsOf(own).includes(kind));
const sum = (tiles: { count: number }[]) => tiles.reduce((total, { count }) => total + count, 0);

test("2筒を切ると雀頭がなくなる手では、受け入れが減る理由をそう言う", () => {
  const advice = advise(headless)!;
  const { notes, byTile } = explainGuide(advice, "ko");
  const said = notes[byTile["2p"]!]!.lines.map(({ inlines }) => plainText(inlines, "ko")).join(" ");
  expect(said).toMatch(/몸통 후보 네 개는 찼는데 머리가 없어서, 유효패가 \d+장에서 \d+장으로 줄/);
});

test("雀頭がないと言う手は、雀頭になる牌を受け入れ、新しい形を作るだけの牌は受け入れない", () => {
  const found = of("NO_HEAD");
  expect(found.length).toBeGreaterThan(1);
  for (const pair of found) {
    const { view, own, other } = pair;
    const [mine, theirs] = [own, other].map((each) => countKinds(handOf(view, each).concealed)) as [number[], number[]];
    const called = view.hand.melds.length;
    expect(isHeadless(mine, called)).toBe(true);
    const by = kindsOf(own).map((kind) => progressBy(mine, called, kind)!);
    expect(by.some(({ isHead }) => isHead)).toBe(true);
    for (const { isHead, sets } of by) expect(isHead || sets.length > 0).toBe(true);
    // 失う牌の半分より多くは、比べる手で面子の候補か雀頭を増やすだけの牌
    const lost = lostOf(pair);
    expect(sum(lost.filter(({ kind }) => isNewShape(theirs, called, kind) && !isNewShape(mine, called, kind))) * 2).toBeGreaterThan(sum(lost));
  }
});

test("崩れたと言う形は切る前の手にあり、切った後には残らず、その形がそろう牌を失う", () => {
  const found = of("BROKEN");
  expect(found.length).toBeGreaterThan(0);
  for (const pair of found) {
    const { view, own, why } = pair;
    const before = countKinds([...view.hand.concealed, view.drawn!.tile]);
    const after = countKinds(handOf(view, own).concealed);
    const needed = countKinds(why.tiles);
    expect(needed.every((count, kind) => before[kind]! >= count)).toBe(true);
    expect(needed.some((count, kind) => after[kind]! < count)).toBe(true);
    const [a, b] = why.tiles.map(kindOf) as [number, number];
    const waits = a === b ? [a] : b - a === 2 ? [a + 1] : [shifted(a, -1), shifted(b, 1)];
    const lost = lostOf(pair);
    expect(sum(lost.filter(({ kind }) => waits.includes(kind))) * 2).toBeGreaterThan(sum(lost));
  }
});

test("取り合っていると言う牌は手に残り、もう一枚あれば、失う牌の半分より多くを受け入れられる", () => {
  const found = of("SHARED");
  expect(found.length).toBeGreaterThan(0);
  for (const pair of found) {
    const { view, own, why } = pair;
    const counts = countKinds(handOf(view, own).concealed);
    const tile = kindOf(why.tile);
    expect(counts[tile]).toBeGreaterThan(0);
    const more = [...counts];
    more[tile]!++;
    const lost = lostOf(pair);
    expect(sum(lost.filter(({ kind }) => progressBy(counts, view.hand.melds.length, kind) === null && progressBy(more, view.hand.melds.length, kind) !== null)) * 2).toBeGreaterThan(sum(lost));
  }
});

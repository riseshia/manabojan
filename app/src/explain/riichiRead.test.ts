import type { PlayerView } from "@contract";
import { expect, test } from "vitest";
import { advise } from "../advisor";
import { roundViews } from "../advisor/testing/rounds";
import fiveSou from "../advisor/testing/fiveSou.json";
import type { Candidate } from "../advisor/types";
import { explainGuide } from "./guide";
import { plainText } from "./index";
import { riichiReadLines } from "./riichiRead";
import { isKorean, wrongJosa } from "./testing/checks";

const advice = advise(fiveSou as unknown as PlayerView)!;
const { player } = advice.riichiReads[0]!;
const candidateOf = (tile: string) => advice.candidates.find(({ steps: [step] }) => step?.type === "discard" && step.tile === tile)!;
const readOf = (candidate: Candidate, lang: "ko" | "ja") => riichiReadLines(candidate, player, { ko: "렌", ja: "レン" }[lang], lang).map((inlines) => plainText(inlines, lang));
const noteOf = (tile: string, lang: "ko" | "ja") => explainGuide(advice, lang).notes[candidateOf(tile).id]!.lines.map(({ inlines }) => plainText(inlines, lang));
const why = (lang: "ko" | "ja") => plainText(explainGuide(advice, lang).lines[1]!.inlines, lang);

test("残った両面が索子に集まっていれば、ほかの色が消えたことと、当たる両面を言う", () => {
  expect(noteOf("5s", "ko")[0]).toMatch(/^통수는 다, 만수는 거의 막혀서, .+에게 남은 양면 대기는 대부분 삭수예요\. 5삭은 25삭 · 58삭에 걸리지만, 6만은 .+[이가] 버린 패라 안전해요\.$/);
  expect(noteOf("5s", "ja")[0]).toMatch(/^筒子は全部、萬子はほとんど消えていて、.+に残る両面待ちは大半が索子です。5索は25索 ・ 58索に当たりますが、6萬は.+が切った牌なので安全です。$/);
  // 上の文は、下と同じことを言わない
  expect([why("ko"), why("ja")]).toEqual(["5삭을 버리면 유효패는 더 많지만, 쏘일 위험이 커요.", "5索を切ると、受け入れは多くなりますが、放銃の危険が大きくなります。"]);
  // 両面が消えた筒子や、現物には付けない
  for (const tile of ["7p", "6m"]) expect(noteOf(tile, "ko").join("")).not.toMatch(/막혀서/);
});

test("見ている牌が、無スジ、スジ、現物のどれでも、当たる形を分けて言う", () => {
  expect(readOf(candidateOf("5s"), "ko")[1]).toBe("5삭을 기다리는 패 조합은 33가지고, 양면이 21가지로 가장 많아요. 나머지는 간짱 9가지, 샨퐁 1가지, 단기 2가지예요.");
  expect(readOf(candidateOf("5s"), "ja")[1]).toBe("5索を待つ牌の組み合わせは33通りで、最も多いのは両面の21通りです。ほかはカンチャン 9通り、シャンポン 1通り、単騎 2通りです。");
  expect(readOf(candidateOf("7p"), "ko")[1]).toMatch(/^7통에 걸리는 양면은 안 남았어요\. 그래도 .+가 남아서, 스지여도 완전히 안전하지는 않아요\.$/);
  expect(readOf(candidateOf("6m"), "ko")).toEqual(["6만은 렌이 직접 버린 현물이라 어떤 모양에도 안 쏘여요."]);
});

test("どの局面でも、組み合わせの合計が内訳と合い、韓国語の文が崩れない", () => {
  let seen = 0;
  for (const view of [61, 62, 63, 64].flatMap((seed) => roundViews(seed)).filter((each) => each.players.some(({ riichi }, i) => i !== each.me && riichi.status === "accepted")).filter((_, i) => i % 3 === 0)) {
    const each = advise(view);
    for (const { player } of each?.riichiReads ?? []) for (const candidate of each!.candidates) {
      const lines = riichiReadLines(candidate, player, "렌", "ko");
      const text = lines.map((inlines) => plainText(inlines, "ko")).join(" ");
      expect(lines.flatMap(wrongJosa)).toEqual([]);
      expect(text).toSatisfy(isKorean);
      const [total, ...parts] = [...(/패 조합은 .*/.exec(text)?.[0] ?? "").matchAll(/(\d+)가지/g)].map(([, count]) => Number(count));
      if (total !== undefined) expect(parts.reduce((sum, count) => sum + count, 0)).toBe(total);
      seen++;
    }
  }
  expect(seen).toBeGreaterThan(20);
});

test("リーチした人がいなければ、何も足さない", () => {
  const quiet = roundViews(61).find(({ players, respondingTo }) => !respondingTo && players.every(({ riichi }) => riichi.status === "none"))!;
  expect(advise(quiet)!.riichiReads).toEqual([]);
});

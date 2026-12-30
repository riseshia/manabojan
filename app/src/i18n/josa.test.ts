import { expect, test } from "vitest";
import { josa, resolveJosa } from "./josa";

test("終声に合う助詞を選ぶ", () => {
  expect(["9통", "3삭", "리치", "8000점", "도라"].map((word) => word + josa(word, "을")))
    .toEqual(["9통을", "3삭을", "리치를", "8000점을", "도라를"]);
  expect(["2위", "25%", "30", "4", "역"].map((word) => word + josa(word, "이"))).toEqual(["2위가", "25%가", "30이", "4가", "역이"]);
  expect(["3판", "양면", "텐파이"].map((word) => word + josa(word, "이에요"))).toEqual(["3판이에요", "양면이에요", "텐파이예요"]);
});

test("終声がㄹなら「로」を使う", () => {
  expect(["발", "백", "1", "3", "2위"].map((word) => word + josa(word, "으로"))).toEqual(["발로", "백으로", "1로", "3으로", "2위로"]);
});

test("括弧の中は飛ばして、その前の語に合わせる", () => {
  expect(josa("5만 버리기 (다마텐)", "은")).toBe("는");
  expect(josa("유효패 (12장)", "은")).toBe("는");
});

test("読みの付いた語では、読みではなく語に合わせる", () => {
  expect(resolveJosa("[역만 야쿠만][이에요], [유효패 우케이레][은]", "")).toBe("[역만 야쿠만]이에요, [유효패 우케이레]는");
  expect(["[친 오야]", "[스안커 단기 스안코탄키]"].map((word) => josa(word, "이"))).toEqual(["이", "가"]);
});

test("前にある部品の名前まで見て印を置き換える", () => {
  expect(resolveJosa("[은] 현물[이에요]", "9통")).toBe("은 현물이에요");
  expect(resolveJosa("[은] 도라[이라] 아까워요", "2만 대신 남")).toBe("은 도라라 아까워요");
});

import { expect, test } from "vitest";
import { josa, resolveJosa } from "./josa";

test("받침에 맞는 조사를 고른다", () => {
  expect(["9통", "3삭", "리치", "8000점", "도라"].map((word) => word + josa(word, "을")))
    .toEqual(["9통을", "3삭을", "리치를", "8000점을", "도라를"]);
  expect(["2위", "25%", "30", "4", "역"].map((word) => word + josa(word, "이"))).toEqual(["2위가", "25%가", "30이", "4가", "역이"]);
  expect(["3판", "양면", "텐파이"].map((word) => word + josa(word, "이에요"))).toEqual(["3판이에요", "양면이에요", "텐파이예요"]);
});

test("ㄹ 받침 뒤에는 로를 쓴다", () => {
  expect(["발", "백", "1", "3", "2위"].map((word) => word + josa(word, "으로"))).toEqual(["발로", "백으로", "1로", "3으로", "2위로"]);
});

test("괄호 안은 건너뛰고 그 앞말에 맞춘다", () => {
  expect(josa("5만 버리기 (다마텐)", "은")).toBe("는");
  expect(josa("유효패 (12장)", "은")).toBe("는");
});

test("앞에 있는 조각의 이름까지 보고 표시를 바꾼다", () => {
  expect(resolveJosa("[은] 현물[이에요]", "9통")).toBe("은 현물이에요");
  expect(resolveJosa("[은] 도라[이라] 아까워요", "2만 대신 남")).toBe("은 도라라 아까워요");
});

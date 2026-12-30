import { positionView } from "./position";

const TWO = {
  rivers: ["9m1z8p5z2z9s1s", "4z1z9p7z6m1s6z", "3z4z9p7z1s2s", "2z9s3z6z1p5z"],
  hand: "578m234456p33678s", me: "西", dora: "9p", drawn: "7m",
} as const;

/** docs/plan.md 6장의 예문 ①~⑨ */
export const EXAMPLES = {
  one: positionView({
    rivers: ["9s2z1m5z3z", "4z3z1s7z", "1z9s8s4z", "1z2z6z1m"], hand: "234m67m55699p678s1z", me: "南", dora: "3m",
  }),
  two: positionView({ ...TWO, rivers: [...TWO.rivers] }),
  three: positionView({
    rivers: ["9s1z4z9p1m3z8s1p", "4z1s9p9m3z7z8m", "1z2z6z1s2p5z9s", "9s1z4p8m2s6p3z*"],
    hand: "1356m4457p346s257z", me: "南", dora: "4s", scores: [25000, 25000, 25000, 24000], deposits: 1,
  }),
  four: positionView({
    rivers: ["3z9p1s4m2z6m4z9m1p4p*", "4z2z1m8s3z5z6z7m3s9p", "1z6z9m2z4z1p5z9m2s", "3z1z6z8s1p9p2z7p8m"],
    hand: "135m2356p568899s7z", me: "西", dora: "1z", scores: [24000, 25000, 25000, 25000], deposits: 1,
  }),
  five: positionView({
    rivers: ["4z9s1z2z1m9m7z3z5z", "2z4z1m9s7z6z1s8p", "9p3z1m6s8p2z*1z4m", "5z9p6z1z4z1p3s1s"],
    hand: "34578m22340p2667s", me: "南", dora: "3z", scores: [25000, 25000, 24000, 25000], deposits: 1,
  }),
  six: positionView({ ...TWO, rivers: [...TWO.rivers], roundNumber: 4, scores: [20000, 29000, 34000, 17000] }),
  seven: positionView({
    rivers: ["1z9p4z1m9s2p7z6m3z*9m1s", "4z1z9p7z5z1s6z2z1m9m", "9s5s2s6z1m4z8p3z9p2p", "2z9m5s1z6z2s3p7m3z4z"],
    hand: "345678m22456p348s", me: "南", dora: "5z", roundNumber: 3, scores: [23000, 26000, 31000, 19000], deposits: 1,
  }),
  eight: positionView({
    rivers: ["9p1z4z1m9s7z", "4z1m9s1z3z7z", "1z9m2z9s1p3z", "4z1p9m2z8m5z"],
    hand: "234m667p35s88s55z9m", me: "南", dora: "7s", respondTo: "北",
  }),
  nine: positionView({
    rivers: ["1z9p2z1m7z3z", "9m1z5z1s3z4p", "1m9p3z7z5z", "2z1z9s8m6z"],
    hand: "789m2356p678s99s4z", me: "西", dora: "5s", respondTo: "南",
  }),
};

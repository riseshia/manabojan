import { expect, it } from "vitest";
import type { RoundStart } from "../match/match";
import { newGame } from "./game";
import { sceneOf } from "./scene";

const START: RoundStart = { roundWind: 1, roundNumber: 3, honba: 2, deposits: 1, scores: [31000, 28000, 22000, 18000] };

it("puts the real round, honba, deposits and scores into the view used for advice", () => {
  expect(newGame(START, 0).view).toMatchObject({ ...START, me: 0, dealer: 2 });
});

it("keeps everyone's seat while the winds follow the dealer", () => {
  const { scene } = newGame(START, 0);
  expect(scene.roundLabel).toBe("南三局");
  expect([scene.seats.me, scene.seats.right, scene.seats.across, scene.seats.left].map(({ name, wind, score }) => [name, wind, score])).toEqual([
    ["あなた", "西", 31000], ["CPU 1", "北", 28000], ["CPU 2", "東", 22000], ["CPU 3", "南", 18000],
  ]);
});

it("breaks the wall at the same place as seen from the dealer", () => {
  const [east1, south3] = [newGame(undefined, 0), newGame(START, 2)];
  const placeOf = ({ scene }: typeof east1) => scene.wall.map(({ side, column, layer }) => [side, column, layer]);
  // Both dealers have drawn their first tile, so the walls have the same length.
  expect(placeOf(south3)).toEqual(placeOf(east1));
});

it("rebuilds the table of a past decision from its view alone", () => {
  const { view, scene } = newGame(START, 2);
  const rebuilt = sceneOf(view, undefined, {}, { keys: Array.from({ length: 136 }, (_, i) => `replay-${i}`) });
  const facesOf = ({ seats, wall }: typeof scene) => [Object.values(seats).map(({ hand, drawn }) => [hand.map(({ face }) => face), drawn?.face]), wall.map(({ face }) => face)];
  expect(facesOf(rebuilt)).toEqual(facesOf(scene));
});

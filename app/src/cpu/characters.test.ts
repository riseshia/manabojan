import { expect, it } from "vitest";
import { CHARACTERS, castFor } from "./characters";

it("相手には癖のない人が必ず混ざり、同じ癖の二人は座らず、九人ともどの席にも座る", () => {
  const seats = new Set<string>();
  for (let i = 0; i < 2000; i++) {
    const cast = castFor(0);
    expect(cast[0]).toBeNull();
    const rivals = cast.filter((id) => id !== null);
    expect(new Set(rivals).size).toBe(3);
    const tastes = rivals.map((id) => CHARACTERS[id].taste).filter((id) => id !== "plain");
    expect(tastes.length).toBeLessThan(3);
    expect(new Set(tastes).size).toBe(tastes.length);
    cast.forEach((id, player) => id && seats.add(`${player}/${id}`));
  }
  expect(seats.size).toBe(3 * Object.keys(CHARACTERS).length);
});

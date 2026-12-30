import { expect, it } from "bun:test";
import { entryOpacity } from "../entryOpacity";

it("holds a new entry fully visible, then fades it out linearly by the end of its minute", () => {
  expect([0, 15_000, 37_500, 60_000, 90_000].map((age) => entryOpacity(age, 0))).toEqual([1, 1, 0.5, 0, 0]);
});

it("makes each entry further down the stream fainter", () => {
  const opacities = [0, 1, 2, 3].map((index) => entryOpacity(0, index));
  expect(opacities.map((opacity) => Math.round(opacity * 100))).toEqual([100, 88, 76, 64]);
  expect(entryOpacity(37_500, 2)).toBeCloseTo(0.38);
});

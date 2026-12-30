import { expect, it } from "bun:test";
import { createArrivalPacer } from "../createArrivalPacer";
import { factory_visualEvent } from "./fixtures";

const highlight = (repository: string) => factory_visualEvent({ repository });
const chatter = (repository: string) => factory_visualEvent({ repository, isMinor: true });

it("releases highlights at the configured rate and CI chatter at once", () => {
  const pacer = createArrivalPacer(2);
  pacer.push([highlight("a"), highlight("b"), highlight("c"), chatter("d")]);
  expect(pacer.take(0).map((event) => event.repository)).toEqual(["a", "b"]);
  expect(pacer.queued()).toBe(2);
  expect(pacer.take(0.2)).toEqual([]);
  expect(pacer.take(0.3).map((event) => event.repository)).toEqual(["c", "d"]);
  expect(pacer.queued()).toBe(0);
});

it("releases at most forty events in one frame", () => {
  const pacer = createArrivalPacer(5);
  pacer.push(Array.from({ length: 60 }, (_, index) => chatter(String(index))));
  expect(pacer.take(0)).toHaveLength(40);
  expect(pacer.take(0)).toHaveLength(20);
});

it("drops the oldest CI chatter first, then the oldest highlights, past three hundred", () => {
  const pacer = createArrivalPacer(1000);
  pacer.push([chatter("old-ci"), ...Array.from({ length: 300 }, (_, index) => highlight(`h${index}`))]);
  expect(pacer.queued()).toBe(300);
  const first = pacer.take(1)[0];
  expect(first?.repository).toBe("h0");
  pacer.push(Array.from({ length: 300 }, (_, index) => highlight(`n${index}`)));
  expect(pacer.queued()).toBe(300);
  expect(pacer.take(1)[0]?.repository).toBe("n0");
});

import { expect, it } from "bun:test";
import { createSceneFeed } from "../createSceneFeed";
import type { ISceneEvent } from "../types";
import { factory_githubEvent } from "./fixtures";

const NOW = Date.parse("2026-11-22T18:00:00.000Z");

function listen(feed: ReturnType<typeof createSceneFeed>) {
  const received: ISceneEvent[] = [];
  const unsubscribe = feed.subscribe((event) => received.push(event));
  return { received, unsubscribe };
}

/** Ticks the feed in 50 ms frames and reports how many events had arrived after each frame. */
function frames(feed: ReturnType<typeof createSceneFeed>, received: ISceneEvent[], count: number): number[] {
  return Array.from({ length: count }, () => {
    feed.tick(0.05);
    return received.length;
  });
}

const polled = (sequences: number[]) => sequences.map((sequence) => factory_githubEvent({ sequence }));

it("releases a poll's events one by one, evenly over the time until the next poll", () => {
  const feed = createSceneFeed(() => NOW);
  const { received } = listen(feed);
  feed.arrive(polled([1, 2, 3, 4]), 2);
  // Four events over 2 s: one every 0.5 s, the first a quarter second in. Counts at 0.1, 0.4, 0.9, 1.4 and 1.9 s:
  const counts = frames(feed, received, 40);
  expect([counts[1], counts[7], counts[17], counts[27], counts[37]]).toEqual([0, 1, 2, 3, 4]);
  expect(received.map((event) => event.sequence)).toEqual([1, 2, 3, 4]);
  expect(feed.queued()).toBe(0);
});

it("queues nothing while no scene listens, and stops delivering once the scene unsubscribes", () => {
  const feed = createSceneFeed(() => NOW);
  feed.arrive(polled([1, 2]), 2);
  expect(feed.queued()).toBe(0);
  const { received, unsubscribe } = listen(feed);
  feed.arrive(polled([3, 4]), 2);
  feed.tick(0.6);
  expect(received.map((event) => event.sequence)).toEqual([3]);
  unsubscribe();
  expect(feed.queued()).toBe(0);
  feed.arrive(polled([5]), 2);
  feed.tick(5);
  expect(received.map((event) => event.sequence)).toEqual([3]);
});

it("never delivers stored history, so a scene that opens receives nothing until a new event arrives", () => {
  const feed = createSceneFeed(() => NOW);
  feed.remember(polled(Array.from({ length: 20 }, (_, index) => index + 1)));
  const { received } = listen(feed);
  // History found while a scene already listens is not delivered either.
  feed.remember(polled([21, 22]));
  expect(feed.queued()).toBe(0);
  frames(feed, received, 120);
  expect(received).toEqual([]);
  feed.arrive(polled([23, 24]), 2);
  // Two events over 2 s: due at 0.5 and 1.5 s. Counts just before and after each:
  const counts = frames(feed, received, 40);
  expect([counts[8], counts[10], counts[28], counts[30]]).toEqual([0, 1, 1, 2]);
  expect(received.map((event) => event.sequence)).toEqual([23, 24]);
});

it("keeps at most a thousand waiting events, dropping routine CI first and never releases or failures", () => {
  const feed = createSceneFeed(() => NOW);
  const { received } = listen(feed);
  const ci = Array.from({ length: 400 }, (_, index) =>
    factory_githubEvent({ sequence: index + 1, event: "workflow_job", action: "completed", conclusion: "success" }),
  );
  const ordinary = Array.from({ length: 700 }, (_, index) => factory_githubEvent({ sequence: 1000 + index }));
  const kept = [
    factory_githubEvent({ sequence: 5000, event: "release", action: "published" }),
    factory_githubEvent({ sequence: 5001, event: "workflow_run", action: "completed", conclusion: "failure" }),
  ];
  feed.arrive([...kept, ...ci, ...ordinary], 2);
  expect(feed.queued()).toBe(1000);
  feed.arrive(polled(Array.from({ length: 400 }, (_, index) => 2000 + index)), 2);
  expect(feed.queued()).toBe(1000);
  feed.tick(10);
  const sequences = received.map((event) => event.sequence);
  expect(sequences).toHaveLength(1000);
  // Every routine CI event went first, then the oldest ordinary ones.
  expect(sequences.slice(0, 3)).toEqual([5000, 5001, 1102]);
  expect(sequences.filter((sequence) => sequence < 1000)).toEqual([]);
  expect(sequences.filter((sequence) => sequence >= 2000 && sequence < 5000)).toHaveLength(400);
});

it("estimates events per minute over the last half hour of stored history", () => {
  const feed = createSceneFeed(() => NOW);
  expect(feed.perMinute()).toBe(0);
  const minutesAgo = (minutes: number) => new Date(NOW - minutes * 60_000).toISOString();
  feed.remember([
    factory_githubEvent({ sequence: 1, receivedAt: minutesAgo(45) }),
    ...Array.from({ length: 60 }, (_, index) =>
      factory_githubEvent({ sequence: index + 2, receivedAt: minutesAgo(index / 3) }),
    ),
  ]);
  expect(feed.perMinute()).toBe(2);
});

import { expect, it } from "bun:test";
import { createEventIndex } from "../createEventIndex";
import type { IGithubEvent } from "../types";

function event(sequence: number, overrides: Partial<IGithubEvent> = {}): IGithubEvent {
  return {
    sequence,
    receivedAt: new Date(Date.UTC(2026, 10, 22, 12, sequence)).toISOString(),
    subject: "github.alex.repo.issues.opened",
    owner: "alex",
    repository: "repo",
    event: "issues",
    action: "opened",
    deliveryId: null,
    sender: null,
    title: `Event ${sequence}`,
    url: null,
    conclusion: null,
    merged: false,
    ...overrides,
  };
}

it("lists newest first and pages back with before", () => {
  const index = createEventIndex(10);
  for (let sequence = 1; sequence <= 5; sequence += 1) index.add(event(sequence), false);
  const first = index.list({ limit: 2 });
  expect(first.events.map((entry) => entry.sequence)).toEqual([5, 4]);
  expect(first.hasMore).toBe(true);
  expect(first.indexed).toBe(5);
  const next = index.list({ limit: 2, before: 4 });
  expect(next.events.map((entry) => entry.sequence)).toEqual([3, 2]);
  expect(index.list({ limit: 10, after: 3 }).events.map((entry) => entry.sequence)).toEqual([5, 4]);
  expect(index.list({ limit: 10, after: 5 }).events).toEqual([]);
  const last = index.list({ limit: 2, before: 2 });
  expect(last.events.map((entry) => entry.sequence)).toEqual([1]);
  expect(last.hasMore).toBe(false);
});

it("filters by owner, repository, event and action", () => {
  const index = createEventIndex(10);
  index.add(event(1), false);
  index.add(event(2, { owner: "other" }), false);
  index.add(event(3, { repository: "site" }), false);
  index.add(event(4, { event: "push", action: "none" }), false);
  index.add(event(5, { action: "closed" }), false);
  const sequences = (filter: Parameters<typeof index.list>[0]) =>
    index.list(filter).events.map((entry) => entry.sequence);
  expect(sequences({ limit: 10, owner: "other" })).toEqual([2]);
  expect(sequences({ limit: 10, repository: "site" })).toEqual([3]);
  expect(sequences({ limit: 10, event: "push" })).toEqual([4]);
  expect(sequences({ limit: 10, event: "issues", action: "opened", owner: "alex", repository: "repo" })).toEqual([1]);
});

it("keeps only the newest events up to its capacity", () => {
  const index = createEventIndex(3);
  for (let sequence = 1; sequence <= 5; sequence += 1) index.add(event(sequence), false);
  expect(index.list({ limit: 10 }).events.map((entry) => entry.sequence)).toEqual([5, 4, 3]);
});

it("ignores events it already holds, as a restarted reader replays them", () => {
  const index = createEventIndex(10);
  index.add(event(1), false);
  index.add(event(2), false);
  index.add(event(2), false);
  index.add(event(1), false);
  expect(index.list({ limit: 10 }).indexed).toBe(2);
});

it("reports catching up once the reader has no pending events, or when told", () => {
  const index = createEventIndex(10);
  expect(index.list({ limit: 1 }).isCaughtUp).toBe(false);
  index.add(event(1), false);
  expect(index.list({ limit: 1 }).isCaughtUp).toBe(false);
  index.add(event(2), true);
  expect(index.list({ limit: 1 }).isCaughtUp).toBe(true);
  const empty = createEventIndex(10);
  empty.markCaughtUp();
  expect(empty.list({ limit: 1 }).isCaughtUp).toBe(true);
});

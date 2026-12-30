import { expect, it } from "bun:test";
import type { GithubEvent } from "../../trpc";
import { createEventLog } from "../createEventLog";
import { toSceneEvent } from "../toSceneEvent";
import { factory_githubEvent } from "./fixtures";

/** A log on a clock the test moves by hand. */
function createClockedLog() {
  const clock = { time: 1_000_000 };
  return { clock, log: createEventLog(() => clock.time) };
}

const received = (overrides: Partial<GithubEvent>) => toSceneEvent(factory_githubEvent(overrides));

it("lists received events newest first, by repository, subject tokens, title and kind", () => {
  const { clock, log } = createClockedLog();
  log.add(received({ sequence: 1, event: "release", action: "published", title: "Release v1.5.0" }));
  clock.time += 6000;
  log.add(received({ sequence: 2, event: "issues", action: "labeled", repository: "status-page", title: "#7 Disk" }));
  clock.time += 6000;
  log.add(received({ sequence: 3, event: "workflow_run", action: "completed", conclusion: "failure", title: "CI" }));
  clock.time += 6000;
  log.add(received({ sequence: 4 }));
  expect(log.entries().map(({ key: _key, ...entry }) => entry)).toEqual([
    {
      repository: "example/field-notes",
      subject: "push.none",
      title: "1 commit to main",
      kind: "event",
      count: 1,
      at: 1_018_000,
    },
    {
      repository: "example/field-notes",
      subject: "workflow_run.completed",
      title: "CI",
      kind: "failure",
      count: 1,
      at: 1_012_000,
    },
    {
      repository: "example/status-page",
      subject: "issues.labeled",
      title: "#7 Disk",
      kind: "event",
      count: 1,
      at: 1_006_000,
    },
    {
      repository: "example/field-notes",
      subject: "release.published",
      title: "Release v1.5.0",
      kind: "release",
      count: 1,
      at: 1_000_000,
    },
  ]);
  expect(new Set(log.entries().map((entry) => entry.key)).size).toBe(4);
});

it("keeps at most four entries, letting the oldest go", () => {
  const { clock, log } = createClockedLog();
  for (let sequence = 1; sequence <= 7; sequence++) {
    clock.time += 6000;
    log.add(received({ sequence, title: `Push ${sequence}` }));
  }
  expect(log.entries().map((entry) => entry.title)).toEqual(["Push 7", "Push 6", "Push 5", "Push 4"]);
});

it("folds a quick run of the same event from one repository into a counted entry", () => {
  const { clock, log } = createClockedLog();
  const job = (title: string) => received({ event: "workflow_job", action: "completed", conclusion: "success", title });
  log.add(job("build: success"));
  const key = log.entries()[0]?.key;
  clock.time += 2000;
  log.add(job("test: success"));
  clock.time += 2000;
  log.add(job("lint: success"));
  expect(log.entries()).toEqual([
    {
      key: Number(key),
      repository: "example/field-notes",
      subject: "workflow_job.completed",
      title: "lint: success",
      kind: "event",
      count: 3,
      at: 1_004_000,
    },
  ]);
  // Not after a pause, not another kind of the same event, and not another repository's.
  clock.time += 5000;
  log.add(job("deploy: success"));
  log.add(received({ event: "workflow_job", action: "completed", conclusion: "failure", title: "e2e: failure" }));
  log.add(received({ event: "workflow_job", action: "completed", repository: "status-page", title: "build: success" }));
  expect(log.entries().map((entry) => [entry.title, entry.count])).toEqual([
    ["build: success", 1],
    ["e2e: failure", 1],
    ["deploy: success", 1],
    ["lint: success", 3],
  ]);
});

it("lets entries go once they have outlived a minute", () => {
  const { clock, log } = createClockedLog();
  log.add(received({ sequence: 1, title: "first" }));
  clock.time += 30_000;
  log.add(received({ sequence: 2, title: "second" }));
  clock.time += 29_999;
  log.prune();
  expect(log.entries().map((entry) => entry.title)).toEqual(["second", "first"]);
  clock.time += 1;
  log.prune();
  expect(log.entries().map((entry) => entry.title)).toEqual(["second"]);
  clock.time += 30_000;
  log.prune();
  expect(log.entries()).toEqual([]);
});

it("tells subscribers about each change until they unsubscribe, and empties on clear", () => {
  const { clock, log } = createClockedLog();
  let changes = 0;
  const unsubscribe = log.subscribe(() => changes++);
  log.add(received({ sequence: 1 }));
  const entries = log.entries();
  log.prune();
  expect(log.entries() === entries).toBe(true);
  clock.time += 60_000;
  log.prune();
  log.add(received({ sequence: 2 }));
  log.clear();
  log.clear();
  expect(log.entries()).toEqual([]);
  expect(changes).toBe(4);
  unsubscribe();
  log.add(received({ sequence: 3 }));
  expect(changes).toBe(4);
  expect(log.now()).toBe(1_060_000);
});

it("uses the system clock by default", () => {
  const log = createEventLog();
  expect(Math.abs(log.now() - Date.now())).toBeLessThan(5000);
});

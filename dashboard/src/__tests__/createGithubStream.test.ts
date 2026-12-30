import assert from "node:assert";
import { describe, expect, it } from "bun:test";
import { createGithubStream, READER_PREFIX, type IConsumerInfoLike } from "../createGithubStream";
import { createFakeJetStream } from "../testing/createFakeJetStream";
import { fixture_issueOpened, fixture_messages } from "./fixtures";
import type { IStreamMessage } from "../types";

const now = Date.parse("2026-11-22T12:30:00.000Z");

function consumer(name: string, overrides: Partial<IConsumerInfoLike> = {}): IConsumerInfoLike {
  return {
    name,
    created: "2026-11-22T12:00:00.000Z",
    config: { durable_name: name, filter_subject: "github.>" },
    num_pending: 0,
    num_ack_pending: 0,
    num_redelivered: 0,
    delivered: { stream_seq: 4, last_active: "2026-11-22T12:29:00.000Z" },
    ...overrides,
  };
}

describe("summary", () => {
  it("aggregates subject counts by repository, event and action, with limits", async () => {
    const fake = createFakeJetStream({
      messages: [...fixture_messages, fixture_issueOpened],
      config: {
        max_bytes: 1024,
        max_age: 2_592_000_000_000_000,
        max_msg_size: 8,
        duplicate_window: 86_400_000_000_000,
      },
    });
    const summary = await createGithubStream(fake.api, "GITHUB").summary();
    expect(summary).toMatchObject({
      stream: "GITHUB",
      messages: 5,
      firstSequence: 1,
      lastSequence: 5,
      firstReceivedAt: "2026-11-22T12:00:00.000Z",
      lastReceivedAt: "2026-11-22T12:04:00.000Z",
      limits: { maxBytes: 1024, maxAgeSeconds: 2_592_000, maxMessageBytes: 8, duplicateWindowSeconds: 86_400 },
    });
    expect(summary.bytes).toBeGreaterThan(0);
    expect(summary.repositories).toEqual([
      { name: "example/field-notes", count: 4 },
      { name: "example/status-page", count: 1 },
    ]);
    expect(summary.events[0]).toEqual({ name: "issues", count: 2 });
    expect(summary.actions.map((count) => count.name)).toEqual([
      "issues.opened",
      "ping.none",
      "push.none",
      "workflow_run.completed",
    ]);
  });

  it("reports an empty stream without timestamps or unset limits", async () => {
    const summary = await createGithubStream(createFakeJetStream().api, "GITHUB").summary();
    expect(summary).toMatchObject({
      messages: 0,
      firstReceivedAt: null,
      lastReceivedAt: null,
      limits: { maxBytes: null, maxAgeSeconds: null, maxMessageBytes: null, duplicateWindowSeconds: null },
      repositories: [],
    });
  });
});

describe("subscribers", () => {
  it("hides the dashboard reader and classifies the rest", async () => {
    const fake = createFakeJetStream({
      consumers: [
        consumer(`${READER_PREFIX}_abc_1`),
        consumer("issue-bot", {
          config: { durable_name: "issue-bot", filter_subjects: ["github.*.*.issues.*", "github.x.>"] },
        }),
        consumer("deploy-bot", { num_pending: 3 }),
        consumer("old-bot", {
          num_ack_pending: 1,
          delivered: { stream_seq: 1, last_active: "2026-11-22T12:00:00.000Z" },
        }),
        consumer("new-bot", { num_pending: 1, created: "2026-11-22T12:25:00.000Z", delivered: { stream_seq: 0 } }),
        consumer("never-bot", { num_pending: 1, created: "not a date", delivered: { stream_seq: 0 } }),
        consumer("nanos-bot", {
          num_pending: 1,
          config: {},
          delivered: { stream_seq: 2, last_active: Date.parse("2026-11-22T12:29:30.000Z") * 1_000_000 },
        }),
      ],
    });
    const subscribers = await createGithubStream(fake.api, "GITHUB").subscribers(now);
    const byName = new Map(subscribers.map((subscriber) => [subscriber.name, subscriber]));
    expect([...byName.keys()]).toEqual(["deploy-bot", "issue-bot", "nanos-bot", "never-bot", "new-bot", "old-bot"]);
    expect(byName.get("issue-bot")).toMatchObject({
      status: "caught-up",
      isDurable: true,
      filterSubjects: ["github.*.*.issues.*", "github.x.>"],
      lastActiveAt: "2026-11-22T12:29:00.000Z",
      createdAt: "2026-11-22T12:00:00.000Z",
    });
    expect(byName.get("deploy-bot")).toMatchObject({ status: "behind", pending: 3, filterSubjects: ["github.>"] });
    expect(byName.get("old-bot")).toMatchObject({ status: "stalled", awaitingAck: 1 });
    expect(byName.get("new-bot")).toMatchObject({ status: "behind", lastActiveAt: null });
    expect(byName.get("never-bot")).toMatchObject({ status: "stalled", createdAt: null });
    expect(byName.get("nanos-bot")).toMatchObject({
      status: "behind",
      isDurable: false,
      filterSubjects: [],
      lastActiveAt: "2026-11-22T12:29:30.000Z",
    });
  });
});

describe("payload", () => {
  it("returns the stored payload and headers, or null once it is gone", async () => {
    const stream = createGithubStream(createFakeJetStream({ messages: fixture_messages }).api, "GITHUB");
    const payload = await stream.payload(2);
    expect(payload).toMatchObject({
      sequence: 2,
      subject: "github.example.field-notes.issues.opened",
      receivedAt: "2026-11-22T12:01:00.000Z",
      headers: { "X-GitHub-Event": "issues", "X-GitHub-Delivery": "delivery-2" },
    });
    expect(JSON.parse(payload?.payload ?? "{}").issue.number).toBe(42);
    expect(await stream.payload(99)).toBeNull();
  });
});

describe("follow", () => {
  it("reads stored events, then new ones, until stopped", async () => {
    const fake = createFakeJetStream({ messages: fixture_messages.slice(0, 2) });
    const received: IStreamMessage[] = [];
    const follower = await createGithubStream(fake.api, "GITHUB").follow((message) => received.push(message));
    await Bun.sleep(0);
    expect(received.map((message) => [message.sequence, message.pending])).toEqual([
      [1, 1],
      [2, 0],
    ]);
    const third = fixture_messages[2];
    assert(third);
    fake.publish(third);
    await Bun.sleep(0);
    expect(received.at(-1)).toMatchObject({ sequence: 3, subject: third.subject, pending: 0 });
    expect(received.at(-1)?.headers["X-GitHub-Event"]).toBe("push");
    follower.stop();
    await follower.done;
  });

  it("names each reader uniquely so a restart never reuses the previous reader's position", async () => {
    const fake = createFakeJetStream({ messages: fixture_messages });
    const stream = createGithubStream(fake.api, "GITHUB");
    const first = await stream.follow(() => {});
    const second = await stream.follow(() => {});
    first.stop();
    second.stop();
    const [firstPrefix, secondPrefix] = fake.namePrefixes();
    expect(firstPrefix).toStartWith(`${READER_PREFIX}-`);
    expect(secondPrefix).toStartWith(`${READER_PREFIX}-`);
    expect(firstPrefix).not.toBe(secondPrefix);
  });
});

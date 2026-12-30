import { expect, it } from "bun:test";
import { createAppRouter } from "../appRouter";
import { createEventIndex } from "../createEventIndex";
import { createGithubStream, type IGithubStream } from "../createGithubStream";
import { summarizeEvent } from "../summarizeEvent";
import { createFakeJetStream } from "../testing/createFakeJetStream";
import { fixture_messages } from "./fixtures";

async function connectedCaller() {
  const stream = createGithubStream(createFakeJetStream({ messages: fixture_messages }).api, "GITHUB");
  const index = createEventIndex(100);
  const follower = await stream.follow((message) => index.add(summarizeEvent(message), message.pending === 0));
  await Bun.sleep(0);
  follower.stop();
  return createAppRouter({ stream: () => stream, index, now: Date.now }).createCaller({});
}

it("lists and filters indexed events", async () => {
  const caller = await connectedCaller();
  const all = await caller.events.list({});
  expect(all.events.map((event) => event.sequence)).toEqual([4, 3, 2, 1]);
  expect(all).toMatchObject({ isCaughtUp: true, isConnected: true, hasMore: false, indexed: 4 });
  const issues = await caller.events.list({ event: "issues", repository: "field-notes", limit: 1 });
  expect(issues.events.map((event) => event.title)).toEqual(["#42 Dashboard shows stale events"]);
  await expect(caller.events.list({ limit: 0 })).rejects.toThrow();
  await expect(caller.events.list({ owner: "" })).rejects.toThrow();
});

it("returns payloads, stream summary and subscribers", async () => {
  const caller = await connectedCaller();
  expect((await caller.events.payload({ sequence: 1 })).subject).toBe("github.example.field-notes.ping.none");
  await expect(caller.events.payload({ sequence: 50 })).rejects.toThrow("This event is no longer in the stream.");
  expect((await caller.stream.summary()).messages).toBe(4);
  expect(await caller.subscribers.list()).toEqual([]);
});

it("reports the stream as unavailable while NATS is unreachable", async () => {
  const caller = createAppRouter({
    stream: (): IGithubStream | null => null,
    index: createEventIndex(10),
    now: Date.now,
  }).createCaller({});
  expect(await caller.events.list({})).toMatchObject({ events: [], isConnected: false, isCaughtUp: false });
  await expect(caller.stream.summary()).rejects.toThrow("The event stream is not reachable yet.");
  await expect(caller.subscribers.list()).rejects.toThrow("The event stream is not reachable yet.");
  await expect(caller.events.payload({ sequence: 1 })).rejects.toThrow("The event stream is not reachable yet.");
});

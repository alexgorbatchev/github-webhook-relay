import assert from "node:assert";
import { afterEach, beforeEach, expect, it, spyOn } from "bun:test";
import { z } from "zod";
import { startApplication, type IApplication, type INatsSession } from "../startApplication";
import { createFakeJetStream, type IFakeJetStreamOptions } from "../testing/createFakeJetStream";
import { fixture_environment, fixture_messages } from "./fixtures";

const environment = fixture_environment;
const authorization = {
  Authorization: `Basic ${Buffer.from("relay:" + environment.DASHBOARD_PASSWORD).toString("base64")}`,
};
const started: IApplication[] = [];
let errors: ReturnType<typeof spyOn>;

beforeEach(() => {
  errors = spyOn(console, "error").mockImplementation(() => {});
});

afterEach(async () => {
  await Promise.all(started.splice(0).map((application) => application.shutdown()));
  errors.mockRestore();
});

async function start(options: Omit<Parameters<typeof startApplication>[0], "environment">): Promise<IApplication> {
  const application = await startApplication({ environment, ...options });
  started.push(application);
  return application;
}

function session(options: IFakeJetStreamOptions, closed: string[] = []): INatsSession {
  return {
    api: createFakeJetStream(options).api,
    close: async () => {
      closed.push("closed");
    },
  };
}

const EventListState = z.object({ indexed: z.number(), isCaughtUp: z.boolean(), isConnected: z.boolean() });
type EventListState = z.infer<typeof EventListState>;
const EventListResponse = z.object({ result: z.object({ data: EventListState }) });
type Check = () => Promise<boolean>;

async function listEvents(application: IApplication): Promise<EventListState> {
  const url = new URL("trpc/events.list", application.server.url);
  url.searchParams.set("input", "{}");
  return EventListState.parse(
    EventListResponse.parse(await (await fetch(url, { headers: authorization })).json()).result.data,
  );
}

async function waitFor(check: Check): Promise<void> {
  for (let attempt = 0; attempt < 100 && !(await check()); attempt += 1) await Bun.sleep(5);
  assert(await check(), "condition not met");
}

it("serves health immediately and indexes the stream once connected", async () => {
  const closed: string[] = [];
  const application = await startApplication({
    environment,
    connectNats: async (config) => {
      expect(config).toMatchObject({ natsUrl: "nats://nats:4222", natsUser: "subscriber", stream: "GITHUB" });
      return session({ messages: fixture_messages }, closed);
    },
  });
  const health = await fetch(new URL("health", application.server.url));
  expect(await health.json()).toMatchObject({ status: "ok" });
  await waitFor(async () => (await listEvents(application)).indexed === 4);
  expect(await listEvents(application)).toEqual({ indexed: 4, isCaughtUp: true, isConnected: true });
  await application.shutdown();
  expect(closed).toEqual(["closed"]);
});

it("marks an empty stream as caught up", async () => {
  const application = await start({ connectNats: async () => session({}) });
  await waitFor(async () => (await listEvents(application)).isCaughtUp);
});

it("restarts the reader after its consumer fails", async () => {
  const application = await start({
    retryDelayMs: 1,
    connectNats: async () => session({ messages: fixture_messages, failingFollows: 2 }),
  });
  await waitFor(async () => (await listEvents(application)).indexed === 4);
  expect(errors).toHaveBeenCalledWith("[ERR] dashboard reader: consumer unavailable");
});

it("logs a failed connection and keeps serving", async () => {
  const application = await start({
    connectNats: () => Promise.reject(new Error("authorization violation")),
  });
  await application.reader;
  expect(errors).toHaveBeenCalledWith("[ERR] dashboard could not connect to NATS: authorization violation");
  expect(await listEvents(application)).toEqual({ indexed: 0, isCaughtUp: false, isConnected: false });
});

it("closes a connection that opens after shutdown, without reading from it", async () => {
  const closed: string[] = [];
  const opened = Promise.withResolvers<INatsSession>();
  const fake = createFakeJetStream({ messages: fixture_messages });
  const application = await startApplication({ environment, connectNats: () => opened.promise });
  await application.shutdown();
  opened.resolve({ api: fake.api, close: async () => void closed.push("closed") });
  await application.reader;
  expect(closed).toEqual(["closed"]);
  expect(fake.followAttempts()).toBe(0);
});

it("requires dashboard credentials for the page, assets, and delivery API", async () => {
  const application = await start({ connectNats: async () => session({ messages: fixture_messages }) });
  const url = application.server.url;
  for (const path of [
    "/",
    "/index.html",
    "/trpc/events.list?input=%7B%7D",
    "/trpc/events.payload?input=%7B%22sequence%22%3A1%7D",
  ]) {
    const response = await fetch(new URL(path, url));
    expect(response.status).toBe(401);
    expect(response.headers.get("www-authenticate")).toBe('Basic realm="GitHub Webhook Relay", charset="UTF-8"');
  }
  const wrong = await fetch(url, { headers: { Authorization: "Basic Zm9vOmJhcg==" } });
  expect(wrong.status).toBe(401);
  const page = await fetch(url, { headers: authorization });
  expect(page.status).toBe(200);
  expect(page.headers.get("cache-control")).toBe("no-store");
  expect((await fetch(new URL("/.env", url), { headers: authorization })).status).toBe(404);
  expect((await fetch(url, { method: "POST", headers: authorization })).status).toBe(405);
  await waitFor(async () => (await listEvents(application)).indexed === 4);
});

import { afterEach, describe, expect, it } from "bun:test";
import { startApplication, type IApplication, type IApplicationOptions, type INatsSession } from "../startApplication";
import { fixture_environment, fixture_issuesDelivery } from "./fixtures";
import { createDeliveryRequest, createRecordingPublisher } from "./helpers";

const started: IApplication[] = [];

afterEach(async () => {
  await Promise.all(started.splice(0).map((application) => application.shutdown()));
});

function start(connectNats: IApplicationOptions["connectNats"], environment = fixture_environment) {
  const lines: string[] = [];
  const application = startApplication({ environment, connectNats, log: (line) => lines.push(line) });
  started.push(application);
  return { application, lines };
}

function deliver(application: IApplication, path: string): Promise<Response> {
  return fetch(createDeliveryRequest(new URL(path, application.server.url).href, fixture_issuesDelivery));
}

describe("startApplication", () => {
  it("serves health and stores a signed delivery posted over HTTP", async () => {
    const publisher = createRecordingPublisher();
    let closed = 0;
    const { application, lines } = start(async () => ({ publisher, close: async () => void closed++ }));
    await application.connected;
    const health = await fetch(new URL("/health", application.server.url));
    expect(health.status).toBe(200);
    expect(await health.json()).toEqual({ status: "ok" });
    expect((await deliver(application, "/hooks/github")).status).toBe(200);
    expect(publisher.messages.map((message) => message.subject)).toEqual([fixture_issuesDelivery.subject]);
    expect(lines[0]).toBe("[OK] receiver connected to NATS as publisher");
    await application.shutdown();
    expect(closed).toBe(1);
  });

  it("only exposes the webhook and health routes on the receiver", async () => {
    const publisher = createRecordingPublisher();
    const { application } = start(async () => ({ publisher, close: async () => {} }));
    await application.connected;
    expect((await fetch(application.server.url)).status).toBe(404);
    expect((await deliver(application, "/trpc/events.list")).status).toBe(404);
    expect(publisher.messages).toEqual([]);
  });

  it("answers 503 and logs the reason when NATS cannot be reached", async () => {
    const { application, lines } = start(async () => Promise.reject(new Error("connection refused")));
    await application.connected;
    expect((await deliver(application, "/hooks/github")).status).toBe(503);
    expect(lines[0]).toBe("[ERR] receiver could not connect to NATS: connection refused");
  });

  it("closes a connection that opens after shutdown began", async () => {
    const { promise, resolve } = Promise.withResolvers<INatsSession>();
    let closed = 0;
    const { application } = start(() => promise);
    await application.shutdown();
    resolve({ publisher: createRecordingPublisher(), close: async () => void closed++ });
    await application.connected;
    expect(closed).toBe(1);
  });
});

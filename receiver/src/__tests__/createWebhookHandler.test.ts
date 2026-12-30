import { describe, expect, it } from "bun:test";
import { createWebhookHandler } from "../createWebhookHandler";
import type { IJetStreamPublisher } from "../publishDelivery";
import { fixture_config, fixture_issuesDelivery } from "./fixtures";
import { createDeliveryRequest, createFailingPublisher, createRecordingPublisher, signBody } from "./helpers";

const url = "http://receiver.test/hooks/github";

function createHandler(publisher: IJetStreamPublisher | null) {
  const lines: string[] = [];
  const handler = createWebhookHandler({
    secret: fixture_config.webhookSecret,
    publisher: () => publisher,
    publishTimeoutMs: 1000,
    log: (line) => lines.push(line),
  });
  return { handler, lines };
}

describe("createWebhookHandler", () => {
  it("stores a signed delivery byte for byte and answers 200 with an empty body", async () => {
    const publisher = createRecordingPublisher();
    const { handler, lines } = createHandler(publisher);
    const response = await handler(createDeliveryRequest(url, fixture_issuesDelivery));
    expect(response.status).toBe(200);
    expect(await response.text()).toBe("");
    const [message] = publisher.messages;
    expect(message?.subject).toBe(fixture_issuesDelivery.subject);
    expect(message?.payload).toEqual(fixture_issuesDelivery.body);
    expect(message?.options.msgID).toBe("delivery-1");
    expect(message?.options.headers?.get("X-GitHub-Hook-ID")).toBe("42");
    expect(lines).toEqual([`github delivery=delivery-1 subject=${fixture_issuesDelivery.subject}`]);
  });

  it("answers 200 for a redelivery that JetStream deduplicates, and logs it as a duplicate", async () => {
    const publisher = createRecordingPublisher();
    const { handler, lines } = createHandler(publisher);
    await handler(createDeliveryRequest(url, fixture_issuesDelivery));
    const response = await handler(createDeliveryRequest(url, fixture_issuesDelivery));
    expect(response.status).toBe(200);
    expect(lines[1]).toEndWith(" duplicate");
  });

  it("refuses an unsigned delivery with 401 and stores nothing", async () => {
    const publisher = createRecordingPublisher();
    const { handler } = createHandler(publisher);
    const response = await handler(createDeliveryRequest(url, fixture_issuesDelivery, { "X-Hub-Signature-256": null }));
    expect(response.status).toBe(401);
    expect(await response.text()).toBe("invalid signature\n");
    expect(publisher.messages).toHaveLength(0);
  });

  it("refuses a wrongly signed delivery with 401", async () => {
    const { handler } = createHandler(createRecordingPublisher());
    const forged = signBody("not-the-shared-secret", fixture_issuesDelivery.body);
    const response = await handler(
      createDeliveryRequest(url, fixture_issuesDelivery, { "X-Hub-Signature-256": forged }),
    );
    expect(response.status).toBe(401);
  });

  it("refuses methods other than POST with 405", async () => {
    const { handler } = createHandler(createRecordingPublisher());
    const response = await handler(new Request(url));
    expect(response.status).toBe(405);
    expect(response.headers.get("Allow")).toBe("POST");
  });

  it("answers 400 to a signed delivery without GitHub's delivery headers", async () => {
    const publisher = createRecordingPublisher();
    const { handler } = createHandler(publisher);
    const response = await handler(createDeliveryRequest(url, fixture_issuesDelivery, { "X-GitHub-Delivery": null }));
    expect(response.status).toBe(400);
    expect(await response.text()).toBe("missing delivery headers\n");
    expect(publisher.messages).toHaveLength(0);
  });

  it("answers 400 to a signed body that is not JSON", async () => {
    const publisher = createRecordingPublisher();
    const { handler, lines } = createHandler(publisher);
    const form = { ...fixture_issuesDelivery, body: new TextEncoder().encode("payload=%7B%7D") };
    const response = await handler(createDeliveryRequest(url, form));
    expect(response.status).toBe(400);
    expect(await response.text()).toBe("invalid payload\n");
    expect(publisher.messages).toHaveLength(0);
    expect(lines).toEqual(["github delivery=delivery-1 rejected: invalid JSON payload"]);
  });

  it("answers 503 while NATS is not connected", async () => {
    const { handler, lines } = createHandler(null);
    const response = await handler(createDeliveryRequest(url, fixture_issuesDelivery));
    expect(response.status).toBe(503);
    expect(lines[0]).toContain("not connected to NATS");
  });

  it("answers 502 when JetStream does not acknowledge the write", async () => {
    const { handler, lines } = createHandler(createFailingPublisher("timeout"));
    const response = await handler(createDeliveryRequest(url, fixture_issuesDelivery));
    expect(response.status).toBe(502);
    expect(lines[0]).toEndWith("failed: timeout");
  });
});

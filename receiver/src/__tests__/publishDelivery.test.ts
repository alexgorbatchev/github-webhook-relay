import { describe, expect, it } from "bun:test";
import { publishDelivery } from "../publishDelivery";
import { fixture_issuesDelivery } from "./fixtures";
import { createRecordingPublisher } from "./helpers";

describe("publishDelivery", () => {
  it("publishes the unchanged body with the delivery headers and the delivery ID as Nats-Msg-Id", async () => {
    const publisher = createRecordingPublisher();
    const ack = await publishDelivery(publisher, fixture_issuesDelivery, 8000);
    expect(ack.duplicate).toBe(false);
    const [message] = publisher.messages;
    expect(message?.subject).toBe("github.octocat.issues.issues.opened");
    expect(message?.payload).toBe(fixture_issuesDelivery.body);
    expect(message?.options.msgID).toBe("delivery-1");
    expect(message?.options.timeout).toBe(8000);
    expect(message?.options.headers?.get("X-GitHub-Event")).toBe("issues");
    expect(message?.options.headers?.get("X-GitHub-Delivery")).toBe("delivery-1");
    expect(message?.options.headers?.get("X-GitHub-Hook-ID")).toBe("42");
  });

  it("omits the hook ID header when GitHub sent none", async () => {
    const publisher = createRecordingPublisher();
    await publishDelivery(publisher, { ...fixture_issuesDelivery, hookId: null }, 1);
    expect(publisher.messages[0]?.options.headers?.has("X-GitHub-Hook-ID")).toBe(false);
  });

  it("returns JetStream's duplicate flag for a redelivered ID", async () => {
    const publisher = createRecordingPublisher();
    await publishDelivery(publisher, fixture_issuesDelivery, 1);
    expect((await publishDelivery(publisher, fixture_issuesDelivery, 1)).duplicate).toBe(true);
  });
});

import { headers } from "@nats-io/transport-node";
import type { JetStreamPublishOptions, PubAck } from "@nats-io/jetstream";

/** The part of the JetStream client the receiver uses. */
export interface IJetStreamPublisher {
  publish(subject: string, payload: Uint8Array, options: Partial<JetStreamPublishOptions>): Promise<PubAck>;
}

export interface IDelivery {
  /** `X-GitHub-Delivery`; also the JetStream message ID that deduplicates redeliveries. */
  id: string;
  event: string;
  hookId: string | null;
  subject: string;
  /** GitHub's payload bytes, unchanged. */
  body: Uint8Array<ArrayBuffer>;
}

/** Writes one delivery to JetStream and resolves once the stream acknowledges it. */
export async function publishDelivery(
  publisher: IJetStreamPublisher,
  delivery: IDelivery,
  timeoutMs: number,
): Promise<PubAck> {
  const messageHeaders = headers();
  messageHeaders.set("X-GitHub-Event", delivery.event);
  messageHeaders.set("X-GitHub-Delivery", delivery.id);
  if (delivery.hookId) messageHeaders.set("X-GitHub-Hook-ID", delivery.hookId);
  // msgID makes the client send Nats-Msg-Id, which JetStream deduplicates within the stream's duplicate window.
  return publisher.publish(delivery.subject, delivery.body, {
    msgID: delivery.id,
    headers: messageHeaders,
    timeout: timeoutMs,
  });
}

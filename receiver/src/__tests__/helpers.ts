import type { JetStreamPublishOptions, PubAck } from "@nats-io/jetstream";
import type { IDelivery, IJetStreamPublisher } from "../publishDelivery";
import { fixture_config } from "./fixtures";

export interface IFakeNatsServer {
  url: string;
  /** The parsed CONNECT options of each client, in connection order. */
  connects: unknown[];
  stop(): void;
}

/**
 * Speaks just enough of the NATS client protocol for a real client to connect: INFO on open, PONG to each PING,
 * and records each CONNECT so tests can see the credentials the client sent.
 */
export function startFakeNatsServer(): IFakeNatsServer {
  const connects: unknown[] = [];
  const buffers = new Map<unknown, string>();
  const info = { server_id: "fake", version: "2.15.3", proto: 1, headers: true, max_payload: 1048576 };
  const listener = Bun.listen({
    hostname: "127.0.0.1",
    port: 0,
    socket: {
      open(socket) {
        buffers.set(socket, "");
        socket.write(`INFO ${JSON.stringify(info)}\r\n`);
      },
      data(socket, data) {
        const lines = (buffers.get(socket) + data.toString()).split("\r\n");
        buffers.set(socket, lines.pop() ?? "");
        for (const line of lines) {
          if (line.startsWith("CONNECT ")) connects.push(JSON.parse(line.slice("CONNECT ".length)));
          if (line === "PING") socket.write("PONG\r\n");
        }
      },
      close(socket) {
        buffers.delete(socket);
      },
    },
  });
  return { url: `nats://127.0.0.1:${listener.port}`, connects, stop: () => listener.stop(true) };
}

/** Signs bytes the way GitHub does: `sha256=` plus the hex HMAC-SHA256 under the secret. */
export function signBody(secret: string, body: Uint8Array<ArrayBuffer>): string {
  return `sha256=${new Bun.CryptoHasher("sha256", secret).update(body).digest("hex")}`;
}

/**
 * The HTTP request GitHub sends for a delivery, signed with the fixture secret.
 * `overrides` replace headers or, with `null`, remove them.
 */
export function createDeliveryRequest(
  url: string,
  delivery: IDelivery,
  overrides: Record<string, string | null> = {},
): Request {
  const headers = new Headers({
    "Content-Type": "application/json",
    "X-GitHub-Event": delivery.event,
    "X-GitHub-Delivery": delivery.id,
    "X-Hub-Signature-256": signBody(fixture_config.webhookSecret, delivery.body),
  });
  if (delivery.hookId) headers.set("X-GitHub-Hook-ID", delivery.hookId);
  for (const [name, value] of Object.entries(overrides)) {
    headers.delete(name);
    if (value !== null) headers.set(name, value);
  }
  return new Request(url, { method: "POST", headers, body: delivery.body });
}

export interface IPublishedMessage {
  subject: string;
  payload: Uint8Array;
  options: Partial<JetStreamPublishOptions>;
}

export interface IRecordingPublisher extends IJetStreamPublisher {
  messages: IPublishedMessage[];
}

/** Records each publish and acknowledges it; a repeated msgID is acknowledged as a duplicate, as JetStream does. */
export function createRecordingPublisher(): IRecordingPublisher {
  const messages: IPublishedMessage[] = [];
  const seen = new Set<string>();
  return {
    messages,
    async publish(subject, payload, options): Promise<PubAck> {
      messages.push({ subject, payload, options });
      const id = options.msgID ?? "";
      const duplicate = seen.has(id);
      seen.add(id);
      return { stream: "GITHUB", seq: messages.length, duplicate, domain: "" };
    },
  };
}

/** A publisher whose every write fails the way an unacknowledged JetStream publish does. */
export function createFailingPublisher(message: string): IJetStreamPublisher {
  return {
    async publish(): Promise<PubAck> {
      throw new Error(message);
    },
  };
}

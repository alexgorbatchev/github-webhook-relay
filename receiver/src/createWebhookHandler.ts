import { deriveSubject } from "./deriveSubject";
import { publishDelivery, type IJetStreamPublisher } from "./publishDelivery";
import { verifySignature } from "./verifySignature";

export interface IWebhookHandlerOptions {
  secret: string;
  /** The connected publisher, or `null` while NATS is unreachable. */
  publisher(): IJetStreamPublisher | null;
  publishTimeoutMs: number;
  log(line: string): void;
}

function text(status: number, body: string, extraHeaders: Record<string, string> = {}): Response {
  return new Response(body, { status, headers: { "Content-Type": "text/plain; charset=utf-8", ...extraHeaders } });
}

type ParsedPayload = { ok: true; value: unknown } | { ok: false };

function parseJson(body: Uint8Array): ParsedPayload {
  try {
    return { ok: true, value: JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(body)) };
  } catch {
    return { ok: false };
  }
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/**
 * Accepts GitHub webhook deliveries: verifies the signature over the raw body, derives the subject and stores the
 * unchanged payload in JetStream. Responds 200 only after the stream acknowledges the write.
 */
export function createWebhookHandler(options: IWebhookHandlerOptions) {
  return async (request: Request): Promise<Response> => {
    if (request.method !== "POST") return text(405, "method not allowed\n", { Allow: "POST" });
    const body = await request.bytes();
    if (!(await verifySignature(options.secret, body, request.headers.get("X-Hub-Signature-256"))))
      return text(401, "invalid signature\n");
    const id = request.headers.get("X-GitHub-Delivery");
    const event = request.headers.get("X-GitHub-Event");
    if (!id || !event) return text(400, "missing delivery headers\n");
    const payload = parseJson(body);
    if (!payload.ok) {
      options.log(`github delivery=${id} rejected: invalid JSON payload`);
      return text(400, "invalid payload\n");
    }
    const subject = deriveSubject(payload.value, event);
    const publisher = options.publisher();
    if (!publisher) {
      options.log(`github delivery=${id} subject=${subject} failed: not connected to NATS`);
      return text(503, "event stream unavailable\n");
    }
    try {
      const ack = await publishDelivery(
        publisher,
        { id, event, hookId: request.headers.get("X-GitHub-Hook-ID"), subject, body },
        options.publishTimeoutMs,
      );
      options.log(`github delivery=${id} subject=${subject}${ack.duplicate ? " duplicate" : ""}`);
      return new Response(null, { status: 200 });
    } catch (error) {
      options.log(`github delivery=${id} subject=${subject} failed: ${errorMessage(error)}`);
      return text(502, "event stream did not accept the delivery\n");
    }
  };
}

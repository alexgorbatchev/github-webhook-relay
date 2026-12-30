import type { Server } from "bun";
import { createConfig, type Environment, type IConfig } from "./config";
import { createWebhookHandler } from "./createWebhookHandler";
import type { IJetStreamPublisher } from "./publishDelivery";

export const WEBHOOK_PATH = "/hooks/github";

export interface INatsSession {
  publisher: IJetStreamPublisher;
  close(): Promise<void>;
}

export interface IApplicationOptions {
  environment: Environment;
  /** Resolves once connected; implementations retry until the server is reachable. */
  connectNats(config: IConfig): Promise<INatsSession>;
  log(line: string): void;
}

export interface IApplication {
  server: Server<undefined>;
  /** Settles once NATS is connected, or after connecting fails for good. */
  connected: Promise<void>;
  shutdown(): Promise<void>;
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/** Serves the webhook route at once and connects to NATS in the background; deliveries get 503 until it connects. */
export function startApplication(options: IApplicationOptions): IApplication {
  const { environment } = options;
  const config = createConfig(environment);
  let session: INatsSession | null = null;
  let isStopped = false;
  const handler = createWebhookHandler({
    secret: config.webhookSecret,
    publisher: () => session?.publisher ?? null,
    publishTimeoutMs: config.publishTimeoutMs,
    log: options.log,
  });

  const server = Bun.serve({
    port: Number(environment.PORT ?? 8787),
    hostname: environment.HOST ?? "127.0.0.1",
    maxRequestBodySize: 8 * 1024 * 1024,
    routes: {
      [WEBHOOK_PATH]: handler,
      "/health": { GET: () => Response.json({ status: "ok" }) },
    },
    fetch: () => new Response("Not found", { status: 404 }),
  });

  const connected = (async () => {
    try {
      const opened = await options.connectNats(config);
      // Shutdown ran while connecting, so it had no session to close.
      if (isStopped) {
        await opened.close();
        return;
      }
      session = opened;
      options.log(`[OK] receiver connected to NATS as ${config.natsUser}`);
    } catch (error) {
      options.log(`[ERR] receiver could not connect to NATS: ${errorMessage(error)}`);
    }
  })();

  return {
    server,
    connected,
    async shutdown() {
      isStopped = true;
      await server.stop();
      const opened = session;
      session = null;
      await opened?.close();
    },
  };
}

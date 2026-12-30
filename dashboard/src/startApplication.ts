import { resolve } from "node:path";
import { createDashboardServer } from "./createDashboardServer";
import { createAppRouter } from "./appRouter";
import { createConfig, type IConfig } from "./config";
import { createEventIndex } from "./createEventIndex";
import { createGithubStream, type IGithubStream, type IJetStreamApi } from "./createGithubStream";
import { summarizeEvent } from "./summarizeEvent";

export interface INatsSession {
  api: IJetStreamApi;
  close(): Promise<void>;
}

export interface IApplicationOptions {
  environment: Record<string, string | undefined>;
  /** Resolves once connected; implementations retry until the server is reachable. */
  connectNats(config: IConfig): Promise<INatsSession>;
  /** Delay before the reader restarts after its consumer fails. */
  retryDelayMs?: number;
}

export interface IApplication {
  server: ReturnType<typeof createDashboardServer>;
  /** Settles when the reader stops for good: after shutdown, or if connecting fails. */
  reader: Promise<void>;
  shutdown(): Promise<void>;
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

export async function startApplication(options: IApplicationOptions): Promise<IApplication> {
  const { environment } = options;
  const config = createConfig(environment);
  const index = createEventIndex(config.indexCapacity);
  let stream: IGithubStream | null = null;
  let session: INatsSession | null = null;
  let stopReader = (): void => {};
  let isStopped = false;

  const server = createDashboardServer({
    user: config.dashboardUser,
    password: config.dashboardPassword,
    router: createAppRouter({ stream: () => stream, index, now: Date.now }),
    publicDirectory: resolve(environment.PUBLIC_DIRECTORY ?? "./frontend/dist"),
    port: Number(environment.PORT ?? 8788),
    hostname: environment.HOST ?? "127.0.0.1",
  });

  async function runReader(connected: IGithubStream): Promise<void> {
    while (!isStopped) {
      try {
        const follower = await connected.follow((message) => index.add(summarizeEvent(message), message.pending === 0));
        if (isStopped) {
          follower.stop();
          await follower.done;
          return;
        }
        stopReader = follower.stop;
        try {
          // An empty stream delivers nothing, so the reader would otherwise never report being caught up.
          if ((await connected.summary()).messages === 0) index.markCaughtUp();
          await follower.done;
        } finally {
          follower.stop();
        }
      } catch (error) {
        console.error(`[ERR] dashboard reader: ${errorMessage(error)}`);
      }
      if (!isStopped) await Bun.sleep(options.retryDelayMs ?? 5000);
    }
  }

  const reader = (async () => {
    try {
      const opened = await options.connectNats(config);
      // Shutdown ran while connecting, so it had no session to close.
      if (isStopped) {
        await opened.close();
        return;
      }
      session = opened;
      stream = createGithubStream(opened.api, config.stream);
      await runReader(stream);
    } catch (error) {
      console.error(`[ERR] dashboard could not connect to NATS: ${errorMessage(error)}`);
    }
  })();

  return {
    server,
    reader,
    async shutdown() {
      isStopped = true;
      stopReader();
      const opened = session;
      session = null;
      stream = null;
      await opened?.close();
      await server.stop();
    },
  };
}

import { connect } from "@nats-io/transport-node";
import { jetstream } from "@nats-io/jetstream";
import type { IConfig } from "./config";
import type { INatsSession } from "./startApplication";

/** Connects as the publish-only identity and keeps reconnecting for the life of the process. */
export async function connectNats(config: IConfig): Promise<INatsSession> {
  const connection = await connect({
    servers: config.natsUrl,
    user: config.natsUser,
    pass: config.natsPassword,
    name: "github-webhook",
    waitOnFirstConnect: true,
    maxReconnectAttempts: -1,
  });
  return { publisher: jetstream(connection), close: () => connection.close() };
}

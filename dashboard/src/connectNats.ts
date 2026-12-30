import { connect } from "@nats-io/transport-node";
import { jetstream, jetstreamManager } from "@nats-io/jetstream";
import type { IConfig } from "./config";
import { READER_PREFIX } from "./createGithubStream";
import type { INatsSession } from "./startApplication";

/** Connects with the read-only subscriber identity, retrying until NATS is reachable. */
export async function connectNats(config: IConfig): Promise<INatsSession> {
  const connection = await connect({
    servers: config.natsUrl,
    user: config.natsUser,
    pass: config.natsPassword,
    name: READER_PREFIX,
    waitOnFirstConnect: true,
    maxReconnectAttempts: -1,
  });
  try {
    const manager = await jetstreamManager(connection);
    return {
      api: { manager, client: jetstream(connection) },
      close: () => connection.close(),
    };
  } catch (error) {
    await connection.close();
    throw error;
  }
}

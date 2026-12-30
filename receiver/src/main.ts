import { connectNats } from "./connectNats";
import { startApplication } from "./startApplication";

export const application = startApplication({ environment: process.env, connectNats, log: console.log });
console.log(`[OK] Webhook receiver listening on ${application.server.url}`);

export async function shutdown(): Promise<void> {
  process.off("SIGTERM", shutdown);
  process.off("SIGINT", shutdown);
  await application.shutdown();
}
process.once("SIGTERM", shutdown);
process.once("SIGINT", shutdown);

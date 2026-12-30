import { connectNats } from "./connectNats";
import { startApplication } from "./startApplication";

const application = await startApplication({ environment: process.env, connectNats });
console.log(`[OK] Dashboard listening on ${application.server.url}`);

async function shutdown(): Promise<void> {
  await application.shutdown();
  process.exit(0);
}
process.once("SIGTERM", shutdown);
process.once("SIGINT", shutdown);

import { fixture_messages } from "../dashboard/src/__tests__/fixtures";
import { startApplication } from "../dashboard/src/startApplication";
import { createFakeJetStream } from "../dashboard/src/testing/createFakeJetStream";

const password = process.env.GLOSSARY_DASHBOARD_PASSWORD;
if (!password) throw new Error("Use bun run glossary to start the screenshot fixture");
Date.now = () => Date.UTC(2026, 10, 22, 12, 5);

const fixture = createFakeJetStream({
  messages: fixture_messages,
  config: {
    max_age: 2592000000000000,
    max_bytes: 1073741824,
    max_msg_size: 8388608,
    duplicate_window: 86400000000000,
  },
  consumers: [
    {
      name: "deploy-worker",
      config: { durable_name: "deploy-worker", filter_subject: "github.example.field-notes.push.none" },
      created: "2026-11-22T11:00:00Z",
      delivered: { stream_seq: 3, last_active: "2026-11-22T12:01:00Z" },
      num_pending: 0,
      num_ack_pending: 0,
      num_redelivered: 0,
    },
    {
      name: "issue-triage",
      config: { durable_name: "issue-triage", filter_subject: "github.example.*.issues.opened" },
      created: "2026-11-22T12:00:00Z",
      delivered: { stream_seq: 0 },
      num_pending: 1,
      num_ack_pending: 0,
      num_redelivered: 0,
    },
  ],
});
const application = await startApplication({
  environment: {
    NATS_URL: "nats://fixture",
    NATS_PASSWORD: password,
    DASHBOARD_PASSWORD: password,
    PORT: "38930",
  },
  connectNats: async () => ({ api: fixture.api, close: async () => {} }),
});
process.once("SIGTERM", async () => {
  await application.shutdown();
  process.exit(0);
});

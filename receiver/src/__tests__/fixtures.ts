import type { Environment, IConfig } from "../config";
import type { IDelivery } from "../publishDelivery";

export const fixture_config: IConfig = {
  webhookSecret: "example-only-example-only",
  natsUrl: "nats://127.0.0.1:4222",
  natsUser: "publisher",
  natsPassword: "publisher-password",
  publishTimeoutMs: 8000,
};

export const fixture_environment: Environment = {
  GITHUB_WEBHOOK_SECRET: fixture_config.webhookSecret,
  NATS_URL: fixture_config.natsUrl,
  NATS_PASSWORD: fixture_config.natsPassword,
  PORT: "0",
  HOST: "127.0.0.1",
};

/** An issues delivery as GitHub sends it: unsorted keys and its own whitespace, which the signature covers. */
export const fixture_issuesDelivery: IDelivery = {
  id: "delivery-1",
  event: "issues",
  hookId: "42",
  subject: "github.octocat.issues.issues.opened",
  body: new TextEncoder().encode(
    '{"action":"opened",  "repository":{"name":"Issues","owner":{"login":"Octocat"}},"issue":{"number":1}}',
  ),
};

/** Process environment variables as the receiver reads them. */
export type Environment = Record<string, string | undefined>;

export interface IConfig {
  webhookSecret: string;
  natsUrl: string;
  natsUser: string;
  natsPassword: string;
  publishTimeoutMs: number;
}

/** GitHub accepts any secret; a short one is guessable, so the receiver refuses to start with it. */
const MINIMUM_SECRET_LENGTH = 16;

/** Returns the value unchanged: secrets must match byte for byte. */
function required(environment: Environment, name: string): string {
  const value = environment[name];
  if (!value?.trim()) throw new Error(`Set ${name}`);
  return value;
}

export function createConfig(environment: Environment): IConfig {
  const webhookSecret = required(environment, "GITHUB_WEBHOOK_SECRET");
  if (webhookSecret.length < MINIMUM_SECRET_LENGTH)
    throw new Error(`GITHUB_WEBHOOK_SECRET must be at least ${MINIMUM_SECRET_LENGTH} characters`);
  const publishTimeoutMs = Number(environment.NATS_PUBLISH_TIMEOUT_MS ?? 8000);
  if (!Number.isInteger(publishTimeoutMs) || publishTimeoutMs < 1)
    throw new Error("NATS_PUBLISH_TIMEOUT_MS must be a positive integer");
  return {
    webhookSecret,
    natsUrl: required(environment, "NATS_URL"),
    natsUser: environment.NATS_USER?.trim() || "publisher",
    natsPassword: required(environment, "NATS_PASSWORD"),
    publishTimeoutMs,
  };
}

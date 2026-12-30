import { describe, expect, it } from "bun:test";
import { createConfig } from "../config";
import { fixture_config, fixture_environment } from "./fixtures";

describe("createConfig", () => {
  it("reads the secret, NATS settings and defaults", () => {
    expect(createConfig(fixture_environment)).toEqual(fixture_config);
  });

  it("keeps the secret byte for byte and honours explicit overrides", () => {
    const config = createConfig({
      ...fixture_environment,
      GITHUB_WEBHOOK_SECRET: ` ${fixture_config.webhookSecret} `,
      NATS_USER: "other",
      NATS_PUBLISH_TIMEOUT_MS: "250",
    });
    expect(config.webhookSecret).toBe(` ${fixture_config.webhookSecret} `);
    expect(config.natsUser).toBe("other");
    expect(config.publishTimeoutMs).toBe(250);
  });

  it.each(["GITHUB_WEBHOOK_SECRET", "NATS_URL", "NATS_PASSWORD"])("requires %s", (name) => {
    expect(() => createConfig({ ...fixture_environment, [name]: " " })).toThrow(`Set ${name}`);
  });

  it("refuses a secret shorter than 16 characters", () => {
    expect(() => createConfig({ ...fixture_environment, GITHUB_WEBHOOK_SECRET: "short" })).toThrow("at least 16");
  });

  it("refuses an invalid publish timeout", () => {
    expect(() => createConfig({ ...fixture_environment, NATS_PUBLISH_TIMEOUT_MS: "0" })).toThrow("positive integer");
  });
});

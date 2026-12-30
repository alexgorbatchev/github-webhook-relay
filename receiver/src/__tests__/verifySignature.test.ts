import { describe, expect, it } from "bun:test";
import { verifySignature } from "../verifySignature";
import { fixture_config, fixture_issuesDelivery } from "./fixtures";
import { signBody } from "./helpers";

const secret = fixture_config.webhookSecret;
const rawBody = fixture_issuesDelivery.body;
const rawText = new TextDecoder().decode(rawBody);

describe("verifySignature", () => {
  it("accepts GitHub's signature over the raw body", async () => {
    expect(await verifySignature(secret, rawBody, signBody(secret, rawBody))).toBe(true);
  });

  it("rejects a signature computed over re-serialised JSON of the same payload", async () => {
    const reserialised = JSON.stringify(JSON.parse(rawText));
    expect(reserialised).not.toBe(rawText);
    const signature = signBody(secret, new TextEncoder().encode(reserialised));
    expect(await verifySignature(secret, rawBody, signature)).toBe(false);
  });

  it("rejects a body that differs from the signed bytes", async () => {
    const altered = new TextEncoder().encode(rawText.replace("opened", "closed"));
    expect(await verifySignature(secret, altered, signBody(secret, rawBody))).toBe(false);
  });

  it("rejects a signature made with another secret", async () => {
    expect(await verifySignature(secret, rawBody, signBody("another-secret-value", rawBody))).toBe(false);
  });

  it.each([
    ["a missing header", null],
    ["an empty header", ""],
    ["the SHA-1 header format", `sha1=${"0".repeat(40)}`],
    ["a truncated digest", signBody(secret, rawBody).slice(0, -2)],
    ["a digest without its prefix", signBody(secret, rawBody).slice("sha256=".length)],
    ["non-hex characters", `sha256=${"z".repeat(64)}`],
  ])("rejects %s", async (_name, header) => {
    expect(await verifySignature(secret, rawBody, header)).toBe(false);
  });
});

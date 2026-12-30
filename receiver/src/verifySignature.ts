const SIGNATURE_PREFIX = "sha256=";
const SIGNATURE_PATTERN = /^sha256=[0-9a-f]{64}$/;

/**
 * Checks GitHub's `X-Hub-Signature-256` header: `sha256=` plus the hex HMAC-SHA256 of the exact request bytes.
 * Pass the raw body; parsed and re-serialised JSON covers different bytes and never verifies.
 * Web Crypto's verify compares the MAC in constant time.
 */
export async function verifySignature(
  secret: string,
  body: Uint8Array<ArrayBuffer>,
  header: string | null,
): Promise<boolean> {
  if (!header || !SIGNATURE_PATTERN.test(header)) return false;
  const signature = Buffer.from(header.slice(SIGNATURE_PREFIX.length), "hex");
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["verify"],
  );
  return crypto.subtle.verify("HMAC", key, signature, body);
}

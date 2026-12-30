/** Lowercases a value and replaces every character outside `[a-z0-9_-]` with `_`; a missing or empty value is `none`. */
export function toSubjectToken(value: unknown): string {
  if (value === undefined || value === null || value === "") return "none";
  const text = typeof value === "string" ? value : JSON.stringify(value);
  return text.toLowerCase().replaceAll(/[^a-z0-9_-]/g, "_");
}

/** Reads a nested field, or `undefined` when any step is not an object. */
function readField(value: unknown, path: readonly string[]): unknown {
  let current = value;
  for (const key of path) {
    if (typeof current !== "object" || current === null) return undefined;
    current = Reflect.get(current, key);
  }
  return current;
}

/**
 * Builds `github.<owner>.<repo>.<event>.<action>` from a parsed delivery.
 * `owner` is `repository.owner.login`, else `organization.login`.
 */
export function deriveSubject(payload: unknown, event: string | null): string {
  const owner = readField(payload, ["repository", "owner", "login"]) ?? readField(payload, ["organization", "login"]);
  return ["github", owner, readField(payload, ["repository", "name"]), event, readField(payload, ["action"])]
    .map(toSubjectToken)
    .join(".");
}

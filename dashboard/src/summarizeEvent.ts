import type { IGithubEvent, IStreamMessage } from "./types";

const decoder = new TextDecoder();

interface ISubjectParts {
  owner: string;
  repository: string;
  event: string;
  action: string;
}

/** Splits `github.<owner>.<repo>.<event>.<action>`; any other shape keeps the raw tokens it has. */
export function parseSubject(subject: string): ISubjectParts {
  const [, owner = "none", repository = "none", event = "none", action = "none"] = subject.split(".");
  return { owner, repository, event, action };
}

function readPath(value: unknown, path: readonly string[]): unknown {
  let current = value;
  for (const key of path) {
    if (typeof current !== "object" || current === null || Array.isArray(current)) return undefined;
    current = Reflect.get(current, key);
  }
  return current;
}

function readString(value: unknown, ...path: string[]): string | null {
  const found = readPath(value, path);
  return typeof found === "string" && found.length > 0 ? found : null;
}

function readNumber(value: unknown, ...path: string[]): number | null {
  const found = readPath(value, path);
  return typeof found === "number" ? found : null;
}

function readArrayLength(value: unknown, ...path: string[]): number | null {
  const found = readPath(value, path);
  return Array.isArray(found) ? found.length : null;
}

function firstLine(text: string): string {
  return text.split("\n", 1)[0] ?? text;
}

function plural(count: number, noun: string): string {
  return `${count} ${noun}${count === 1 ? "" : "s"}`;
}

function shortRef(ref: string): string {
  return ref.replace(/^refs\/(heads|tags)\//, "");
}

interface ITitle {
  title: string;
  url: string | null;
}

function numbered(payload: unknown, key: string, prefix: string): ITitle | null {
  const number = readNumber(payload, key, "number");
  const title = readString(payload, key, "title");
  if (number === null || title === null) return null;
  return { title: `${prefix}#${number} ${title}`, url: readString(payload, key, "html_url") };
}

function named(payload: unknown, key: string): ITitle | null {
  const name = readString(payload, key, "name");
  if (name === null) return null;
  const outcome = readString(payload, key, "conclusion") ?? readString(payload, key, "status");
  return { title: outcome ? `${name}: ${outcome}` : name, url: readString(payload, key, "html_url") };
}

function describe(event: string, payload: unknown): ITitle | null {
  switch (event) {
    case "issues":
      return numbered(payload, "issue", "");
    case "issue_comment": {
      const issue = numbered(payload, "issue", "");
      return (
        issue && { title: `Comment on ${issue.title}`, url: readString(payload, "comment", "html_url") ?? issue.url }
      );
    }
    case "pull_request":
      return numbered(payload, "pull_request", "PR ");
    case "pull_request_review":
    case "pull_request_review_comment": {
      const pull = numbered(payload, "pull_request", "PR ");
      return pull && { title: `Review on ${pull.title}`, url: pull.url };
    }
    case "push": {
      const ref = readString(payload, "ref");
      if (ref === null) return null;
      const commits = readArrayLength(payload, "commits") ?? 0;
      const message = readString(payload, "head_commit", "message");
      const summary = `${plural(commits, "commit")} to ${shortRef(ref)}`;
      return { title: message ? `${summary}: ${firstLine(message)}` : summary, url: readString(payload, "compare") };
    }
    case "create":
    case "delete": {
      const ref = readString(payload, "ref");
      const kind = readString(payload, "ref_type");
      return ref && kind ? { title: `${event === "create" ? "Created" : "Deleted"} ${kind} ${ref}`, url: null } : null;
    }
    case "release": {
      const tag = readString(payload, "release", "tag_name");
      return tag ? { title: `Release ${tag}`, url: readString(payload, "release", "html_url") } : null;
    }
    case "workflow_run":
      return named(payload, "workflow_run");
    case "workflow_job":
      return named(payload, "workflow_job");
    case "check_run":
      return named(payload, "check_run");
    case "ping": {
      const zen = readString(payload, "zen");
      return zen ? { title: `Ping: ${zen}`, url: null } : null;
    }
    default:
      return null;
  }
}

function parsePayload(data: Uint8Array): unknown {
  try {
    return JSON.parse(decoder.decode(data));
  } catch {
    return null;
  }
}

/** Builds the feed entry for one stream message; unrecognized payloads fall back to the event and action. */
export function summarizeEvent(message: IStreamMessage): IGithubEvent {
  const parts = parseSubject(message.subject);
  const payload = parsePayload(message.data);
  const described = describe(parts.event, payload);
  const fallback = parts.action === "none" ? parts.event : `${parts.event} ${parts.action}`;
  return {
    sequence: message.sequence,
    receivedAt: message.receivedAt.toISOString(),
    subject: message.subject,
    ...parts,
    deliveryId: message.headers["X-GitHub-Delivery"] ?? null,
    sender: readString(payload, "sender", "login"),
    title: described?.title ?? fallback,
    url: described?.url ?? null,
    conclusion: readString(payload, parts.event, "conclusion"),
    merged: parts.event === "pull_request" && readPath(payload, ["pull_request", "merged"]) === true,
  };
}

import { EVENT_LOG_CAPACITY, EVENT_LOG_LIFETIME_MS } from "./constants";
import type { ISceneEvent } from "./types";

/** How an entry stands out: a failed run, job or check, a published release, or neither. */
export type EventLogKind = "failure" | "release" | "event";

/** One line of the event stream: an event the open scene received, or a quick run of the same one. */
export interface IEventLogEntry {
  /** Unique within the log, and kept when another delivery folds into the entry. */
  key: number;
  /** "owner/name". */
  repository: string;
  /** The event and action tokens of the event's NATS subject, such as `issues.labeled` or `push.none`. */
  subject: string;
  /** The latest folded delivery's title. */
  title: string;
  kind: EventLogKind;
  /** Deliveries folded into this entry. */
  count: number;
  /** When the scene received the latest of them, from the log's clock. */
  at: number;
}

/** The events the open scene received, newest first, for the event stream beside it. */
export interface IEventLog {
  /** Puts an event the scene just received at the top. */
  add(event: ISceneEvent): void;
  /** Forgets every entry, for a scene that changed or remounted. */
  clear(): void;
  /** Removes the entries that have outlived `EVENT_LOG_LIFETIME_MS`. */
  prune(): void;
  /** Newest first; the same array until the log changes. */
  entries(): readonly IEventLogEntry[];
  /** Calls `listener` after every change; returns unsubscribe. */
  subscribe(listener: () => void): () => void;
  /** The log's clock, in milliseconds. */
  now(): number;
}

/** A delivery this soon after the top entry, of the same repository, subject and kind, folds into it. */
const FOLD_MS = 5000;

function kindOf(event: ISceneEvent): EventLogKind {
  if (event.isFailure) return "failure";
  return event.isRelease ? "release" : "event";
}

/**
 * Keeps the event stream's entries. It holds at most `EVENT_LOG_CAPACITY`, newest first, and a burst of the same
 * event from one repository folds into a single counted entry, so the stream stays short and readable at any rate.
 */
export function createEventLog(now: typeof Date.now = Date.now): IEventLog {
  const listeners = new Set<Parameters<IEventLog["subscribe"]>[0]>();
  let entries: readonly IEventLogEntry[] = [];
  let nextKey = 1;

  function publish(next: readonly IEventLogEntry[]): void {
    entries = next;
    for (const listener of listeners) listener();
  }

  return {
    add(event) {
      const at = now();
      const subject = `${event.event}.${event.action ?? "none"}`;
      const kind = kindOf(event);
      const [top, ...rest] = entries;
      const isFold =
        top !== undefined &&
        top.repository === event.repository &&
        top.subject === subject &&
        top.kind === kind &&
        at - top.at < FOLD_MS;
      const entry: IEventLogEntry = {
        key: isFold ? top.key : nextKey++,
        repository: event.repository,
        subject,
        title: event.title,
        kind,
        count: isFold ? top.count + 1 : 1,
        at,
      };
      publish([entry, ...(isFold ? rest : entries)].slice(0, EVENT_LOG_CAPACITY));
    },
    clear() {
      if (entries.length > 0) publish([]);
    },
    prune() {
      const since = now() - EVENT_LOG_LIFETIME_MS;
      const kept = entries.filter((entry) => entry.at > since);
      if (kept.length < entries.length) publish(kept);
    },
    entries: () => entries,
    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    now,
  };
}

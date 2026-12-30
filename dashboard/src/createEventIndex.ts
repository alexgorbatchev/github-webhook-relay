import type { IGithubEvent } from "./types";

export interface IEventFilter {
  owner?: string;
  repository?: string;
  event?: string;
  action?: string;
  /** Only events older than this sequence, for paging back through the feed. */
  before?: number;
  /** Only events newer than this sequence, for picking up arrivals. */
  after?: number;
  limit: number;
}

export interface IEventPage {
  events: IGithubEvent[];
  hasMore: boolean;
  indexed: number;
  isCaughtUp: boolean;
}

export interface IEventIndex {
  add(event: IGithubEvent, isCaughtUp: boolean): void;
  list(filter: IEventFilter): IEventPage;
  markCaughtUp(): void;
}

function matches(event: IGithubEvent, filter: IEventFilter): boolean {
  return (
    (filter.before === undefined || event.sequence < filter.before) &&
    (filter.after === undefined || event.sequence > filter.after) &&
    (filter.owner === undefined || event.owner === filter.owner) &&
    (filter.repository === undefined || event.repository === filter.repository) &&
    (filter.event === undefined || event.event === filter.event) &&
    (filter.action === undefined || event.action === filter.action)
  );
}

/** Keeps the newest `capacity` events in stream order; older ones are still readable by sequence. */
export function createEventIndex(capacity: number): IEventIndex {
  let events: IGithubEvent[] = [];
  let isCaughtUp = false;
  return {
    add(event, caughtUp) {
      const last = events.at(-1);
      // An ordered consumer restarts after a reconnect; skip what was already indexed.
      if (last && event.sequence <= last.sequence) return;
      events.push(event);
      if (events.length > capacity) events = events.slice(events.length - capacity);
      if (caughtUp) isCaughtUp = true;
    },
    list(filter) {
      const page: IGithubEvent[] = [];
      let hasMore = false;
      for (let index = events.length - 1; index >= 0; index -= 1) {
        const event = events[index];
        if (!event || !matches(event, filter)) continue;
        if (page.length === filter.limit) {
          hasMore = true;
          break;
        }
        page.push(event);
      }
      return { events: page, hasMore, indexed: events.length, isCaughtUp };
    },
    markCaughtUp() {
      isCaughtUp = true;
    },
  };
}

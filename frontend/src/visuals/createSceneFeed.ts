import type { GithubEvent } from "../trpc";
import { toSceneEvent } from "./toSceneEvent";
import type { ISceneEvent, ISceneFeed, SceneEventListener } from "./types";

/** The host's side of the feed: it hands over polled events and drives the release clock. */
export interface ISceneFeedSource extends ISceneFeed {
  /** Events from a poll, oldest first, released evenly over `seconds`: the time until the next poll. */
  arrive(events: GithubEvent[], seconds: number): void;
  /** The stored history from the first poll: it counts toward `perMinute` but is never delivered to a scene. */
  remember(events: GithubEvent[]): void;
  /** Advances the release clock and hands the events that are due to the listeners. */
  tick(seconds: number): void;
  /** Events waiting for their turn. */
  queued(): number;
}

/** Past this many waiting events the oldest routine CI is dropped first, then the oldest ordinary event. */
const MAX_QUEUED = 1000;
const RATE_WINDOW_MINUTES = 30;
const REMEMBERED_TIMES = 1024;

const isRoutine = (event: ISceneEvent) => event.isCi && !event.isFailure;
const isOrdinary = (event: ISceneEvent) => !event.isFailure && !event.isRelease;

/**
 * Turns the dashboard's 2 s polls into a steady stream for mounted scenes. Each poll's events are released one by
 * one, evenly spaced until the next poll is due, so a poll never lands as a clump. Nothing queues while no scene
 * listens, so a scene that opens sees only the events that arrive after it opened.
 */
export function createSceneFeed(now: typeof Date.now = Date.now): ISceneFeedSource {
  const listeners = new Set<SceneEventListener>();
  const queue: ISceneEvent[] = [];
  const times: number[] = [];
  let rate = 0;
  let credit = 0;

  function remember(events: GithubEvent[]): void {
    for (const event of events) times.push(Date.parse(event.receivedAt));
    times.splice(0, Math.max(0, times.length - REMEMBERED_TIMES));
  }

  function trim(): void {
    while (queue.length > MAX_QUEUED) {
      const routine = queue.findIndex(isRoutine);
      const ordinary = routine >= 0 ? routine : queue.findIndex(isOrdinary);
      queue.splice(Math.max(ordinary, 0), 1);
    }
  }

  return {
    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
        if (listeners.size === 0) queue.length = 0;
      };
    },
    perMinute() {
      const since = now() - RATE_WINDOW_MINUTES * 60_000;
      return times.filter((time) => time >= since).length / RATE_WINDOW_MINUTES;
    },
    arrive(events, seconds) {
      remember(events);
      if (listeners.size === 0 || events.length === 0) return;
      // The first event of a fresh batch waits half a spacing, so a batch is centred in its window.
      if (queue.length === 0) credit = 0.5;
      queue.push(...events.map(toSceneEvent));
      trim();
      rate = queue.length / seconds;
    },
    remember,
    tick(seconds) {
      credit += seconds * rate;
      while (credit >= 1 && queue.length > 0) {
        credit -= 1;
        const event = queue.shift();
        if (event) for (const listener of listeners) listener(event);
      }
      if (queue.length === 0) credit = 0;
    },
    queued: () => queue.length,
  };
}

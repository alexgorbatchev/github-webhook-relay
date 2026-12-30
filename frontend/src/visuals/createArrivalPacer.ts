import type { IVisualEvent } from "./types";

/** Releases events to a canvas scene; `T` may carry more than the scene draws, such as the event stream's form. */
export interface IArrivalPacer<T extends IVisualEvent = IVisualEvent> {
  push(events: T[]): void;
  /** The events to animate this frame. */
  take(seconds: number): T[];
  queued(): number;
}

const MAX_QUEUED = 300;
const MAX_PER_FRAME = 40;

/**
 * Releases highlights at most `perSecond` at a time so a flood never turns into a wall of
 * effects; CI chatter is cheap and goes straight through. Past the queue limit the oldest CI
 * events are dropped first, then the oldest highlights.
 */
export function createArrivalPacer<T extends IVisualEvent = IVisualEvent>(perSecond: number): IArrivalPacer<T> {
  const queue: T[] = [];
  let tokens = perSecond;
  return {
    push(events) {
      queue.push(...events);
      while (queue.length > MAX_QUEUED) {
        const minor = queue.findIndex((event) => event.isMinor);
        queue.splice(minor >= 0 ? minor : 0, 1);
      }
    },
    take(seconds) {
      tokens = Math.min(perSecond, tokens + seconds * perSecond);
      const released: T[] = [];
      while (queue.length > 0 && released.length < MAX_PER_FRAME) {
        const next = queue[0];
        if (!next || (!next.isMinor && tokens < 1)) break;
        if (!next.isMinor) tokens -= 1;
        released.push(next);
        queue.shift();
      }
      return released;
    },
    queued: () => queue.length,
  };
}

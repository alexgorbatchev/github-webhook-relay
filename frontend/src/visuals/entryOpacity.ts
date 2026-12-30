import { EVENT_LOG_LIFETIME_MS } from "./constants";

/** Milliseconds an entry stays fully visible before it starts to fade. */
const HOLD_MS = 15_000;
/** How much fainter each entry is than the one above it. */
const STEP = 0.12;

/**
 * How visible an event stream entry is: fully visible for a while after the scene received it, then fading out
 * linearly until it leaves at the end of `EVENT_LOG_LIFETIME_MS`, and fainter the further down the stream it sits.
 */
export function entryOpacity(age: number, index: number): number {
  const fade = 1 - Math.max(0, age - HOLD_MS) / (EVENT_LOG_LIFETIME_MS - HOLD_MS);
  return Math.max(0, Math.min(1, fade)) * Math.max(0, 1 - index * STEP);
}

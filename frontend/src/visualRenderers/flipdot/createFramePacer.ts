export interface IFramePacer {
  /** Records an animation frame at `now` milliseconds and says whether the wall should be drawn on it. */
  shouldRender(now: number): boolean;
}

/** The first frames compile shaders and upload buffers, so they are slow on every device and not measured. */
const WARM_UP_FRAMES = 4;
/** Milliseconds of frames averaged per measurement. */
const WINDOW_MS = 1000;
/** Average milliseconds between frames above which the device counts as unable to keep up (under 20 fps). */
const SLOW_MS = 50;
/** Bounds of the gap between drawn frames on a device that cannot keep up, in milliseconds. */
const MIN_GAP_MS = 125;
const MAX_GAP_MS = 1000;
/** A gap this long between frames is a hidden tab or a paused page, not a slow device. */
const STALL_MS = 1000;

/**
 * Paces drawing on devices that cannot draw the wall at a usable rate, such as browsers rendering WebGL in software.
 * Drawing every frame there queues GPU work faster than it completes, which stalls the whole page; instead, once the
 * frames measured after warm-up average under 20 fps, the wall is drawn at most at half the rate the device managed,
 * so the queue drains between frames. The scene keeps animating on every frame; only drawing is skipped.
 */
export function createFramePacer(): IFramePacer {
  let frames = 0;
  let previous = -1;
  let windowTime = 0;
  let windowFrames = 0;
  let gap = 0;
  let lastDrawn = -Infinity;

  return {
    shouldRender(now) {
      if (gap === 0) {
        const interval = previous < 0 ? 0 : now - previous;
        previous = now;
        frames++;
        if (frames > WARM_UP_FRAMES && interval < STALL_MS) {
          windowTime += interval;
          windowFrames++;
          if (windowTime >= WINDOW_MS) {
            const average = windowTime / windowFrames;
            if (average > SLOW_MS) gap = Math.min(MAX_GAP_MS, Math.max(MIN_GAP_MS, average * 2));
            windowTime = 0;
            windowFrames = 0;
          }
        }
      }
      if (now - lastDrawn < gap) return false;
      lastDrawn = now;
      return true;
    },
  };
}

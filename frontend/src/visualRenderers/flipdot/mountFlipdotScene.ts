import type { ISceneClock, MountScene } from "../../visuals/types";
import { createFlipdotBoard } from "./createFlipdotBoard";
import { createFlipdotIntake } from "./createFlipdotIntake";
import { createFlipdotPatterns } from "./createFlipdotPatterns";
import { createFlipdotRenderer } from "./createFlipdotRenderer";
import { createFramePacer } from "./createFramePacer";
import type { IFlipdotRenderer } from "./createFlipdotRenderer";
import type { IFlipdotGrid, IFlipdotMotion } from "./types";

/** Clock seconds after which stored times move back by REBASE_SHIFT, before 32-bit floats lose precision. */
const REBASE_AT = 3000;
const REBASE_SHIFT = 2400;

/**
 * Flip-dot wall: an electromechanical display of thousands of discs, black on one face and metal-finished on the other,
 * seen at an angle under a softbox light. Every event flips a pattern of discs at its repository's place on the wall:
 * routine CI is brass dots and short gold lines, a CI failure a vermilion cross or framed block with rings rippling
 * out, a push a long nickel band, a pull request a teal band, a merge a champagne chevron, issues and comments copper
 * rings, a star a platinum asterisk and a release a sungold sunburst whose shockwave twirls the whole wall. A quiet
 * wall clicks over a loose disc now and then; a wall that stays too busy is wiped clear by a band of flipping discs.
 * Releases and pull requests spell their repository name in discs, as a sign writes a caption.
 */
export const mountFlipdotScene: MountScene = (container, feed, options) => {
  const canvas = document.createElement("canvas");
  canvas.style.cssText = "position:absolute;inset:0;width:100%;height:100%;display:block;background:#040507";
  const gl = canvas.getContext("webgl2", {
    alpha: false,
    antialias: false,
    depth: true,
    stencil: false,
    premultipliedAlpha: true,
    preserveDrawingBuffer: false,
    powerPreference: "high-performance",
  });
  if (!gl) throw new Error("WebGL2 is not available");
  const motion: IFlipdotMotion = options.reducedMotion
    ? { swing: 2.2, pace: 2.4, ringTrain: 1, drift: 0.3 }
    : { swing: 1, pace: 1, ringTrain: 3, drift: 1 };
  let renderer: IFlipdotRenderer;
  try {
    // The pose pass and the post-processing render to half-float targets.
    if (!gl.getExtension("EXT_color_buffer_float")) throw new Error("EXT_color_buffer_float is not available");
    renderer = createFlipdotRenderer(canvas, gl, motion);
  } catch (error) {
    // Free the half-built context now rather than at garbage collection; browsers cap live contexts.
    gl.getExtension("WEBGL_lose_context")?.loseContext();
    throw error;
  }
  container.appendChild(canvas);

  const clock: ISceneClock = { now: 0 };
  const board = createFlipdotBoard(clock, motion.swing);
  const patterns = createFlipdotPatterns(board, clock, options.random, motion);
  const intake = createFlipdotIntake(board, patterns, options.random, feed.perMinute());
  let grid: IFlipdotGrid = { cols: 0, rows: 0, firstCol: 0, lastCol: -1, firstRow: 0, lastRow: -1 };

  function layout(): void {
    const next = renderer.layout(container.clientWidth, container.clientHeight);
    if (next.cols !== grid.cols || next.rows !== grid.rows) {
      board.resize(next.cols, next.rows);
      renderer.setCommands(board.commands());
    }
    grid = next;
    patterns.setGrid(grid);
  }
  layout();
  let needsLayout = false;
  const observer = new ResizeObserver(() => {
    needsLayout = true;
  });
  observer.observe(container);

  const unsubscribe = feed.subscribe((event) => intake.enqueue(event));

  const pacer = createFramePacer();
  let elapsed = 0;
  let last = performance.now();
  let raf = requestAnimationFrame(function tick(now) {
    raf = requestAnimationFrame(tick);
    const seconds = Math.min(0.1, Math.max(0, (now - last) / 1000));
    last = now;
    if (needsLayout) {
      needsLayout = false;
      layout();
    }
    elapsed += seconds;
    clock.now += seconds;
    if (clock.now > REBASE_AT) {
      clock.now -= REBASE_SHIFT;
      board.rebase(REBASE_SHIFT);
      patterns.rebase(REBASE_SHIFT);
    }
    intake.take(seconds, grid);
    if (pacer.shouldRender(now)) renderer.render({ time: clock.now, elapsed, seconds, isChanged: board.takeChanged() });
  });

  return () => {
    cancelAnimationFrame(raf);
    observer.disconnect();
    unsubscribe();
    renderer.dispose();
    canvas.remove();
  };
};

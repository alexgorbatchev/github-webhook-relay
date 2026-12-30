import type { ISceneClock, MountScene } from "../../visuals/types";
import { createCrystalBed } from "./createCrystalBed";
import { createCrystalIntake } from "./createCrystalIntake";
import type { ICrystalRenderer } from "./createCrystalRenderer";
import { createCrystalRenderer } from "./createCrystalRenderer";
import { createCrystalSparkles } from "./createCrystalSparkles";
import { createCrystalWaves } from "./createCrystalWaves";

/** The attributes three.js asks for, so it adopts the context this scene checks for instead of making another. */
const CONTEXT_ATTRIBUTES: WebGLContextAttributes = {
  alpha: true,
  depth: true,
  stencil: false,
  antialias: true,
  premultipliedAlpha: true,
  preserveDrawingBuffer: false,
  powerPreference: "high-performance",
  failIfMajorPerformanceCaveat: false,
};

/**
 * Crystal bed: specimen clusters of iridescent bismuth hopper crystals on an obsidian mirror floor, under a studio
 * environment built in code.
 *
 * finished CI job -> a terrace extrudes, teal settling into gold; failed job -> a thin oxidised lip, a magenta alarm
 * through the cluster and a spark; cancelled job -> a thin, dull ledge; finished workflow run -> a gleam climbs the
 * staircase, or tarnish crawls down it; CI progress -> a terrace shimmers; push -> two terraces or a new hopper;
 * pull request opened -> a new hopper with a nucleation spark; merge -> every crystal in the cluster gains a gleaming
 * terrace; issue, comment or review -> a ripple through the film colours; star -> a glint on the tallest rim; fork
 * and branch -> a hopper grown out of a wall or rim; release -> the cluster blooms with big hoppers, light and
 * rings. Every event also runs a ring across the floor. Old crystals sublimate back into the floor as motes.
 */
export const mountCrystalScene: MountScene = (container, feed, options) => {
  const canvas = document.createElement("canvas");
  canvas.style.cssText = "position:absolute;inset:0;width:100%;height:100%;display:block;background:#000";
  const gl = canvas.getContext("webgl2", CONTEXT_ATTRIBUTES);
  if (!gl) throw new Error("WebGL2 is not available");

  const motion = options.reducedMotion ? 0.35 : 1;
  const growth = options.reducedMotion ? 1.7 : 1;
  const clock: ISceneClock = { now: 0 };
  const waves = createCrystalWaves(clock, motion);
  const sparkles = createCrystalSparkles(clock, options.random, motion, growth);
  const bed = createCrystalBed({ clock, random: options.random, waves, sparkles, growth, motion });
  let renderer: ICrystalRenderer;
  try {
    renderer = createCrystalRenderer(canvas, { bed, waves, sparkles, motion, flash: options.reducedMotion ? 0.5 : 1 });
  } catch (error) {
    // Free the half-built context now rather than at garbage collection; browsers cap live contexts.
    if (!gl.isContextLost()) gl.getExtension("WEBGL_lose_context")?.loseContext();
    throw error;
  }
  container.appendChild(canvas);
  const intake = createCrystalIntake(bed, options.random, feed.perMinute());

  function resize(): void {
    renderer.resize(container.clientWidth, container.clientHeight, window.devicePixelRatio);
  }
  resize();
  let needsResize = false;
  const observer = new ResizeObserver(() => {
    needsResize = true;
  });
  observer.observe(container);

  const unsubscribe = feed.subscribe((event) => {
    // Releases and failures wait for a hidden tab to return; nobody watches the rest go by.
    if (event.isRelease || event.isFailure || !document.hidden) intake.enqueue(event, performance.now() / 1000);
  });

  let last = performance.now();
  let raf = requestAnimationFrame(function tick(now) {
    raf = requestAnimationFrame(tick);
    const seconds = Math.min(0.1, Math.max(0, (now - last) / 1000));
    last = now;
    if (needsResize) {
      needsResize = false;
      resize();
    }
    clock.now += seconds;
    intake.take(seconds, now / 1000);
    bed.update(seconds);
    renderer.render(clock.now);
  });

  return () => {
    cancelAnimationFrame(raf);
    observer.disconnect();
    unsubscribe();
    renderer.dispose();
    canvas.remove();
  };
};

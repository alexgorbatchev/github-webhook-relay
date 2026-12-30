import type { MountScene } from "../../visuals/types";
import { createOrbField } from "./createOrbField";
import { createOrbIntake } from "./createOrbIntake";
import { createOrbLattice } from "./createOrbLattice";
import { createOrbRenderer } from "./createOrbRenderer";
import type { IOrbRenderer } from "./createOrbRenderer";

/**
 * Ferrofluid orb: a black liquid sphere whose Rosensweig spikes stand up where GitHub events pull on it.
 *
 * Repositories hash to 128 field poles. Routine CI twitches the spikes around its pole, and a successful run tints
 * them teal; a failure throws a crimson shockwave ring across the surface and, as failures mount, tints the rim
 * lights crimson; pushes, pull requests, reviews, issues and comments raise spike clusters; a merge sets off a violet
 * drop oscillation, a star a fine golden one and a fork an icy one; a release sweeps a golden front from its pole to
 * the antipode, standing every spike up, brightening the studio and spinning the orb faster. Wandering magnets keep
 * clusters alive through lulls, and more of them fade in, with small twitches, as traffic falls to real rates.
 */
export const mountOrbScene: MountScene = (container, feed, options) => {
  const canvas = document.createElement("canvas");
  canvas.style.cssText = "position:absolute;inset:0;width:100%;height:100%;display:block";
  const context = canvas.getContext("webgl2", {
    alpha: false,
    antialias: true,
    depth: true,
    stencil: false,
    premultipliedAlpha: true,
    preserveDrawingBuffer: false,
    powerPreference: "high-performance",
  });
  if (!context) throw new Error("WebGL2 is not available");

  const motion = options.reducedMotion ? 0.4 : 1;
  const lattice = createOrbLattice(options.random);
  const field = createOrbField(lattice, options.random, motion);
  const intake = createOrbIntake(field, feed.perMinute());
  let renderer: IOrbRenderer;
  try {
    renderer = createOrbRenderer(container, canvas, context, lattice, field, motion);
  } catch (error) {
    // Free the half-built context now rather than at garbage collection; browsers cap live contexts.
    context.getExtension("WEBGL_lose_context")?.loseContext();
    throw error;
  }
  container.appendChild(canvas);

  const observer = new ResizeObserver(() => renderer.resize());
  observer.observe(container);
  const unsubscribe = feed.subscribe((event) => intake.enqueue(event));

  let time = 0;
  let last = performance.now();
  let raf = requestAnimationFrame(function tick(now) {
    raf = requestAnimationFrame(tick);
    const rawSeconds = Math.max(0, (now - last) / 1000);
    last = now;
    const seconds = Math.min(rawSeconds, 0.1);
    if (seconds <= 0) return;
    time += seconds;
    intake.take(seconds);
    field.step(seconds, intake.gains, intake.quiet());
    renderer.render(seconds, time, intake.failMood());
    renderer.adapt(rawSeconds);
  });

  return () => {
    cancelAnimationFrame(raf);
    observer.disconnect();
    unsubscribe();
    renderer.dispose();
    canvas.remove();
  };
};

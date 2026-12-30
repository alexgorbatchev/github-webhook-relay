import type { MountScene } from "../../visuals/types";
import { createOpticsBench } from "./createOpticsBench";
import { createOpticsIntake } from "./createOpticsIntake";
import { createOpticsRenderer } from "./createOpticsRenderer";
import type { IOpticsRenderer } from "./createOpticsRenderer";
import { createOpticsSources } from "./createOpticsSources";
import { createSpectrum } from "./createSpectrum";

/**
 * Optical bench: 2D spectral light transport across an optical table. Every ray carries one wavelength, refracts
 * through prisms and lenses with a Cauchy index, reflects by Fresnel and is splatted into a float light field.
 *
 * Each repository has a laser at its spot on the rail around the table, aimed at one of the permanent optics. routine
 * CI (queued, started) -> a faint teal-green flicker; a finished job or run -> a brighter green pulse; cancelled -> a
 * dim, washed-out pulse; CI failure -> a wide red-orange beam that strobes twice; push -> a white beam the prisms
 * fan into a spectrum; pull request and review -> blue and indigo beams; issue or comment -> a violet and red beam;
 * branch, tag and other events -> a thin pale beam; fork -> a divergent white beam; star -> a white beam lighting a
 * small pentagonal crystal that materialises; merge -> the same into a rhombic crystal, nudging the nearest optic;
 * release -> a wide white beam that sweeps a large prism materialising mid-table while the other optics step out of
 * its way and everything else dims. A faint sheet and two lamps keep the table lit, and quiet traffic adds faint
 * CI-like flickers.
 */
export const mountOpticsScene: MountScene = (container, feed, options) => {
  const canvas = document.createElement("canvas");
  canvas.style.cssText = "position:absolute;inset:0;width:100%;height:100%;display:block;background:#050608";
  const gl = canvas.getContext("webgl2", {
    alpha: false,
    antialias: false,
    depth: false,
    stencil: false,
    premultipliedAlpha: false,
    preserveDrawingBuffer: false,
    powerPreference: "high-performance",
  });
  if (!gl) throw new Error("WebGL2 is not available");
  const spectrum = createSpectrum();
  let renderer: IOpticsRenderer;
  try {
    renderer = createOpticsRenderer(canvas, gl, spectrum.texels, options.random, options.reducedMotion);
  } catch (error) {
    // Free the half-built context now rather than at garbage collection; browsers cap live contexts.
    gl.getExtension("WEBGL_lose_context")?.loseContext();
    throw error;
  }
  container.appendChild(canvas);

  const bench = createOpticsBench(options.random, options.reducedMotion);
  const sources = createOpticsSources(bench, spectrum, options.random, options.reducedMotion);
  const intake = createOpticsIntake(sources.fire, options.random, feed.perMinute());

  function resize(): void {
    const size = renderer.resize(container.clientWidth, container.clientHeight, window.devicePixelRatio);
    bench.resize(size.lightWidth, size.lightHeight);
  }
  resize();
  let needsResize = false;
  const observer = new ResizeObserver(() => {
    needsResize = true;
  });
  observer.observe(container);

  const unsubscribe = feed.subscribe((event) => {
    // Releases wait for a hidden tab to return; nobody watches the rest go by.
    if (event.isRelease || !document.hidden) intake.enqueue(event);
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
    intake.take(seconds);
    bench.update(seconds);
    const sourceCount = sources.build(seconds);
    renderer.render({
      seconds: Math.max(seconds, 1 / 240),
      sources: sources.table,
      sourceCount,
      glass: bench.glass(),
    });
  });

  return () => {
    cancelAnimationFrame(raf);
    observer.disconnect();
    unsubscribe();
    renderer.dispose();
    canvas.remove();
  };
};

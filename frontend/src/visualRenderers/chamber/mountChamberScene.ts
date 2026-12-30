import type { MountScene } from "../../visuals/types";
import { createChamberFlashes } from "./createChamberFlashes";
import { createChamberIntake } from "./createChamberIntake";
import { createChamberPhysics } from "./createChamberPhysics";
import { createChamberRenderer } from "./createChamberRenderer";
import type { IChamberRenderer } from "./createChamberRenderer";

/**
 * Cloud chamber: GitHub events condense as particle tracks in a side-lit vapour chamber.
 *
 * routine CI (queued, started) -> tiny curly specks; CI success -> a thin electron curl that spirals tighter as it
 * slows; cancelled -> a faint grey stub; CI failure -> a short, thick, warm alpha track with a Bragg peak; push ->
 * a pion track with delta rays; issue, comment or review -> a short stopping proton; pull request opened -> a V0
 * (invisible neutral, then an opposite-charge pair); merged pull request -> a pion, muon, electron decay chain;
 * star -> a muon crossing the whole chamber; fork -> a track that forks; release -> a collision vertex with many
 * prongs and a flash; bursts -> electromagnetic showers.
 */
export const mountChamberScene: MountScene = (container, feed, options) => {
  const canvas = document.createElement("canvas");
  canvas.style.cssText = "position:absolute;inset:0;width:100%;height:100%;display:block;background:#020306";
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
  let renderer: IChamberRenderer;
  try {
    renderer = createChamberRenderer(canvas, gl);
  } catch (error) {
    // Free the half-built context now rather than at garbage collection; browsers cap live contexts.
    gl.getExtension("WEBGL_lose_context")?.loseContext();
    throw error;
  }
  container.appendChild(canvas);

  const flashes = createChamberFlashes();
  flashes.setReduced(options.reducedMotion);
  const physics = createChamberPhysics(options.random, flashes);
  const intake = createChamberIntake(physics, options.random, feed.perMinute());
  const motion = options.reducedMotion ? 0.35 : 1;

  function resize(): void {
    const size = renderer.resize(container.clientWidth, container.clientHeight, window.devicePixelRatio);
    physics.resize(size.simWidth, size.simHeight);
  }
  resize();
  let needsResize = false;
  const observer = new ResizeObserver(() => {
    needsResize = true;
  });
  observer.observe(container);

  const unsubscribe = feed.subscribe((event) => {
    // Releases wait for a hidden tab to return; nobody watches the rest go by.
    if (event.isRelease || !document.hidden) intake.enqueue(event, performance.now() / 1000);
  });

  let time = options.random() * 1000;
  let last = performance.now();
  let frame = 0;
  let raf = requestAnimationFrame(function tick(now) {
    raf = requestAnimationFrame(tick);
    const seconds = Math.min(0.1, Math.max(0, (now - last) / 1000));
    last = now;
    if (needsResize) {
      needsResize = false;
      resize();
    }
    frame++;
    const flowSeconds = seconds * motion;
    time += flowSeconds;
    flashes.advance(seconds);
    intake.take(seconds, now / 1000);
    physics.update(flowSeconds);
    renderer.render({
      seconds,
      flowSeconds,
      time,
      frame,
      haze: intake.haze(),
      drops: physics.drops,
      dropCount: physics.dropCount(),
      flashes: flashes.uniform(),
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

import type { ReactElement } from "react";
import { useEffect, useRef, useState } from "react";
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  Spinner,
  Text,
  ToggleGroup,
  ToggleGroupItem,
  useReducedMotion,
} from "@alexgorbatchev/shadcn";
import { useEventArrivals } from "../hooks/useEventArrivals";
import { isCanvasMode, isVisualMode, VISUAL_MODES } from "../route";
import type { Client } from "../trpc";
import type { IArrivalPacer } from "../visuals/createArrivalPacer";
import { createArrivalPacer } from "../visuals/createArrivalPacer";
import { createEventLog } from "../visuals/createEventLog";
import { createFlowFieldScene } from "../visuals/createFlowFieldScene";
import { createRidgelineScene } from "../visuals/createRidgelineScene";
import { createSceneFeed } from "../visuals/createSceneFeed";
import { createSkylineScene } from "../visuals/createSkylineScene";
import { toSceneEvent } from "../visuals/toSceneEvent";
import { toVisualEvent } from "../visuals/toVisualEvent";
import type {
  CanvasMode,
  IScene,
  ISceneEvent,
  IVisualEvent,
  MountedMode,
  MountScene,
  Paint,
  VisualMode,
} from "../visuals/types";
import { EventStream } from "./EventStream";

type PaintSource = (canvas: HTMLCanvasElement) => Paint | null;
type SceneLoader = (mode: MountedMode) => Promise<MountScene>;

interface IVisualsProps {
  client: Client;
  mode: VisualMode;
  /** Milliseconds between polls for new events. */
  intervalMs?: number;
  /** Supplies the drawing context of the canvas scenes; tests pass a recording one. */
  getPaint?: PaintSource;
  /** Scenes draw their randomness from here, so tests can be repeatable. */
  random?: typeof Math.random;
  /** Loads a mounted scene's code; tests pass a stub scene. */
  loadScene?: SceneLoader;
}

interface ISceneInfo {
  label: string;
  caption: string;
}

interface ICanvasSceneOption extends ISceneInfo {
  create(random: typeof Math.random): IScene;
}

/** An event on its way to a canvas scene, carrying the form the event stream lists it in. */
interface ICanvasArrival extends IVisualEvent {
  event: ISceneEvent;
}

const CANVAS_SCENES: Record<CanvasMode, ICanvasSceneOption> = {
  ridgeline: { label: "Ridgeline", caption: "Every line a repository", create: createRidgelineScene },
  flow: { label: "Flow field", caption: "Every event a current", create: createFlowFieldScene },
  skyline: { label: "Skyline", caption: "Every building a repository", create: createSkylineScene },
};

const MOUNTED_SCENES: Record<MountedMode, ISceneInfo> = {
  chamber: { label: "Cloud chamber", caption: "Every event a particle track" },
  orb: { label: "Ferrofluid orb", caption: "Every event a pull on the fluid" },
  optics: { label: "Optical bench", caption: "Every event a beam of light" },
  crystal: { label: "Crystal bed", caption: "Every event grows a crystal" },
  flipdot: { label: "Flip-dot wall", caption: "Every event a wave of flipping discs" },
};

/** Loads a mounted scene's code on first use, so the dashboard's main bundle does not carry it. */
const loadMountedScene: SceneLoader = async (mode) => {
  switch (mode) {
    case "chamber":
      return (await import("../visualRenderers/chamber/mountChamberScene")).mountChamberScene;
    case "orb":
      return (await import("../visualRenderers/orb/mountOrbScene")).mountOrbScene;
    case "optics":
      return (await import("../visualRenderers/optics/mountOpticsScene")).mountOpticsScene;
    case "crystal":
      return (await import("../visualRenderers/crystal/mountCrystalScene")).mountCrystalScene;
    case "flipdot":
      return (await import("../visualRenderers/flipdot/mountFlipdotScene")).mountFlipdotScene;
  }
};

function describeScene(mode: VisualMode): ISceneInfo {
  return isCanvasMode(mode) ? CANVAS_SCENES[mode] : MOUNTED_SCENES[mode];
}

/** Highlights animated per second at most; the rest wait their turn. */
const HIGHLIGHTS_PER_SECOND = 9;
const POLL_MS = 2000;
/** Only places the stage: every scene paints its own background. */
const STAGE = "block h-[360px] w-full sm:h-[480px]";

const canvasPaint: PaintSource = (canvas) => canvas.getContext("2d");

export function Visuals({
  client,
  mode,
  intervalMs = POLL_MS,
  getPaint = canvasPaint,
  random = Math.random,
  loadScene = loadMountedScene,
}: IVisualsProps): ReactElement {
  const canvas = useRef<HTMLCanvasElement>(null);
  const stage = useRef<HTMLDivElement>(null);
  const switcher = useRef<HTMLDivElement>(null);
  /** The open canvas scene's pacer; null while a mounted scene, or none, is open, so nothing waits for later. */
  const pacer = useRef<IArrivalPacer<ICanvasArrival> | null>(null);
  const [feed] = useState(() => createSceneFeed());
  /** What the event stream lists: exactly the events the open scene received, as it received them. */
  const [log] = useState(() => createEventLog());
  const [failedMode, setFailedMode] = useState<MountedMode | null>(null);
  const [mountedMode, setMountedMode] = useState<MountedMode | null>(null);
  const reducedMotion = useReducedMotion();

  useEventArrivals(
    client,
    (events, isHistory) => {
      // Scenes follow only new events: the stored history only informs the feed's traffic rate.
      if (isHistory) return feed.remember(events);
      pacer.current?.push(events.map((event) => ({ ...toVisualEvent(event), event: toSceneEvent(event) })));
      feed.arrive(events, intervalMs / 1000);
    },
    intervalMs,
  );

  useEffect(() => {
    // A narrow screen scrolls the switcher sideways: bring the chosen scene's option into view.
    switcher.current?.querySelector('[aria-pressed="true"]')?.scrollIntoView({ block: "nearest", inline: "nearest" });
  }, [mode]);

  useEffect(() => {
    const element = canvas.current;
    const paint = element && getPaint(element);
    if (!element || !paint || !isCanvasMode(mode)) return;
    const active = CANVAS_SCENES[mode].create(random);
    // Each opened scene gets its own pacer, so events polled before it opened never reach it.
    const arrivals = createArrivalPacer<ICanvasArrival>(HIGHLIGHTS_PER_SECOND);
    pacer.current = arrivals;
    const resize = () => {
      const ratio = Math.min(window.devicePixelRatio || 1, 2);
      element.width = Math.round(element.clientWidth * ratio);
      element.height = Math.round(element.clientHeight * ratio);
      paint.setTransform(ratio, 0, 0, ratio, 0, 0);
      active.resize(element.clientWidth, element.clientHeight);
    };
    resize();
    const observer = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(resize);
    observer?.observe(element);
    const slow = reducedMotion ? 0.3 : 1;
    let last = performance.now();
    let frame = requestAnimationFrame(function tick(stamp) {
      const seconds = Math.min(Math.max(stamp - last, 0) / 1000, 0.05) * slow;
      last = stamp;
      for (const arrival of arrivals.take(seconds)) {
        active.add(arrival);
        log.add(arrival.event);
      }
      active.step(seconds);
      active.draw(paint);
      frame = requestAnimationFrame(tick);
    });
    return () => {
      cancelAnimationFrame(frame);
      observer?.disconnect();
      pacer.current = null;
      log.clear();
    };
  }, [mode, getPaint, random, reducedMotion, log]);

  useEffect(() => {
    const element = stage.current;
    if (!element || isCanvasMode(mode)) return;
    let isClosed = false;
    let dispose: ReturnType<MountScene> | null = null;
    let unfollow: ReturnType<typeof feed.subscribe> | null = null;
    loadScene(mode)
      .then((mount) => {
        if (isClosed) return;
        dispose = mount(element, feed, { reducedMotion, random });
        // Subscribed after the scene, the stream lists each event in the same frame the scene receives it.
        unfollow = feed.subscribe(log.add);
        setFailedMode(null);
        setMountedMode(mode);
      })
      .catch(() => {
        if (!isClosed) setFailedMode(mode);
      });
    // The feed releases events on the host's frames; the scene renders on its own.
    let last = performance.now();
    let frame = requestAnimationFrame(function tick(stamp) {
      frame = requestAnimationFrame(tick);
      feed.tick(Math.min(Math.max(stamp - last, 0) / 1000, 0.1));
      last = stamp;
    });
    return () => {
      isClosed = true;
      cancelAnimationFrame(frame);
      unfollow?.();
      dispose?.();
      log.clear();
    };
  }, [mode, feed, random, reducedMotion, loadScene, log]);

  const info = describeScene(mode);
  return (
    <section data-testid="Visuals" aria-label="Visualisations" className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center justify-between gap-3">
        {/* The switcher scrolls sideways on narrow screens instead of widening the page. */}
        <div ref={switcher} className="max-w-full overflow-x-auto">
          <ToggleGroup
            analytics={{ id: "visuals.visualisation" }}
            required
            value={[mode]}
            aria-label="Visualisation"
            onValueChange={(values) => {
              const next = values[0];
              if (isVisualMode(next)) window.location.hash = `/visuals/${next}`;
            }}
          >
            {VISUAL_MODES.map((option) => (
              <ToggleGroupItem key={option} value={option}>
                {describeScene(option).label}
              </ToggleGroupItem>
            ))}
          </ToggleGroup>
        </div>
        <Text size="xs" tone="muted">
          {info.caption}
        </Text>
      </div>
      {/* The event stream runs below the stage at every width, so it never covers the scene. */}
      <div className="flex flex-col gap-3">
        {isCanvasMode(mode) ? (
          <canvas ref={canvas} role="img" aria-label={`${info.label} of live GitHub events`} className={STAGE}>
            This browser cannot draw the visualisation.
          </canvas>
        ) : (
          <div
            key={mode}
            ref={stage}
            role="img"
            aria-label={`${info.label} of live GitHub events`}
            className={`relative overflow-hidden ${STAGE}`}
          >
            {failedMode === mode ? (
              <div className="flex size-full">
                <Empty>
                  <EmptyHeader>
                    <EmptyDescription>This browser cannot draw the visualisation.</EmptyDescription>
                  </EmptyHeader>
                </Empty>
              </div>
            ) : mountedMode === mode ? null : (
              <div className="flex size-full items-center justify-center">
                <Spinner />
              </div>
            )}
          </div>
        )}
        <EventStream log={log} />
      </div>
    </section>
  );
}

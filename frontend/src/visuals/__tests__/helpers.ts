import type { ISceneEvent, ISceneOptions, MountScene, Paint } from "../types";

export interface IStubScene {
  /** A scene that renders nothing and records what the host gives it. */
  mount: MountScene;
  /** Each mount's container, in order. */
  containers: HTMLElement[];
  options: ISceneOptions[];
  /** Events delivered to any mount, in order. */
  events: ISceneEvent[];
  /** When each of `events` was delivered, from `performance.now()`. */
  times: number[];
  disposals: number;
  /** Mounts throw while set, as a browser without WebGL2 would. */
  isBroken: boolean;
}

/** A mounted scene for host tests: it appends a marker, subscribes to the feed and records everything. */
export function createStubScene(): IStubScene {
  const stub: IStubScene = {
    mount(container, feed, options) {
      if (stub.isBroken) throw new Error("WebGL2 is not available");
      stub.containers.push(container);
      stub.options.push(options);
      const marker = document.createElement("canvas");
      container.appendChild(marker);
      const unsubscribe = feed.subscribe((event) => {
        stub.events.push(event);
        stub.times.push(performance.now());
      });
      return () => {
        stub.disposals += 1;
        unsubscribe();
        marker.remove();
      };
    },
    containers: [],
    options: [],
    events: [],
    times: [],
    disposals: 0,
    isBroken: false,
  };
  return stub;
}

export interface IRecording {
  paint: Paint;
  /** A paint source for components; it records each canvas that asked for one. */
  source(canvas: HTMLCanvasElement): Paint;
  canvases: HTMLCanvasElement[];
  /** How often each drawing method was called. */
  count(name: string): number;
  strokeStyles: string[];
  fillStyles: string[];
  texts: string[];
  /** The y coordinates of each path, one list per `moveTo` and the `lineTo` calls after it. */
  paths: number[][];
  reset(): void;
}

/** A canvas context that records what a scene draws instead of drawing it. */
export function createRecordingPaint(): IRecording {
  const calls = new Map<string, number>();
  const strokeStyles: string[] = [];
  const fillStyles: string[] = [];
  const texts: string[] = [];
  const paths: number[][] = [];
  const record = (name: string) => () => {
    calls.set(name, (calls.get(name) ?? 0) + 1);
  };
  let fill: Paint["fillStyle"] = "#000000";
  let stroke: Paint["strokeStyle"] = "#000000";
  const paint: Paint = {
    get fillStyle() {
      return fill;
    },
    set fillStyle(value) {
      fill = value;
      if (typeof value === "string") fillStyles.push(value);
    },
    get strokeStyle() {
      return stroke;
    },
    set strokeStyle(value) {
      stroke = value;
      if (typeof value === "string") strokeStyles.push(value);
    },
    lineWidth: 1,
    globalAlpha: 1,
    globalCompositeOperation: "source-over",
    shadowBlur: 0,
    shadowColor: "",
    font: "",
    textBaseline: "alphabetic",
    textAlign: "start",
    fillRect: record("fillRect"),
    fillText: (text: string) => {
      texts.push(text);
      record("fillText")();
    },
    beginPath: record("beginPath"),
    moveTo: (_x: number, y: number) => {
      paths.push([y]);
      record("moveTo")();
    },
    lineTo: (_x: number, y: number) => {
      paths.at(-1)?.push(y);
      record("lineTo")();
    },
    closePath: record("closePath"),
    fill: record("fill"),
    stroke: record("stroke"),
    arc: record("arc"),
    save: record("save"),
    restore: record("restore"),
    createLinearGradient: () => ({ addColorStop: record("addColorStop") }),
    setTransform: record("setTransform"),
  };
  const canvases: HTMLCanvasElement[] = [];
  return {
    paint,
    source(canvas) {
      canvases.push(canvas);
      return paint;
    },
    canvases,
    count: (name) => calls.get(name) ?? 0,
    strokeStyles,
    fillStyles,
    texts,
    paths,
    reset() {
      calls.clear();
      strokeStyles.length = 0;
      fillStyles.length = 0;
      texts.length = 0;
      paths.length = 0;
    },
  };
}

/** A repeatable pseudo-random sequence, so scene tests see the same particles every run. */
export function createSeededRandom(seed = 1): typeof Math.random {
  let state = seed;
  return () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state / 4294967296;
  };
}

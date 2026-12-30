import type { CanvasMode, VisualMode } from "./visuals/types";

export type Route = "feed" | "subscribers" | "stream" | "visuals";

const ROUTES: Record<string, Route> = {
  "": "feed",
  "#/": "feed",
  "#/subscribers": "subscribers",
  "#/stream": "stream",
};

/** The location hash each route navigates to. */
export const ROUTE_HASHES: Record<Route, string> = {
  feed: "/",
  subscribers: "/subscribers",
  stream: "/stream",
  visuals: "/visuals",
};

const CANVAS_MODES: readonly CanvasMode[] = ["ridgeline", "flow", "skyline"];

/** Every visualisation, in switcher order. */
export const VISUAL_MODES: readonly VisualMode[] = [...CANVAS_MODES, "chamber", "orb", "optics", "crystal", "flipdot"];

export function parseRoute(hash: string): Route {
  if (hash === "#/visuals" || hash.startsWith("#/visuals/")) return "visuals";
  return ROUTES[hash] ?? "feed";
}

export function isRoute(value: unknown): value is Route {
  return value === "feed" || value === "subscribers" || value === "stream" || value === "visuals";
}

export function isVisualMode(value: unknown): value is VisualMode {
  return VISUAL_MODES.some((mode) => mode === value);
}

/** Whether the host draws the scene on a 2D canvas, rather than mounting a self-rendering one. */
export function isCanvasMode(mode: VisualMode): mode is CanvasMode {
  return CANVAS_MODES.some((canvasMode) => canvasMode === mode);
}

/** `#/visuals/<mode>`; anything else shows the first scene. */
export function parseVisualMode(hash: string): VisualMode {
  const mode = hash.startsWith("#/visuals/") ? hash.slice("#/visuals/".length) : "";
  return isVisualMode(mode) ? mode : "ridgeline";
}

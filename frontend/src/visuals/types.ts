/** The part of the canvas 2D context the scenes draw with; tests substitute a recording fake. */
export type Paint = Pick<
  CanvasRenderingContext2D,
  | "fillStyle"
  | "strokeStyle"
  | "lineWidth"
  | "globalAlpha"
  | "globalCompositeOperation"
  | "shadowBlur"
  | "shadowColor"
  | "font"
  | "textBaseline"
  | "textAlign"
  | "fillRect"
  | "fillText"
  | "beginPath"
  | "moveTo"
  | "lineTo"
  | "closePath"
  | "fill"
  | "stroke"
  | "arc"
  | "save"
  | "restore"
  | "createLinearGradient"
  | "setTransform"
>;

/** Scenes the host draws on a 2D canvas through `IScene`. */
export type CanvasMode = "ridgeline" | "flow" | "skyline";

/** Scenes that mount themselves into a container and render on their own, through `MountScene`. */
export type MountedMode = "chamber" | "orb" | "optics" | "crystal" | "flipdot";

export type VisualMode = CanvasMode | MountedMode;

/** One GitHub event as the canvas scenes see it. */
export interface IVisualEvent {
  repository: string;
  /** CI chatter (jobs, checks, unfinished runs) is drawn small; everything else is a highlight. */
  isMinor: boolean;
  isRelease: boolean;
  color: string;
}

export interface IScene {
  resize(width: number, height: number): void;
  /** An event that arrived after the scene opened, animated. */
  add(event: IVisualEvent): void;
  step(seconds: number): void;
  draw(paint: Paint): void;
}

/**
 * One GitHub event as the mounted scenes see it: the event fields of the prototype lab's simulated stream that
 * the real summaries can supply.
 */
export interface ISceneEvent {
  sequence: number;
  /** When GitHub delivered it, in epoch milliseconds. */
  receivedAt: number;
  /** "owner/name". */
  repository: string;
  /** `hashText` of `repository`: the only repository identity scenes use, for position, hue or seed. */
  repositoryHash: number;
  /** GitHub event name, such as `push`, `pull_request`, `issues`, `release`, `watch` (a star) or `workflow_job`. */
  event: string;
  /** Null for events without an action, such as `push`. */
  action: string | null;
  sender: string | null;
  title: string;
  /** How a workflow run, job or check finished, such as "success", "failure" or "cancelled"; null otherwise. */
  conclusion: string | null;
  /** Workflow name of a `workflow_run`, when its title carries one; null otherwise. */
  workflow: string | null;
  /** Job or check name of a `workflow_job` or `check_run`, when its title carries one; null otherwise. */
  job: string | null;
  /** CI chatter: workflow runs and jobs, checks and commit statuses. */
  isCi: boolean;
  /** A run, job or check that failed or timed out. */
  isFailure: boolean;
  /** A published release; GitHub's other release actions are ordinary events. */
  isRelease: boolean;
  /** A pull request closed by merging it. */
  isMerge: boolean;
}

export type SceneEventListener = (event: ISceneEvent) => void;

/** The live events a mounted scene animates, released evenly rather than in poll-sized clumps. */
export interface ISceneFeed {
  /**
   * Calls `listener` for each event that arrives after it subscribed, as the event is due to animate, outside the
   * scene's frame loop; returns unsubscribe. Stored history is never delivered.
   */
  subscribe(listener: SceneEventListener): () => void;
  /** Events per minute over the last half hour of stored history, for scenes that scale to the traffic. */
  perMinute(): number;
}

/** A mounted scene's clock in seconds, shared by the scene's parts; the scene advances it each frame. */
export interface ISceneClock {
  now: number;
}

export interface ISceneOptions {
  /** The viewer prefers reduced motion: slow the motion down and soften flashes. */
  reducedMotion: boolean;
  /** The scene's randomness, so tests can be repeatable. */
  random: typeof Math.random;
}

/**
 * Mounts a self-rendering scene: it creates and sizes its own canvas inside `container`, subscribes to `feed` and
 * renders on its own animation frames. Mounting throws when the browser lacks what the scene needs; the host then
 * says the visualisation cannot be drawn. The returned function disposes the scene: it cancels the frame loop,
 * disconnects observers, unsubscribes from the feed, frees every GPU resource, loses the context and removes the
 * canvas.
 */
export type MountScene = (container: HTMLElement, feed: ISceneFeed, options: ISceneOptions) => () => void;

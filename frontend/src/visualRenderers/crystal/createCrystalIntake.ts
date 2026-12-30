import type { ISceneEvent } from "../../visuals/types";
import { LEDGE_CANCEL, LEDGE_FAIL, LEDGE_OK } from "./constants";
import type { ICrystalReactions } from "./createCrystalBed";
import { clamp01 } from "./easing";

export interface ICrystalIntake {
  /** Queues an event that reached the scene at `now` seconds. */
  enqueue(event: ISceneEvent, now: number): void;
  /** Handles this frame's share of the queued events at `now` seconds, and the quiet-time ambience. */
  take(seconds: number, now: number): void;
}

/** A Poisson process of quiet-time reactions. */
interface IAmbience {
  /** Reactions per second in a fully quiet bed. */
  perSecond: number;
  /** Carried between frames: the next reaction is due when it reaches 1. */
  owed: number;
}

interface IQueued {
  event: ISceneEvent;
  /** When it reached the scene, in seconds. */
  at: number;
}

interface IRing {
  items: (IQueued | undefined)[];
  head: number;
  size: number;
}

function createRing(capacity: number): IRing {
  return { items: Array.from<IQueued | undefined>({ length: capacity }), head: 0, size: 0 };
}

/** Appends to the ring; a full ring refuses the item and returns false. */
function push(ring: IRing, item: IQueued): boolean {
  const capacity = ring.items.length;
  if (ring.size === capacity) return false;
  ring.items[(ring.head + ring.size) % capacity] = item;
  ring.size++;
  return true;
}

function shift(ring: IRing): IQueued | undefined {
  const item = ring.items[ring.head];
  ring.items[ring.head] = undefined;
  ring.head = (ring.head + 1) % ring.items.length;
  ring.size--;
  return item;
}

/** Seconds a queued event may wait before it counts as late: a late failure oxidises its ledge without an alarm. */
const LATE_SECONDS = 15;
/** Seconds over which the live event rate is averaged. */
const RATE_SECONDS = 60;
/** Live events per second at and above which the bed needs no ambience: the prototype ran at five. */
const QUIET_RATE = 1;
/** Per second in a fully quiet bed: ambient growth, ripples and shimmers. */
const AMBIENT_GROWTH_RATE = 0.5;
const AMBIENT_RIPPLE_RATE = 0.15;
const AMBIENT_SHIMMER_RATE = 1;

/**
 * Turns events into crystal reactions. Bounded rings hold them until the frame loop takes them, each with its own
 * cap per frame: releases and failures (never dropped: a full ring handles them at once), ordinary events, finished
 * CI, and CI progress, which is dropped first. Real traffic is often a few events a minute, far below the
 * prototype's design rate, so as the live rate falls the bed grows on its own: quiet crystals nucleate and extrude
 * without a glow, faint iridescent rings cross the floor and terraces shimmer. The growth also runs at busier times
 * while specimens stand bare, since real traffic comes from a handful of repositories that reach only some of the
 * clusters.
 */
export function createCrystalIntake(
  bed: ICrystalReactions,
  random: typeof Math.random,
  perMinute: number,
): ICrystalIntake {
  const exponential = () => -Math.log(1 - random());
  const critical = createRing(4096);
  const organic = createRing(1024);
  const ciDone = createRing(512);
  const ciPing = createRing(256);
  let arrivals = 0;
  let rate = perMinute / 60;
  const growth: IAmbience = { perSecond: AMBIENT_GROWTH_RATE, owed: 0 };
  const ripples: IAmbience = { perSecond: AMBIENT_RIPPLE_RATE, owed: 0 };
  const shimmers: IAmbience = { perSecond: AMBIENT_SHIMMER_RATE, owed: 0 };

  function handle(event: ISceneEvent, isLate: boolean): void {
    const hash = event.repositoryHash;
    if (event.isRelease) return bed.release(hash);
    if (event.isCi) {
      const isCompleted = event.action === "completed";
      if (event.event === "workflow_job" && isCompleted) {
        const ledge = event.isFailure ? LEDGE_FAIL : event.conclusion === "cancelled" ? LEDGE_CANCEL : LEDGE_OK;
        return bed.job(hash, ledge, isLate);
      }
      if (event.event === "workflow_run" && isCompleted) return bed.run(hash, event.isFailure, isLate);
      if (event.isFailure) return bed.ciFailure(hash);
      if (random() < 0.6) bed.ciProgress(hash);
      return;
    }
    switch (event.event) {
      case "issues":
        return bed.conversation(hash, event.action === "opened" ? 0.75 : 0.6, 4.2, 0.72);
      case "issue_comment":
        return bed.conversation(hash, 0.45, 3, 0.42);
      case "pull_request_review":
        return bed.conversation(hash, 0.6, 4.2, 0.42);
      case "watch":
        return bed.star(hash);
      case "push":
        return bed.push(hash);
      case "pull_request":
        if (event.isMerge) return bed.merge(hash);
        if (event.action === "closed") return bed.conversation(hash, 0.6, 4.2, 0.42);
        if (event.action === "opened" || event.action === "reopened") return bed.openPullRequest(hash);
        return bed.updatePullRequest(hash);
      case "fork":
        return bed.fork(hash);
      case "create":
        return bed.createRef(hash);
      case "delete":
        return bed.deleteRef(hash);
      default:
        return bed.other(hash);
    }
  }

  function drain(ring: IRing, cap: number, now: number): void {
    for (let n = 0; n < cap && ring.size > 0; n++) {
      const next = shift(ring);
      if (next) handle(next.event, now - next.at > LATE_SECONDS);
    }
  }

  /** How many of the process's reactions fall due in the next `seconds` at this quietness. */
  function due(ambience: IAmbience, quiet: number, seconds: number): number {
    let count = 0;
    ambience.owed += seconds * ambience.perSecond * quiet;
    while (ambience.owed >= 1) {
      ambience.owed -= exponential();
      count++;
    }
    ambience.owed = Math.max(ambience.owed, -3);
    return count;
  }

  return {
    enqueue(event, now) {
      arrivals++;
      const item = { event, at: now };
      if (event.isRelease || event.isFailure) {
        if (!push(critical, item)) handle(event, false);
      } else if (!event.isCi) push(organic, item);
      else if (event.action === "completed") push(ciDone, item);
      else push(ciPing, item);
    },
    take(seconds, now) {
      drain(critical, 24, now);
      drain(organic, 8, now);
      drain(ciDone, 6, now);
      drain(ciPing, 12, now);
      rate += (arrivals / Math.max(seconds, 1e-3) - rate) * (1 - Math.exp(-seconds / RATE_SECONDS));
      arrivals = 0;
      const quiet = clamp01(1 - rate / QUIET_RATE);
      // A bare bed regrows up to twice as fast.
      const vacancy = bed.vacancy();
      for (let n = due(growth, Math.max(quiet, vacancy) * (1 + vacancy), seconds); n > 0; n--) bed.ambientGrowth();
      for (let n = due(ripples, quiet, seconds); n > 0; n--) bed.ambientRipple();
      for (let n = due(shimmers, quiet, seconds); n > 0; n--) bed.ambientShimmer();
    },
  };
}

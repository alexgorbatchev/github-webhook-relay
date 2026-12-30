import type { ISceneEvent } from "../../visuals/types";
import type { IFlipdotBoard } from "./createFlipdotBoard";
import type { IFlipdotPatterns } from "./createFlipdotPatterns";
import type { IFlipdotGrid } from "./types";

export interface IFlipdotIntake {
  /** Queues an event that reached the scene. */
  enqueue(event: ISceneEvent): void;
  /** Moves a running wipe on, draws this frame's share of the queued events, then steers the load and the ambience. */
  take(seconds: number, grid: IFlipdotGrid): void;
}

/** Queue caps: releases and failures, ordinary events, and routine CI (trimmed harder each frame). */
const URGENT_CAP = 400;
const ORDINARY_CAP = 300;
const ROUTINE_CAP = 600;
const ROUTINE_BACKLOG = 240;
/** Events drawn per frame at most, by queue. */
const URGENT_PER_FRAME = 24;
const ORDINARY_PER_FRAME = 10;
const ROUTINE_PER_FRAME = 24;
/** Seconds between load-control steps. */
const CONTROL_STEP = 0.5;
/** Arrivals per second below which the wall counts as quiet and its idle ambience rises. */
const QUIET_RATE = 1;
/** Idle ticks per second on a fully quiet wall. */
const TICK_RATE = 8;
/**
 * Share of the visible discs lit, and seconds it must hold, at which the wall counts as too busy and is wiped clear.
 * The load control already shortens holds above 0.22 and cuts them hard above 0.34, so 0.3 held for 1.5 s is a wall
 * that the load control is losing against, not a passing ring or shockwave.
 */
const BUSY_FRACTION = 0.3;
const BUSY_HOLD = 1.5;

const clamp = (value: number, low: number, high: number) => Math.min(high, Math.max(low, value));

/**
 * Feeds events to the patterns through bounded queues: releases and failures first and never dropped for routine
 * work, ordinary events next, routine CI (most of the traffic) last and dropped first. A slow load control keeps the
 * visible lit fraction in a band, so bursts still read without washing the wall out: marks hold longer on a dark wall
 * and shorter on a crowded one, and only sustained overload thins routine CI. A wall that stays too busy anyway is
 * wiped clear.
 */
export function createFlipdotIntake(
  board: IFlipdotBoard,
  patterns: IFlipdotPatterns,
  random: typeof Math.random,
  perMinute: number,
): IFlipdotIntake {
  const urgent: ISceneEvent[] = [];
  const ordinary: ISceneEvent[] = [];
  const routine: ISceneEvent[] = [];
  const load = patterns.load;
  const exponential = () => -Math.log(1 - random());
  let arrivals = 0;
  let controlClock = 0;
  let rateShort = perMinute / 60;
  let rateLong = rateShort;
  let tickDebt = 0;
  let busyFor = 0;

  function control(seconds: number, grid: IFlipdotGrid): void {
    controlClock += seconds;
    if (controlClock < CONTROL_STEP) return;
    const span = controlClock;
    controlClock = 0;
    const rate = arrivals / span;
    arrivals = 0;
    rateShort += (rate - rateShort) * (1 - Math.exp(-span / 8));
    rateLong += (rate - rateLong) * (1 - Math.exp(-span / 150));
    load.surge = clamp(rateShort / Math.max(rateLong, 0.3), 1, 3);
    const fraction = board.litFraction(grid);
    if (fraction > 0.34) load.holdScale *= 0.9;
    else if (fraction > 0.22) load.holdScale *= 0.975;
    else if (fraction < 0.08) load.holdScale *= 1.03;
    load.holdScale = clamp(load.holdScale, 0.3, 3.5);
    if (load.holdScale < 0.36 && fraction > 0.2) load.density *= fraction > 0.3 ? 0.9 : 0.97;
    else if (fraction < 0.16) load.density *= 1.04;
    load.density = clamp(load.density, 0.2, 1);
    // A wall that stays too busy is wiped clear; the patterns refuse while a wipe runs or cools down.
    busyFor = fraction >= BUSY_FRACTION ? busyFor + span : 0;
    if (busyFor >= BUSY_HOLD) patterns.sweep();
  }

  function ambience(seconds: number): void {
    // Real traffic is a few events a minute, two orders of magnitude below the prototype's design rate. As it falls,
    // loose discs start to click over on their own.
    const quiet = clamp(1 - Math.max(rateShort, rateLong) / QUIET_RATE, 0, 1);
    tickDebt += seconds * TICK_RATE * quiet;
    while (tickDebt >= 1) {
      tickDebt -= exponential();
      patterns.tick();
    }
  }

  return {
    enqueue(event) {
      arrivals++;
      if (event.isRelease || event.isFailure) {
        if (urgent.length >= URGENT_CAP) {
          const drop = urgent.findIndex((item) => !item.isRelease);
          if (drop < 0) return;
          urgent.splice(drop, 1);
        }
        urgent.push(event);
      } else if (event.isCi) {
        if (routine.length >= ROUTINE_CAP) routine.shift();
        routine.push(event);
      } else {
        if (ordinary.length >= ORDINARY_CAP) ordinary.shift();
        ordinary.push(event);
      }
    },
    take(seconds, grid) {
      board.retry();
      // The wipe's band moves on before this frame's events are drawn, so they land behind it and stay lit.
      patterns.advance();
      for (let k = 0; k < URGENT_PER_FRAME && urgent.length > 0; k++) {
        const next = urgent.shift();
        if (next) patterns.draw(next);
      }
      for (let k = 0; k < ORDINARY_PER_FRAME && ordinary.length > 0; k++) {
        const next = ordinary.shift();
        if (next) patterns.draw(next);
      }
      if (routine.length > ROUTINE_BACKLOG) routine.splice(0, routine.length - ROUTINE_BACKLOG);
      for (let k = 0; k < ROUTINE_PER_FRAME && routine.length > 0; k++) {
        const next = routine.shift();
        if (next) patterns.draw(next);
      }
      control(seconds, grid);
      ambience(seconds);
    },
  };
}

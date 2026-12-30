import type { ISceneEvent } from "../../visuals/types";
import { PRIORITY_CAPACITY, ROUTINE_BACKLOG, ROUTINE_KINDS } from "./constants";
import type { KindName } from "./types";

export interface IOpticsIntake {
  /** Queues an event that reached the scene. */
  enqueue(event: ISceneEvent): void;
  /** Updates the traffic estimate, fires this frame's share of the waiting events and the idle ambience. */
  take(seconds: number): void;
}

/** Fires a laser for an event of `kindName` from the repository with `hash`. */
export type FireLaser = (kindName: KindName, hash: number) => void;

/** Events fired per frame at most; routine CI gets at most six of them. */
const INTAKE_PER_FRAME = 24;
const ROUTINE_PER_FRAME = 6;
/** Live events per second at or above which the table counts as busy and needs no ambience. */
const BUSY_RATE = 2;
/** Ambient CI-like flickers per second on a quiet table. */
const AMBIENT_RATE = 1.6;
/** Seconds the traffic estimate averages over. */
const RATE_SECONDS = 30;
/** The ambient flickers' classes, by weight: mostly faint ticks, some job and run completions. */
const AMBIENT_KINDS: readonly KindName[] = ["tick", "tick", "tick", "tick", "tick", "ci", "ci", "suite"];

/** The event class a scene event lights the bench as. */
function classify(event: ISceneEvent): KindName {
  if (event.isRelease) return "release";
  if (event.isFailure) return "fail";
  if (event.isCi) {
    if (event.conclusion === "cancelled") return "cancel";
    if (event.action === "completed")
      return event.event === "workflow_run" || event.event === "check_suite" ? "suite" : "ci";
    return "tick";
  }
  if (event.isMerge) return "merge";
  switch (event.event) {
    case "push":
      return "push";
    case "watch":
      return "star";
    case "fork":
      return "fork";
    case "pull_request":
      return "pr";
    case "pull_request_review":
      return "review";
    case "issues":
    case "issue_comment":
      return "talk";
    default:
      return "branch";
  }
}

/**
 * Bounded intake. Routine CI waits in a small ring that keeps only the newest; everything else waits in a capped
 * queue that, when full, admits only releases and failures by evicting an ordinary event. Each frame fires a capped
 * number of events. Real traffic is a few events a minute, far below the rates the bench was designed for, so as
 * live traffic falls the table fills with faint CI-like flickers from anonymous spots on the rail, the texture busy
 * CI would otherwise give it.
 */
export function createOpticsIntake(fire: FireLaser, random: typeof Math.random, perMinute: number): IOpticsIntake {
  const priority: ISceneEvent[] = [];
  const routine: (ISceneEvent | undefined)[] = Array.from({ length: ROUTINE_BACKLOG * 2 });
  let routineHead = 0;
  let routineLength = 0;
  let arrivals = 0;
  let rate = perMinute / 60;
  let ambientDebt = 0;

  function dropOldestRoutine(): void {
    routine[routineHead] = undefined;
    routineHead = (routineHead + 1) % routine.length;
    routineLength--;
  }

  function launch(event: ISceneEvent): void {
    fire(classify(event), event.repositoryHash >>> 0);
  }

  return {
    enqueue(event) {
      arrivals++;
      if (ROUTINE_KINDS.has(classify(event))) {
        if (routineLength === routine.length) dropOldestRoutine();
        routine[(routineHead + routineLength) % routine.length] = event;
        routineLength++;
        return;
      }
      if (priority.length >= PRIORITY_CAPACITY) {
        if (!event.isRelease && !event.isFailure) return;
        const ordinary = priority.findIndex((item) => !item.isRelease && !item.isFailure);
        if (ordinary < 0) return;
        priority.splice(ordinary, 1);
      }
      priority.push(event);
    },
    take(seconds) {
      const elapsed = Math.max(seconds, 1e-3);
      rate += (arrivals / elapsed - rate) * (1 - Math.exp(-seconds / RATE_SECONDS));
      arrivals = 0;

      let budget = INTAKE_PER_FRAME;
      while (priority.length > 0 && budget > 0) {
        const next = priority.shift();
        if (next) launch(next);
        budget--;
      }
      while (routineLength > ROUTINE_BACKLOG) dropOldestRoutine();
      let routineBudget = Math.min(budget, ROUTINE_PER_FRAME);
      while (routineLength > 0 && routineBudget-- > 0) {
        const next = routine[routineHead];
        dropOldestRoutine();
        if (next) launch(next);
      }

      const quiet = Math.min(1, Math.max(0, 1 - rate / BUSY_RATE));
      ambientDebt += seconds * AMBIENT_RATE * quiet;
      while (ambientDebt >= 1) {
        ambientDebt += Math.log(1 - random());
        const kind = AMBIENT_KINDS[Math.floor(random() * AMBIENT_KINDS.length)] ?? "tick";
        fire(kind, Math.floor(random() * 4294967296) >>> 0);
      }
      if (ambientDebt < -3) ambientDebt = -3;
    },
  };
}

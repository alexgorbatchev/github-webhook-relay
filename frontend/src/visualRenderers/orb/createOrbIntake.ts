import type { ISceneEvent } from "../../visuals/types";
import { KIND, NOTABLE_CAPACITY, NOTABLE_PER_FRAME, ROUTINE_CAPACITY, ROUTINE_PER_FRAME } from "./constants";
import type { IOrbField, IOrbGains } from "./createOrbField";

export interface IOrbIntake {
  /** Queues an event; it reaches the field on a later frame. */
  enqueue(event: ISceneEvent): void;
  /** Updates the traffic rates, gains and failure mood, then applies this frame's share of the queue to the field. */
  take(seconds: number): void;
  gains: IOrbGains;
  /** 0 to 1: how far the failing share of CI tints the kicker and rim lights crimson. */
  failMood(): number;
  /** 0 at the prototype's design traffic, rising to 1 as traffic falls to a few events a minute. */
  quiet(): number;
}

/** Weighted events per second at and above which the orb needs no idle ambience. */
const QUIET_RATE = 1.5;

function classify(event: ISceneEvent): number {
  if (event.isRelease) return KIND.RELEASE;
  if (event.isFailure) return KIND.FAIL;
  if (event.isCi) {
    if (event.conclusion === "success") return KIND.CI_OK;
    if (event.conclusion === "cancelled") return KIND.CI_CANCEL;
    return KIND.CI;
  }
  if (event.isMerge) return KIND.MERGE;
  switch (event.event) {
    case "push":
      return KIND.PUSH;
    case "pull_request":
      return KIND.PR;
    case "pull_request_review":
      return KIND.REVIEW;
    case "issues":
      return KIND.ISSUE;
    case "issue_comment":
      return KIND.COMMENT;
    case "watch":
      return KIND.STAR;
    case "fork":
      return KIND.FORK;
    case "create":
    case "delete":
      return KIND.REF;
    default:
      return KIND.OTHER;
  }
}

/**
 * Bounded intake rings: routine CI (most of the traffic) has its own ring and is dropped when it is full; failures,
 * releases and everything else share another, and if that ever fills, events coalesce per pole instead of being
 * dropped. Rates smoothed over 75 s set gains that make each event count for more as traffic falls.
 */
export function createOrbIntake(field: IOrbField, perMinute: number): IOrbIntake {
  const routineHash = new Uint32Array(ROUTINE_CAPACITY);
  const routineKind = new Uint8Array(ROUTINE_CAPACITY);
  let routineHead = 0;
  let routineCount = 0;
  const notableHash = new Uint32Array(NOTABLE_CAPACITY);
  const notableKind = new Uint8Array(NOTABLE_CAPACITY);
  let notableHead = 0;
  let notableCount = 0;

  let countCi = 0;
  let countNotable = 0;
  let countFail = 0;
  // The prototype's shares of its baseline rate, in events per second.
  let rateCi = (perMinute / 60) * 0.85;
  let rateNotable = (perMinute / 60) * 0.13;
  let rateFail = (perMinute / 60) * 0.02;
  const gains: IOrbGains = { ci: 1, notable: 1, fail: 1 };
  // Failure pressure: the share of CI completions that fail, smoothed over seconds. It tints the rim lights, so a
  // failure storm reads from any angle without flashing.
  let countDone = 0;
  let fastFail = 0;
  let fastDone = 0;
  let failMood = 0;
  let failPulse = 0;
  let quiet = 0;

  function updateRates(seconds: number): void {
    const blend = 1 - Math.exp(-seconds / 75);
    rateCi += (countCi / seconds - rateCi) * blend;
    rateNotable += (countNotable / seconds - rateNotable) * blend;
    rateFail += (countFail / seconds - rateFail) * blend;
    // Each failure adds a rate-scaled pulse; the share of failing completions adds a sustained component. Both are
    // smoothed so the rim light drifts rather than flashes.
    const fastBlend = 1 - Math.exp(-seconds / 8);
    fastFail += (countFail / seconds - fastFail) * fastBlend;
    fastDone += (countDone / seconds - fastDone) * fastBlend;
    const failShare = (fastFail * 8 + 0.08 * 6) / (fastDone * 8 + 6);
    failPulse =
      failPulse * Math.exp(-seconds / 3.5) +
      countFail * 0.13 * Math.min(1, Math.pow(0.15 / Math.max(rateFail, 0.01), 0.8));
    const moodTarget = Math.min(1, failPulse + Math.max(0, (failShare - 0.16) / 0.24));
    failMood += (moodTarget - failMood) * (1 - Math.exp(-seconds / 0.6));
    countCi = 0;
    countNotable = 0;
    countFail = 0;
    countDone = 0;
    gains.ci = Math.min(2, Math.max(0.15, Math.pow(3.5 / Math.max(rateCi, 0.05), 0.6)));
    gains.notable = Math.min(1.6, Math.max(0.15, Math.pow(0.6 / Math.max(rateNotable, 0.02), 0.5)));
    gains.fail = Math.min(1.3, Math.max(0.35, Math.pow(0.25 / Math.max(rateFail, 0.01), 0.4)));
    quiet = Math.min(1, Math.max(0, 1 - (rateCi + 4 * (rateNotable + rateFail)) / QUIET_RATE));
  }

  return {
    enqueue(event) {
      const kind = classify(event);
      const hash = event.repositoryHash >>> 0;
      if (kind <= KIND.CI_CANCEL) {
        countCi++;
        if (event.conclusion !== null) countDone++;
        if (routineCount >= ROUTINE_CAPACITY) return;
        const slot = (routineHead + routineCount) % ROUTINE_CAPACITY;
        routineHash[slot] = hash;
        routineKind[slot] = kind;
        routineCount++;
        return;
      }
      if (event.conclusion !== null) countDone++;
      if (kind === KIND.FAIL) countFail++;
      else countNotable++;
      if (notableCount >= NOTABLE_CAPACITY) {
        field.coalesce(kind, hash);
        return;
      }
      const slot = (notableHead + notableCount) % NOTABLE_CAPACITY;
      notableHash[slot] = hash;
      notableKind[slot] = kind;
      notableCount++;
    },
    take(seconds) {
      updateRates(seconds);
      for (let taken = 0; taken < NOTABLE_PER_FRAME && notableCount > 0; taken++) {
        field.apply(notableKind[notableHead], notableHash[notableHead], gains);
        notableHead = (notableHead + 1) % NOTABLE_CAPACITY;
        notableCount--;
      }
      for (let taken = 0; taken < ROUTINE_PER_FRAME && routineCount > 0; taken++) {
        field.apply(routineKind[routineHead], routineHash[routineHead], gains);
        routineHead = (routineHead + 1) % ROUTINE_CAPACITY;
        routineCount--;
      }
    },
    gains,
    failMood: () => failMood,
    quiet: () => quiet,
  };
}

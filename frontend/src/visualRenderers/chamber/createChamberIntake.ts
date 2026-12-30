import type { ISceneEvent } from "../../visuals/types";
import type { IChamberSpecies } from "./createChamberPhysics";

export interface IChamberIntake {
  /** Queues an event that reached the scene at `now` seconds. */
  enqueue(event: ISceneEvent, now: number): void;
  /** Updates the traffic estimates and launches this frame's share of the queued events. */
  take(seconds: number, now: number): void;
  /** 0 in steady traffic, rising towards 1 while ordinary events arrive much faster than usual. */
  burst(): number;
  /** Extra vapour haze that follows bursts. */
  haze(): number;
}

interface IQueued {
  event: ISceneEvent;
  /** When it reached the scene, in seconds. */
  at: number;
}

interface IRing {
  items: (IQueued | undefined)[];
  head: number;
  length: number;
}

function createRing(capacity: number): IRing {
  return { items: Array.from<IQueued | undefined>({ length: capacity }), head: 0, length: 0 };
}

/** Appends to the ring; when it is full the oldest entry is overwritten and false is returned. */
function enqueue(ring: IRing, item: IQueued): boolean {
  const capacity = ring.items.length;
  if (ring.length === capacity) {
    ring.items[ring.head] = item;
    ring.head = (ring.head + 1) % capacity;
    return false;
  }
  ring.items[(ring.head + ring.length) % capacity] = item;
  ring.length++;
  return true;
}

function dequeue(ring: IRing): IQueued | undefined {
  const item = ring.items[ring.head];
  ring.items[ring.head] = undefined;
  ring.head = (ring.head + 1) % ring.items.length;
  ring.length--;
  return item;
}

/** Seconds a queued ordinary event may wait before it is skipped, and a routine CI event before it is dropped. */
const ORGANIC_PATIENCE = 8;
const ROUTINE_PATIENCE = 3;
/** Seconds between releases, so simultaneous ones still read as separate detonations. */
const RELEASE_GAP = 0.45;
/** Weighted events per second below which the chamber counts as quiet and its background radiation rises. */
const QUIET_RATE = 1.5;
/** Cosmic rays per second in a fully quiet chamber. */
const COSMIC_RATE = 0.15;

const isBot = (sender: string | null) =>
  sender !== null && (sender.startsWith("dependabot") || sender.startsWith("renovate"));

/**
 * Turns events into particle species. Bounded rings hold them until the frame loop takes them: releases and failures
 * have their own rings and go first, ordinary events next, and routine CI, most of the traffic, is dropped first
 * when the chamber is busy. Rates of ordinary events over 4 s and 90 s detect bursts, which turn pushes and pull
 * requests into showers.
 */
export function createChamberIntake(
  species: IChamberSpecies,
  random: typeof Math.random,
  perMinute: number,
): IChamberIntake {
  const between = (low: number, high: number) => low + random() * (high - low);
  const exponential = () => -Math.log(1 - random());

  const releases = createRing(256);
  const failures = createRing(4096);
  const organic = createRing(1024);
  const routine = createRing(1024);
  let arrivalsCi = 0;
  let arrivalsOrganic = 0;
  let nextReleaseAt = 0;
  let ciRate = 4;
  // The prototype's organic share of the baseline rate, in events per second.
  let organicShort = Math.max(0.05, perMinute / 474);
  let organicLong = organicShort;
  let burst = 0;
  let haze = 0;
  let ambientDebt = 0;
  let cosmicDebt = 0;

  function spawn(event: ISceneEvent, ciGain: number): void {
    const hash = event.repositoryHash >>> 0;
    if (event.isRelease) return species.release(hash);
    if (event.isCi) {
      if (event.isFailure) {
        // Alpha sources emit in clusters: a failing run reads as a warm, radiating knot.
        species.alpha(hash);
        if (random() < 0.6) species.alpha(hash);
        return;
      }
      if (event.conclusion === "success") return species.electron(hash, ciGain);
      if (event.conclusion === "cancelled") return species.cancelled(hash);
      return species.speck(hash, ciGain);
    }
    switch (event.event) {
      case "push":
        if (random() < burst) return species.shower(hash, burst);
        return species.push(hash);
      case "pull_request":
        if (event.isMerge) return species.decayChain(hash);
        if (event.action === "opened") {
          if (isBot(event.sender) || random() < burst) return species.shower(hash, Math.max(burst, 0.5));
          return species.vee(hash, 1);
        }
        if (event.action === "synchronize") {
          if (random() < burst) return species.shower(hash, burst);
          return species.vee(hash, 0.6);
        }
        return species.proton(hash, between(0.08, 0.15), 0.34);
      case "watch":
        return species.muon(hash);
      case "fork":
        return species.fork(hash);
      case "create":
        return species.vee(hash, 0.4);
      case "delete":
        return species.proton(hash, between(0.04, 0.08), 0.3);
      case "issues":
        return species.proton(hash, between(0.12, 0.22), 0.42);
      case "issue_comment":
        return species.proton(hash, between(0.05, 0.12), 0.3);
      case "pull_request_review":
        return species.proton(hash, between(0.1, 0.18), 0.38);
      default:
        return species.proton(hash, between(0.06, 0.12), 0.3);
    }
  }

  return {
    enqueue(event, now) {
      const item = { event, at: now };
      if (event.isRelease) enqueue(releases, item);
      else if (event.isFailure) enqueue(failures, item);
      else if (event.isCi) {
        arrivalsCi++;
        enqueue(routine, item);
      } else {
        arrivalsOrganic++;
        enqueue(organic, item);
      }
    },
    take(seconds, now) {
      // Rates drive the routine-CI gain and burst detection.
      const elapsed = Math.max(seconds, 1e-3);
      const ciNow = arrivalsCi / elapsed;
      const organicNow = arrivalsOrganic / elapsed;
      arrivalsCi = 0;
      arrivalsOrganic = 0;
      ciRate += (ciNow - ciRate) * (1 - Math.exp(-seconds / 6));
      organicShort += (organicNow - organicShort) * (1 - Math.exp(-seconds / 4));
      organicLong += (organicNow - organicLong) * (1 - Math.exp(-seconds / 90));
      const ratio = organicShort / Math.max(organicLong, 0.25);
      const target = Math.min(1, Math.max(0, (ratio - 1.7) / 2.3));
      burst += (target - burst) * (1 - Math.exp(-seconds / 1.5));
      haze += (burst * 0.5 - haze) * (1 - Math.exp(-seconds / 3));
      const ciGain = Math.min(1, Math.max(0.4, Math.sqrt(5 / Math.max(ciRate, 0.1))));

      if (releases.length > 0 && now >= nextReleaseAt && species.freeFraction() > 0.05) {
        const next = dequeue(releases);
        if (next) spawn(next.event, ciGain);
        nextReleaseAt = now + RELEASE_GAP;
      }
      let taken = 0;
      while (failures.length > 0 && taken < 8 && species.freeFraction() > 0.03) {
        const next = dequeue(failures);
        if (next) spawn(next.event, ciGain);
        taken++;
      }
      taken = 0;
      while (organic.length > 0 && taken < 10 && species.freeFraction() > 0.12) {
        const next = dequeue(organic);
        if (!next || now - next.at > ORGANIC_PATIENCE) continue;
        spawn(next.event, ciGain);
        taken++;
      }
      taken = 0;
      while (routine.length > 0 && taken < 12) {
        const next = dequeue(routine);
        if (!next || now - next.at > ROUTINE_PATIENCE || species.freeFraction() < 0.3) continue;
        spawn(next.event, ciGain);
        taken++;
      }
      // A little background radiation so a quiet chamber still breathes. Real traffic is often a few events a
      // minute, far below the prototype's design rate, so as it falls the specks thicken and faint cosmic rays cross.
      const quiet = Math.min(1, Math.max(0, 1 - (ciRate + organicLong * 8) / QUIET_RATE));
      ambientDebt += seconds * (0.5 + quiet);
      while (ambientDebt >= 1) {
        ambientDebt -= exponential();
        if (species.freeFraction() > 0.5) species.ambientSpeck();
      }
      if (ambientDebt < -3) ambientDebt = -3;
      cosmicDebt += seconds * COSMIC_RATE * quiet;
      while (cosmicDebt >= 1) {
        cosmicDebt -= exponential();
        if (species.freeFraction() > 0.5) species.cosmicRay();
      }
      if (cosmicDebt < -3) cosmicDebt = -3;
    },
    burst: () => burst,
    haze: () => haze,
  };
}

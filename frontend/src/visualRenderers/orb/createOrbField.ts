import { Vector3 } from "three";
import {
  AMBIENTS,
  ENERGY,
  GOLD,
  ICE,
  IDLE_MAGNETS,
  KICK,
  KIND,
  MOUND_H,
  MOUND_SCALE,
  MOUND_W,
  POLES,
  SHOCKS,
  SITES,
  SITE_H,
  SITE_W,
  SPIKE_HEIGHT,
  SWELLS,
  TAU,
  VIOLET,
} from "./constants";
import { poleOf } from "./createOrbLattice";
import type { IOrbLattice } from "./createOrbLattice";

/** Rate-adaptive gains per event class: quiet traffic makes each event count for more. */
export interface IOrbGains {
  ci: number;
  notable: number;
  fail: number;
}

/**
 * The orb's simulation. Its typed arrays are the shaders' inputs, rewritten in place each step: the renderer binds
 * them once, by reference.
 */
export interface IOrbField {
  /** Per spike site: height, teal and crimson, plus one unused float. */
  siteData: Float32Array<ArrayBuffer>;
  /** Per mound texel: displacement, teal and crimson, plus one unused float. */
  moundData: Float32Array<ArrayBuffer>;
  /** Per shockwave: axis and ring radius; colour amplitude, width and lift amplitude. */
  shockA: Float32Array;
  shockB: Float32Array;
  /** Per swell: axis and mode order; amplitude, tint strength, front angle and front width; tint. */
  swellA: Float32Array;
  swellB: Float32Array;
  swellC: Float32Array;
  /** Applies one event of class `kind` (see `KIND`) from the repository hashing to `hash`. */
  apply(kind: number, hash: number, gains: IOrbGains): void;
  /** Folds an event the full intake could not queue into its pole; the next step applies it. */
  coalesce(kind: number, hash: number): void;
  /** Advances the simulation. `quiet` runs from 0 at the prototype's design traffic to 1 at a few events a minute. */
  step(seconds: number, gains: IOrbGains, quiet: number): void;
  /** Studio light gain: a release brightens the room slowly, never as a flash. */
  lightGain(): number;
  iridescence(): number;
  /** Extra spin a release gives the orb, in radians per second. */
  spinKick(): number;
}

const SHOCK_LIFE = 1.9;
const SHOCK_WIDTH = 0.12;
const SITE_OMEGA = TAU * 1.3;
const SITE_ZETA = 0.36;
/** Twitches per second in a fully quiet orb, each a small kick to the spikes around a random pole. */
const IDLE_TWITCHES = 2.5;

/**
 * Ferrofluid field: repositories hash to 128 poles, each a damped spring fed by events. Spike sites stand up with
 * Rosensweig hysteresis where the field crosses a threshold, and a governor raises that threshold when too much of
 * the surface stays spiked. Failures launch crimson shockwaves, merges, stars and forks set off tinted whole-drop
 * oscillation modes, and a release sweeps a golden front from its pole to the antipode. Wandering magnets keep a few
 * clusters alive through lulls; as traffic falls towards real rates more of them fade in and small twitches keep the
 * surface stirring. All state is fixed-size.
 */
export function createOrbField(lattice: IOrbLattice, random: typeof Math.random, motion: number): IOrbField {
  const { poleDirs, siteDirs, siteJitter, siteWeights, poleSites, moundDirs, moundWeights } = lattice;
  const moundCount = MOUND_W * MOUND_H;

  const poleEnergy = new Float32Array(POLES);
  const poleX = new Float32Array(POLES);
  const poleV = new Float32Array(POLES);
  const poleTeal = new Float32Array(POLES);
  const poleCrimson = new Float32Array(POLES);
  const poleShockAt = new Float32Array(POLES).fill(-1e3);
  const siteH = new Float32Array(SITES);
  const siteV = new Float32Array(SITES);
  const siteOn = new Uint8Array(SITES);
  // Padded to the full texture, which has a few unused texels past the last site.
  const siteData = new Float32Array(SITE_W * SITE_H * 4);
  const moundData = new Float32Array(moundCount * 4);

  const shockAxis = new Float32Array(SHOCKS * 3);
  const shockBirth = new Float32Array(SHOCKS).fill(-1e3);
  const shockAmp = new Float32Array(SHOCKS);
  const shockRadius = new Float32Array(SHOCKS);
  const shockStrength = new Float32Array(SHOCKS);
  const shockA = new Float32Array(SHOCKS * 4);
  const shockB = new Float32Array(SHOCKS * 4);
  let shockTokens = 2;

  const swellAxis = new Float32Array(SWELLS * 3);
  const swellL = new Float32Array(SWELLS);
  const swellAmp = new Float32Array(SWELLS);
  const swellBirth = new Float32Array(SWELLS).fill(-1e3);
  const swellOmega = new Float32Array(SWELLS);
  const swellTau = new Float32Array(SWELLS);
  const swellTint = new Float32Array(SWELLS * 3);
  const swellTintStrength = new Float32Array(SWELLS);
  const swellTintTau = new Float32Array(SWELLS);
  const swellFrontSpeed = new Float32Array(SWELLS);
  const swellRelease = new Uint8Array(SWELLS);
  const swellActive = new Uint8Array(SWELLS);
  const swellA = new Float32Array(SWELLS * 4);
  const swellB = new Float32Array(SWELLS * 4);
  const swellC = new Float32Array(SWELLS * 4);

  // Wandering magnets: the first AMBIENTS always pull; the idle ones fade in with quiet traffic, drift faster and
  // breathe, so their clusters rise and sink.
  const magnets = AMBIENTS + IDLE_MAGNETS;
  const magnetAxis: Vector3[] = [];
  const magnetBase: Vector3[] = [];
  const magnetSpeed = new Float32Array(magnets);
  const magnetPhase = new Float32Array(magnets);
  for (let magnet = 0; magnet < magnets; magnet++) {
    const axis = new Vector3(random() - 0.5, random() - 0.5, random() - 0.5).normalize();
    const base = new Vector3(random() - 0.5, random() - 0.5, random() - 0.5);
    base.addScaledVector(axis, -base.dot(axis)).normalize();
    magnetAxis.push(axis);
    magnetBase.push(base);
    const speed = magnet < AMBIENTS ? 0.05 + 0.04 * random() : 0.1 + 0.06 * random();
    magnetSpeed[magnet] = speed * (random() < 0.5 ? -1 : 1);
    magnetPhase[magnet] = magnet < AMBIENTS ? magnet * 2.1 : random() * TAU;
  }
  const magnetDir = new Float32Array(magnets * 3);
  const magnetAmp = new Float32Array(magnets);
  const scratch = new Vector3();

  // Events that overflowed the intake, coalesced per pole.
  const overflowEnergy = new Float32Array(POLES);
  const overflowFail = new Uint16Array(POLES);
  const overflowRelease = new Uint16Array(POLES);
  let hasOverflow = false;

  let time = 0;
  let releaseLevel = 0;
  let releaseBirth = -1e3;
  let lastGrandRelease = -1e3;
  let governor = 0;
  const releaseAxis = new Float32Array(3);
  let releaseEnvelope = 0;
  let spinKick = 0;
  let twitchDebt = 0;

  function kickSites(pole: number, amount: number): void {
    for (let k = poleSites.starts[pole]; k < poleSites.starts[pole + 1]; k++) {
      siteV[poleSites.site[k]] += amount * poleSites.weight[k];
    }
  }

  function spawnShock(pole: number): void {
    if (time - poleShockAt[pole] < 2.5 || shockTokens < 1) return;
    shockTokens -= 1;
    poleShockAt[pole] = time;
    let slot = 0;
    let oldest = Infinity;
    for (let shock = 0; shock < SHOCKS; shock++) {
      if (shockBirth[shock] < oldest) {
        oldest = shockBirth[shock];
        slot = shock;
      }
    }
    shockAxis.set(poleDirs.subarray(pole * 3, pole * 3 + 3), slot * 3);
    shockBirth[slot] = time;
    shockAmp[slot] = 1;
  }

  function spawnSwell(
    pole: number,
    order: number,
    amp: number,
    tau: number,
    tint: number[],
    tintStrength: number,
    frontSpeed: number,
    isRelease: boolean,
  ): void {
    // Coalesce with a fresh swell of the same order from the same pole.
    for (let swell = 0; swell < SWELLS; swell++) {
      if (!swellActive[swell] || swellL[swell] !== order || time - swellBirth[swell] > 0.8) continue;
      const dx = swellAxis[swell * 3] - poleDirs[pole * 3];
      const dy = swellAxis[swell * 3 + 1] - poleDirs[pole * 3 + 1];
      const dz = swellAxis[swell * 3 + 2] - poleDirs[pole * 3 + 2];
      if (dx * dx + dy * dy + dz * dz < 0.01) {
        swellAmp[swell] = Math.min(swellAmp[swell] + amp * 0.5, amp * 2);
        return;
      }
    }
    let slot = -1;
    let weakest = Infinity;
    for (let swell = 0; swell < SWELLS; swell++) {
      if (!swellActive[swell]) {
        slot = swell;
        break;
      }
      if (swellRelease[swell] && !isRelease && time - swellBirth[swell] < 6) continue;
      const remaining = swellAmp[swell] * Math.exp(-(time - swellBirth[swell]) / swellTau[swell]);
      if (remaining < weakest) {
        weakest = remaining;
        slot = swell;
      }
    }
    if (slot < 0) return;
    swellActive[slot] = 1;
    swellAxis.set(poleDirs.subarray(pole * 3, pole * 3 + 3), slot * 3);
    swellL[slot] = order;
    swellAmp[slot] = amp;
    swellBirth[slot] = time;
    // Rayleigh drop modes: frequency grows as sqrt(l (l - 1) (l + 2)).
    swellOmega[slot] = TAU * 0.42 * Math.sqrt((order * (order - 1) * (order + 2)) / 8);
    swellTau[slot] = tau;
    swellTint.set(tint, slot * 3);
    swellTintStrength[slot] = tintStrength;
    swellTintTau[slot] = tau * 0.9;
    swellFrontSpeed[slot] = frontSpeed;
    swellRelease[slot] = isRelease ? 1 : 0;
  }

  function grandRelease(pole: number): void {
    if (releaseLevel < 0.35) {
      releaseAxis.set(poleDirs.subarray(pole * 3, pole * 3 + 3));
      releaseBirth = time;
    }
    releaseLevel = Math.min(releaseLevel + 1, 1.3);
    spinKick = Math.min(spinKick + 0.5, 0.9);
    spawnSwell(pole, 2, 0.1, 5.5, GOLD, 0.6, 0.75, true);
    spawnSwell((pole + 37) % POLES, 4, 0.04, 3.2, GOLD, 0, 0, true);
    lastGrandRelease = time;
  }

  // One full-body release sweep per 30 s; releases inside that window get a local golden swell.
  function releaseEvent(pole: number): void {
    if (time - lastGrandRelease > 30) grandRelease(pole);
    else spawnSwell(pole, 3, 0.05, 3, GOLD, 0.75, 0.35, false);
  }

  function flushOverflow(gains: IOrbGains): void {
    hasOverflow = false;
    for (let pole = 0; pole < POLES; pole++) {
      if (overflowEnergy[pole] > 0) {
        poleEnergy[pole] = Math.min(poleEnergy[pole] + overflowEnergy[pole] * gains.notable, 4);
        overflowEnergy[pole] = 0;
      }
      if (overflowFail[pole] > 0) {
        poleCrimson[pole] = Math.min(poleCrimson[pole] + 0.8 * gains.fail, 1.4);
        spawnShock(pole);
        overflowFail[pole] = 0;
      }
      if (overflowRelease[pole] > 0) {
        releaseEvent(pole);
        overflowRelease[pole] = 0;
      }
    }
  }

  function stepPoles(seconds: number): void {
    // Energy decays (viscous damping); x chases it as an underdamped spring.
    const decayEnergy = Math.exp(-seconds / 4.5);
    const decayTeal = Math.exp(-seconds / 0.8);
    const decayCrimson = Math.exp(-seconds / 3.2);
    const omega = TAU * 0.55 * (0.6 + 0.4 * motion);
    const zeta = 0.3;
    for (let pole = 0; pole < POLES; pole++) {
      poleEnergy[pole] *= decayEnergy;
      poleTeal[pole] *= decayTeal;
      poleCrimson[pole] *= decayCrimson;
      const target = 1.5 * Math.tanh(poleEnergy[pole] / 1.5);
      poleV[pole] += (omega * omega * (target - poleX[pole]) - 2 * zeta * omega * poleV[pole]) * seconds;
      poleX[pole] = Math.max(-0.6, poleX[pole] + poleV[pole] * seconds);
    }
  }

  function stepMagnets(quiet: number): void {
    for (let magnet = 0; magnet < magnets; magnet++) {
      scratch.copy(magnetBase[magnet]).applyAxisAngle(magnetAxis[magnet], time * magnetSpeed[magnet] * motion);
      magnetDir[magnet * 3] = scratch.x;
      magnetDir[magnet * 3 + 1] = scratch.y;
      magnetDir[magnet * 3 + 2] = scratch.z;
      magnetAmp[magnet] =
        magnet < AMBIENTS
          ? 0.5 + 0.15 * Math.sin(time * (0.05 + 0.03 * magnet) + magnetPhase[magnet])
          : quiet * (0.36 + 0.3 * Math.sin(time * (0.06 + 0.025 * magnet) * motion + magnetPhase[magnet]));
    }
  }

  function stepTwitches(seconds: number, quiet: number): void {
    twitchDebt += seconds * IDLE_TWITCHES * quiet;
    while (twitchDebt >= 1) {
      twitchDebt += Math.log(1 - random());
      kickSites(Math.floor(random() * POLES), KICK[KIND.CI] * 0.7);
    }
    if (twitchDebt < -3) twitchDebt = -3;
  }

  function stepShocks(seconds: number, gains: IOrbGains): void {
    shockTokens = Math.min(2, shockTokens + seconds * 1.2 * gains.fail);
    for (let shock = 0; shock < SHOCKS; shock++) {
      const age = time - shockBirth[shock];
      if (age > SHOCK_LIFE || age < 0) {
        shockStrength[shock] = 0;
        shockB[shock * 4] = 0;
        shockB[shock * 4 + 2] = 0;
        continue;
      }
      const life = 1 - age / SHOCK_LIFE;
      const strength = shockAmp[shock] * life * Math.sqrt(life) * Math.min(1, age / 0.08);
      shockRadius[shock] = 0.05 + 1.05 * (0.55 + 0.45 * motion) * age;
      shockStrength[shock] = strength;
      shockA[shock * 4] = shockAxis[shock * 3];
      shockA[shock * 4 + 1] = shockAxis[shock * 3 + 1];
      shockA[shock * 4 + 2] = shockAxis[shock * 3 + 2];
      shockA[shock * 4 + 3] = shockRadius[shock];
      shockB[shock * 4] = 0.9 * strength;
      shockB[shock * 4 + 1] = SHOCK_WIDTH;
      shockB[shock * 4 + 2] = 0.03 * strength;
    }
  }

  function stepSwells(): void {
    for (let swell = 0; swell < SWELLS; swell++) {
      const age = time - swellBirth[swell];
      if (!swellActive[swell] || age > swellTau[swell] * 5) {
        swellActive[swell] = 0;
        swellB[swell * 4] = 0;
        swellB[swell * 4 + 1] = 0;
        continue;
      }
      const envelope = Math.exp(-age / swellTau[swell]);
      swellA[swell * 4] = swellAxis[swell * 3];
      swellA[swell * 4 + 1] = swellAxis[swell * 3 + 1];
      swellA[swell * 4 + 2] = swellAxis[swell * 3 + 2];
      swellA[swell * 4 + 3] = swellL[swell];
      swellB[swell * 4] = swellAmp[swell] * envelope * Math.sin(swellOmega[swell] * age * (0.5 + 0.5 * motion));
      swellB[swell * 4 + 1] = swellTintStrength[swell] * Math.exp(-age / swellTintTau[swell]) * Math.min(1, age / 0.4);
      swellB[swell * 4 + 2] = swellFrontSpeed[swell] * age * (0.6 + 0.4 * motion);
      swellB[swell * 4 + 3] = 0.35;
      swellC[swell * 4] = swellTint[swell * 3];
      swellC[swell * 4 + 1] = swellTint[swell * 3 + 1];
      swellC[swell * 4 + 2] = swellTint[swell * 3 + 2];
    }
  }

  function stepSites(seconds: number): void {
    // Release: a slow global envelope (no flash) and a front that sweeps from the release pole to the antipode,
    // standing every spike up as it passes.
    releaseLevel *= Math.exp(-seconds / 7);
    releaseEnvelope += (Math.min(releaseLevel, 1) - releaseEnvelope) * (1 - Math.exp(-seconds / 0.6));
    const releaseFront = 0.1 + 0.75 * (0.6 + 0.4 * motion) * (time - releaseBirth);
    const releaseStrength = 0.8 * Math.min(releaseLevel, 1);
    const isSweeping = releaseStrength > 0.01;

    // The governor raises the Rosensweig threshold when too much of the surface stays spiked, so sustained high
    // traffic settles back to distinct clusters instead of a uniform porcupine.
    const threshold = 0.3 + 0.04 * Math.sin(time * 0.21) + governor;
    const wavePhase = time * 1.7 * motion;
    const omega2 = SITE_OMEGA * SITE_OMEGA * (0.5 + 0.5 * motion);
    const damping = 2 * SITE_ZETA * SITE_OMEGA * Math.sqrt(0.5 + 0.5 * motion);
    const { starts, index, weight } = siteWeights;
    let covered = 0;
    for (let site = 0; site < SITES; site++) {
      const sx = siteDirs[site * 3];
      const sy = siteDirs[site * 3 + 1];
      const sz = siteDirs[site * 3 + 2];
      let field = 0;
      if (isSweeping) {
        const c = sx * releaseAxis[0] + sy * releaseAxis[1] + sz * releaseAxis[2];
        const lag = Math.acos(Math.max(-1, Math.min(1, c))) - releaseFront;
        field += lag < -0.25 ? releaseStrength : lag < 0.35 ? (releaseStrength * (0.35 - lag)) / 0.6 : 0;
        field += governor;
      }
      let teal = 0;
      let crimson = 0;
      for (let k = starts[site]; k < starts[site + 1]; k++) {
        const pole = index[k];
        const w = weight[k];
        field += w * poleX[pole];
        teal += w * poleTeal[pole];
        crimson += w * poleCrimson[pole];
      }
      for (let magnet = 0; magnet < magnets; magnet++) {
        const c = sx * magnetDir[magnet * 3] + sy * magnetDir[magnet * 3 + 1] + sz * magnetDir[magnet * 3 + 2];
        if (c > 0.8) field += magnetAmp[magnet] * Math.exp((-2 * (1 - c)) / 0.12);
      }
      for (let shock = 0; shock < SHOCKS; shock++) {
        const strength = shockStrength[shock];
        if (strength <= 0) continue;
        const c = sx * shockAxis[shock * 3] + sy * shockAxis[shock * 3 + 1] + sz * shockAxis[shock * 3 + 2];
        const theta = Math.acos(Math.max(-1, Math.min(1, c)));
        const x = (theta - shockRadius[shock]) / SHOCK_WIDTH;
        if (x > 3 || x < -3) continue;
        const band = strength * Math.exp(-x * x);
        field += (0.75 + governor) * band;
        crimson += 0.8 * band;
      }
      // Rosensweig onset is a jump with hysteresis: a spike appears at a finite height once the field crosses the
      // threshold and collapses only once it falls clearly below it.
      const over = field - threshold;
      if (siteOn[site] ? over < -0.04 : over > 0.02) siteOn[site] ^= 1;
      let target = 0;
      if (siteOn[site]) {
        const ripple = 1 + 0.07 * Math.sin((sx * 0.6 + sy * 0.3 - sz * 0.74) * 9 - wavePhase);
        const rise = 1 - Math.exp(-Math.max(over + 0.04, 0) * 3.4);
        target = SPIKE_HEIGHT * siteJitter[site] * (0.28 + 0.72 * rise) * ripple;
      }
      let velocity = siteV[site] + (omega2 * (target - siteH[site]) - damping * siteV[site]) * seconds;
      let height = siteH[site] + velocity * seconds;
      if (height < 0) {
        height = 0;
        if (velocity < 0) velocity = 0;
      } else if (height > SPIKE_HEIGHT * 1.45) {
        height = SPIKE_HEIGHT * 1.45;
        if (velocity > 0) velocity = 0;
      }
      if (height > SPIKE_HEIGHT * 0.3) covered++;
      siteH[site] = height;
      siteV[site] = velocity;
      siteData[site * 4] = height;
      siteData[site * 4 + 1] = teal > 2 ? 2 : teal;
      siteData[site * 4 + 2] = crimson > 2 ? 2 : crimson;
    }
    if (releaseLevel < 0.15) {
      const excess = covered / SITES - 0.35;
      governor = Math.min(0.9, Math.max(0, governor + (excess > 0 ? excess * 0.07 : -0.012) * seconds));
    }
  }

  // The smooth body: the fluid heaps toward strong poles and dimples on recoil.
  function stepMound(): void {
    const { starts, index, weight } = moundWeights;
    for (let texel = 0; texel < moundCount; texel++) {
      let mound = 0;
      let teal = 0;
      let crimson = 0;
      for (let k = starts[texel]; k < starts[texel + 1]; k++) {
        const pole = index[k];
        const w = weight[k];
        mound += w * poleX[pole];
        teal += w * poleTeal[pole];
        crimson += w * poleCrimson[pole];
      }
      const tx = moundDirs[texel * 3];
      const ty = moundDirs[texel * 3 + 1];
      const tz = moundDirs[texel * 3 + 2];
      for (let magnet = 0; magnet < magnets; magnet++) {
        const c = tx * magnetDir[magnet * 3] + ty * magnetDir[magnet * 3 + 1] + tz * magnetDir[magnet * 3 + 2];
        if (c > 0.7) mound += 0.5 * magnetAmp[magnet] * Math.exp((-2 * (1 - c)) / 0.16);
      }
      const offset = texel * 4;
      moundData[offset] = (mound + releaseEnvelope * 0.4) * MOUND_SCALE;
      moundData[offset + 1] = teal;
      moundData[offset + 2] = crimson;
    }
  }

  return {
    siteData,
    moundData,
    shockA,
    shockB,
    swellA,
    swellB,
    swellC,
    apply(kind, hash, gains) {
      const pole = poleOf(hash);
      const gain = kind <= KIND.CI_CANCEL ? gains.ci : kind === KIND.FAIL ? gains.fail : gains.notable;
      poleEnergy[pole] = Math.min(poleEnergy[pole] + ENERGY[kind] * gain, 4);
      kickSites(pole, KICK[kind] * Math.sqrt(gain));
      switch (kind) {
        case KIND.CI_OK:
          poleTeal[pole] = Math.min(poleTeal[pole] + 0.8 * Math.sqrt(gains.ci), 1.2);
          break;
        case KIND.FAIL:
          poleCrimson[pole] = Math.min(poleCrimson[pole] + 0.8 * gains.fail, 1.4);
          poleV[pole] += 2.4;
          spawnShock(pole);
          break;
        case KIND.MERGE:
          spawnSwell(pole, 3, 0.04 * gains.notable, 2.6, VIOLET, 0.55, 0.9, false);
          break;
        case KIND.STAR:
          spawnSwell(pole, 5, 0.022, 1.8, GOLD, 0.6, 0.55, false);
          break;
        case KIND.FORK:
          spawnSwell(pole, 4, 0.025, 2.0, ICE, 0.4, 0.7, false);
          break;
        case KIND.RELEASE:
          poleV[pole] += 3;
          releaseEvent(pole);
          break;
        default:
          break;
      }
    },
    coalesce(kind, hash) {
      const pole = poleOf(hash);
      overflowEnergy[pole] += ENERGY[kind];
      if (kind === KIND.FAIL) overflowFail[pole]++;
      if (kind === KIND.RELEASE) overflowRelease[pole]++;
      hasOverflow = true;
    },
    step(seconds, gains, quiet) {
      if (hasOverflow) flushOverflow(gains);
      stepPoles(seconds);
      stepMagnets(quiet);
      stepTwitches(seconds, quiet);
      stepShocks(seconds, gains);
      stepSwells();
      stepSites(seconds);
      stepMound();
      spinKick *= Math.exp(-seconds / 4);
      time += seconds;
    },
    lightGain: () => 1 + 0.16 * releaseEnvelope,
    iridescence: () => 0.2 + 0.55 * releaseEnvelope,
    spinKick: () => spinKick,
  };
}

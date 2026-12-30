import { DROP_FLOATS, MAX_DROPS, MAX_TRACKS } from "./constants";
import type { IChamberFlashes } from "./createChamberFlashes";

/** The particle species events turn into. Each launch quietly does nothing when the track pool is full. */
export interface IChamberSpecies {
  /** Share of the track pool still free, from 0 to 1. */
  freeFraction(): number;
  /** Collision vertex: many prongs, spirals, V0s, delta rays and a flash. */
  release(hash: number): void;
  /** Short, thick, straight, warm track with a Bragg peak. */
  alpha(hash: number): void;
  /** Thin curl that spirals tighter as it loses energy. */
  electron(hash: number, gain: number): void;
  /** Faint grey stub. */
  cancelled(hash: number): void;
  /** Tiny curly worm. */
  speck(hash: number, gain: number): void;
  /** Electromagnetic shower: cascading pair-conversion forks. */
  shower(hash: number, strength: number): void;
  /** Medium pion track with delta rays. */
  push(hash: number): void;
  /** Pion, muon, electron: a track that kinks at each decay. */
  decayChain(hash: number): void;
  /** An invisible neutral that decays into an opposite-charge pair. */
  vee(hash: number, scale: number): void;
  /** Short stopping proton; `length` is a fraction of the chamber's short side. */
  proton(hash: number, length: number, energy: number): void;
  /** Through-going track crossing the whole chamber. */
  muon(hash: number): void;
  /** Track that forks into two or three. */
  fork(hash: number): void;
  /** Background radiation: a tiny speck anywhere, from no repository. */
  ambientSpeck(): void;
  /** Background radiation: a faint cosmic ray crossing the chamber anywhere, from no repository. */
  cosmicRay(): void;
}

export interface IChamberPhysics extends IChamberSpecies {
  /** Sets the simulation size in pixels; tracks in flight keep their relative positions. */
  resize(width: number, height: number): void;
  /** Moves every track and records the droplets it condenses this frame into `drops`. */
  update(seconds: number): void;
  /** Droplets of the last update, `DROP_FLOATS` floats each: x, y, sigma, energy, r, g, b, freshness. */
  readonly drops: Float32Array;
  dropCount(): number;
  activeCount(): number;
}

type Rgb = readonly [number, number, number];
type RgbBuffer = [number, number, number];

/** A track about to launch; `launch` copies it into the pool. */
interface ITrackSpec {
  x: number;
  y: number;
  heading: number;
  /** Curvature at full momentum (radians per pixel), signed by charge. */
  curvature: number;
  /** Range in pixels. */
  range: number;
  speed: number;
  /** Mean droplet spacing in pixels. */
  spacing: number;
  size: number;
  /** Sideways spread of the droplets; 0 for a thin track. */
  width: number;
  energy: number;
  red: number;
  green: number;
  blue: number;
  /** Multiple scattering per square-root pixel. */
  scatter: number;
  /** Seconds before the track starts. */
  delay: number;
  /** Delta rays per pixel. */
  delta: number;
  /** Bragg peak strength: droplets thicken and brighten near the end. */
  bragg: number;
  /** How strongly curvature grows as momentum falls. */
  curl: number;
  /** Momentum floor, so curls stop tightening. */
  minMomentum: number;
  freshness: number;
  /** Bremsstrahlung photons per pixel. */
  radiate: number;
  /** Shower energy, or a V0's scale. */
  budget: number;
  radiationsLeft: number;
  ending: number;
  generation: number;
  isInvisible: boolean;
  charge: number;
}

const TAU = Math.PI * 2;

const END_NONE = 0;
/** A pion stops and decays into a short muon. */
const END_MUON = 1;
/** A muon stops and decays into a long curly electron. */
const END_ELECTRON = 2;
const END_FORK = 3;
/** A photon converts into an electron-positron pair. */
const END_CONVERT = 4;
/** A neutral decays into an opposite-charge pair. */
const END_V0 = 5;

// Palette (linear light).
const COLD: Rgb = [0.78, 0.88, 1.0];
const WARM: Rgb = [1.0, 0.6, 0.36];
const GREY: Rgb = [0.55, 0.58, 0.66];
const RELEASE_TINTS: readonly Rgb[] = [
  [1.0, 0.8, 0.5],
  [0.5, 0.95, 0.92],
  [1.0, 0.56, 0.76],
  [0.72, 0.68, 1.0],
];
/** Positive charge leans cyan, negative lavender. */
const POSITIVE: Rgb = [0.66, 0.92, 1.0];
const NEGATIVE: Rgb = [0.9, 0.84, 1.0];

/** A repository's stable value in [0, 1) for one purpose (`salt`): position, charge, tint or heading. */
function hashFloat(hash: number, salt: number): number {
  let value = (hash ^ Math.imul(salt + 1, 0x9e3779b1)) >>> 0;
  value = Math.imul(value ^ (value >>> 16), 0x85ebca6b);
  value = Math.imul(value ^ (value >>> 13), 0xc2b2ae35);
  value ^= value >>> 16;
  return (value >>> 0) / 4294967296;
}

const chargeOf = (hash: number) => (hashFloat(hash, 3) < 0.5 ? -1 : 1);
const homeHeading = (hash: number) => hashFloat(hash, 5) * TAU;

/**
 * The cloud chamber's particle tracks: a fixed pool of tracks stored as parallel typed arrays, launched by species
 * and integrated each frame into droplets. Lengths scale with the simulation's short side, so the chamber reads the
 * same at phone and desktop sizes. Positions come from the repository hash, so a repository keeps its spot.
 */
export function createChamberPhysics(random: typeof Math.random, flashes: IChamberFlashes): IChamberPhysics {
  const between = (low: number, high: number) => low + random() * (high - low);
  const gauss = () => (random() + random() + random() + random() - 2) * 1.732;
  const exponential = () => -Math.log(1 - random());

  let simWidth = 800;
  let simHeight = 800;
  /** The short side: lengths are fractions of it. */
  let unit = 800;
  /** Droplet size and spacing. */
  let pixelScale = 1;
  let speedScale = 1;

  // ------------------------------------------------------------------ track pool (struct of arrays)
  const floats = () => new Float32Array(MAX_TRACKS);
  const posX = floats();
  const posY = floats();
  const heading = floats();
  const curvature = floats();
  const travelled = floats();
  const range = floats();
  const speed = floats();
  const spacing = floats();
  const size = floats();
  const width = floats();
  const energy = floats();
  const red = floats();
  const green = floats();
  const blue = floats();
  const scatter = floats();
  const carry = floats();
  const delay = floats();
  const delta = floats();
  const bragg = floats();
  const curl = floats();
  const minMomentum = floats();
  const freshness = floats();
  const radiate = floats();
  const budget = floats();
  const radiationsLeft = new Uint8Array(MAX_TRACKS);
  const ending = new Uint8Array(MAX_TRACKS);
  const generation = new Uint8Array(MAX_TRACKS);
  const invisible = new Uint8Array(MAX_TRACKS);
  const charges = new Int8Array(MAX_TRACKS);
  const freeList = new Int32Array(MAX_TRACKS);
  const active = new Int32Array(MAX_TRACKS);
  let freeTop = MAX_TRACKS;
  let activeCount = 0;
  for (let index = 0; index < MAX_TRACKS; index++) freeList[index] = MAX_TRACKS - 1 - index;

  const drops = new Float32Array(MAX_DROPS * DROP_FLOATS);
  let dropCount = 0;
  const dropGain = 1.4;

  const S: ITrackSpec = {
    x: 0,
    y: 0,
    heading: 0,
    curvature: 0,
    range: 100,
    speed: 600,
    spacing: 1.5,
    size: 0.6,
    width: 0,
    energy: 0.4,
    red: COLD[0],
    green: COLD[1],
    blue: COLD[2],
    scatter: 0,
    delay: 0,
    delta: 0,
    bragg: 0,
    curl: 0,
    minMomentum: 0.2,
    freshness: 1,
    radiate: 0,
    budget: 0,
    radiationsLeft: 0,
    ending: END_NONE,
    generation: 0,
    isInvisible: false,
    charge: 1,
  };

  /** Resets the shared spec to a plain track at (`x`, `y`) heading `angle`. */
  function spec(x: number, y: number, angle: number): ITrackSpec {
    S.x = x;
    S.y = y;
    S.heading = angle;
    S.curvature = 0;
    S.range = 100;
    S.speed = 600 * speedScale;
    S.spacing = 1.5 * pixelScale;
    S.size = 0.6 * pixelScale;
    S.width = 0;
    S.energy = 0.4;
    S.red = COLD[0];
    S.green = COLD[1];
    S.blue = COLD[2];
    S.scatter = 0;
    S.delay = 0;
    S.delta = 0;
    S.bragg = 0;
    S.curl = 0;
    S.minMomentum = 0.2;
    S.freshness = 1;
    S.radiate = 0;
    S.budget = 0;
    S.radiationsLeft = 0;
    S.ending = END_NONE;
    S.generation = 0;
    S.isInvisible = false;
    S.charge = 1;
    return S;
  }

  function color(rgb: Rgb, boost = 1): void {
    S.red = rgb[0] * boost;
    S.green = rgb[1] * boost;
    S.blue = rgb[2] * boost;
  }

  function launch(): void {
    if (freeTop === 0) return;
    const slot = freeList[--freeTop];
    posX[slot] = S.x;
    posY[slot] = S.y;
    heading[slot] = S.heading;
    curvature[slot] = S.curvature;
    travelled[slot] = 0;
    range[slot] = Math.max(1, S.range);
    speed[slot] = S.speed;
    spacing[slot] = Math.max(0.12, S.spacing);
    size[slot] = S.size;
    width[slot] = S.width;
    energy[slot] = S.energy;
    red[slot] = S.red;
    green[slot] = S.green;
    blue[slot] = S.blue;
    scatter[slot] = S.scatter;
    carry[slot] = random() * S.spacing;
    delay[slot] = S.delay;
    delta[slot] = S.delta;
    bragg[slot] = S.bragg;
    curl[slot] = S.curl;
    minMomentum[slot] = S.minMomentum;
    freshness[slot] = S.freshness;
    radiate[slot] = S.radiate;
    budget[slot] = S.budget;
    radiationsLeft[slot] = S.radiationsLeft;
    ending[slot] = S.ending;
    generation[slot] = S.generation;
    invisible[slot] = S.isInvisible ? 1 : 0;
    charges[slot] = S.charge;
    active[activeCount++] = slot;
  }

  const freeFraction = () => freeTop / MAX_TRACKS;

  // Scratch colours, so the per-frame loop allocates nothing; every consumer copies them at once.
  const tint: RgbBuffer = [0, 0, 0];
  const trackColor: RgbBuffer = [0, 0, 0];
  const endColor: RgbBuffer = [0, 0, 0];
  /** The repository's colour: cold white leaning cyan or lavender by its charge. */
  function repoTint(hash: number): Rgb {
    const amount = 0.35 + 0.65 * hashFloat(hash, 4);
    const target = chargeOf(hash) > 0 ? POSITIVE : NEGATIVE;
    for (let channel = 0; channel < 3; channel++)
      tint[channel] = COLD[channel] + (target[channel] - COLD[channel]) * amount;
    return tint;
  }

  /** The repository's spot in the chamber, jittered by `jitter` short sides. */
  function repoPoint(hash: number, jitter: number): void {
    S.x = simWidth * (0.06 + 0.88 * hashFloat(hash, 1)) + gauss() * jitter * unit;
    S.y = simHeight * (0.06 + 0.88 * hashFloat(hash, 2)) + gauss() * jitter * unit;
  }

  /** Starts a spec at the repository's spot. */
  function at(hash: number, jitter: number, angle: number): ITrackSpec {
    repoPoint(hash, jitter);
    return spec(S.x, S.y, angle);
  }

  function rayExit(x: number, y: number, dx: number, dy: number): number {
    let distance = Infinity;
    if (dx > 1e-6) distance = Math.min(distance, (simWidth - x) / dx);
    if (dx < -1e-6) distance = Math.min(distance, -x / dx);
    if (dy > 1e-6) distance = Math.min(distance, (simHeight - y) / dy);
    if (dy < -1e-6) distance = Math.min(distance, -y / dy);
    return Math.max(0, Math.min(distance, 4 * unit));
  }

  function flash(x: number, y: number, radius: number, peak: number, decay: number): void {
    flashes.add(x / simWidth, y / simHeight, radius, peak, decay);
  }

  // ------------------------------------------------------------------ species
  function deltaRay(x: number, y: number, angle: number, strength: number, rgb: Rgb): void {
    if (freeFraction() < 0.15) return;
    const side = random() < 0.5 ? -1 : 1;
    spec(x, y, angle + side * between(0.9, 1.7));
    // Knock-on electrons all curl the same way in the field.
    S.curvature = -1 / (between(6, 18) * pixelScale);
    S.range = between(10, 42) * pixelScale;
    S.curl = 1;
    S.minMomentum = 0.15;
    S.scatter = 0.09;
    S.spacing = 1.25 * pixelScale;
    S.size = 0.5 * pixelScale;
    S.energy = strength * 0.75;
    S.speed = 240 * speedScale;
    color(rgb);
    launch();
  }

  function ambientSpeck(): void {
    spec(between(0, simWidth), between(0, simHeight), random() * TAU);
    S.curvature = (random() < 0.5 ? -1 : 1) / (between(4, 10) * pixelScale);
    S.range = between(5, 16) * pixelScale;
    S.curl = 1;
    S.minMomentum = 0.25;
    S.scatter = 0.12;
    S.spacing = 1.3 * pixelScale;
    S.size = 0.5 * pixelScale;
    S.energy = 0.16;
    S.speed = 120 * speedScale;
    launch();
  }

  function cosmicRay(): void {
    const x = between(0, simWidth);
    const y = between(0, simHeight);
    const angle = random() * TAU;
    const dx = Math.cos(angle);
    const dy = Math.sin(angle);
    const back = rayExit(x, y, -dx, -dy);
    const forward = rayExit(x, y, dx, dy);
    spec(x - dx * (back + 8), y - dy * (back + 8), angle);
    S.curvature = (random() < 0.5 ? -1 : 1) / (between(4, 9) * unit);
    S.range = back + forward + 24;
    S.minMomentum = 1;
    S.scatter = 0.0015;
    S.spacing = 1.8 * pixelScale;
    S.size = 0.58 * pixelScale;
    S.energy = 0.34;
    S.speed = 2400 * speedScale;
    S.delta = 0.5 / (0.2 * unit);
    launch();
  }

  function speck(hash: number, gain: number): void {
    at(hash, 0.05, random() * TAU);
    S.curvature = chargeOf(hash) / (between(4, 11) * pixelScale);
    S.range = between(6, 22) * pixelScale;
    S.curl = 1;
    S.minMomentum = 0.25;
    S.scatter = 0.12;
    S.spacing = 1.3 * pixelScale;
    S.size = 0.5 * pixelScale;
    S.energy = 0.26 * gain;
    S.speed = 140 * speedScale;
    color(repoTint(hash));
    launch();
  }

  function electron(hash: number, gain: number): void {
    at(hash, 0.04, random() * TAU);
    S.charge = chargeOf(hash);
    S.curvature = S.charge / (between(0.05, 0.15) * unit);
    S.range = between(0.07, 0.24) * unit;
    S.curl = 1;
    S.minMomentum = 0.08;
    S.scatter = 0.05;
    S.spacing = 2.2 * pixelScale;
    S.bragg = 0.35;
    S.size = 0.55 * pixelScale;
    S.energy = 0.38 * gain;
    S.speed = 300 * speedScale;
    color(repoTint(hash));
    launch();
  }

  function cancelled(hash: number): void {
    at(hash, 0.04, random() * TAU);
    S.range = between(0.015, 0.035) * unit;
    S.spacing = 1.1 * pixelScale;
    S.size = 0.55 * pixelScale;
    S.energy = 0.2;
    S.speed = 160 * speedScale;
    S.bragg = 0.6;
    color(GREY);
    launch();
  }

  function alpha(hash: number): void {
    at(hash, 0.012, random() * TAU);
    S.curvature = chargeOf(hash) / (between(4, 9) * unit);
    S.range = between(0.032, 0.06) * unit;
    S.bragg = 1;
    S.minMomentum = 0.25;
    S.scatter = 0.003;
    S.spacing = 0.2 * pixelScale;
    S.width = 1.4 * pixelScale;
    S.size = 1.05 * pixelScale;
    S.energy = 0.26;
    S.speed = 220 * speedScale;
    S.delta = 0.5 / (0.05 * unit);
    color(WARM);
    launch();
  }

  function push(hash: number): void {
    at(hash, 0.02, homeHeading(hash) + gauss() * 0.35);
    S.charge = chargeOf(hash);
    S.curvature = S.charge / (between(0.45, 1.4) * unit);
    S.range = between(0.28, 0.55) * unit;
    S.curl = 0.8;
    S.minMomentum = 0.3;
    S.scatter = 0.01;
    S.spacing = 1.5 * pixelScale;
    S.size = 0.65 * pixelScale;
    S.energy = 0.5;
    S.speed = 1000 * speedScale;
    S.delta = 1 / (0.16 * unit);
    color(repoTint(hash), 1.05);
    launch();
  }

  function proton(hash: number, length: number, strength: number): void {
    at(hash, 0.03, homeHeading(hash) + gauss() * 0.6);
    S.curvature = chargeOf(hash) / (between(1.5, 4) * unit);
    S.range = length * unit;
    S.bragg = 0.9;
    S.minMomentum = 0.2;
    S.scatter = 0.006;
    S.spacing = 0.85 * pixelScale;
    S.size = 0.68 * pixelScale;
    S.energy = strength;
    S.speed = 520 * speedScale;
    S.delta = 1 / (0.12 * unit);
    color(repoTint(hash));
    launch();
  }

  function muon(hash: number): void {
    repoPoint(hash, 0.03);
    const angle = hashFloat(hash, 6) * TAU + gauss() * 0.12;
    const dx = Math.cos(angle);
    const dy = Math.sin(angle);
    const back = rayExit(S.x, S.y, -dx, -dy);
    const forward = rayExit(S.x, S.y, dx, dy);
    spec(S.x - dx * (back + 8), S.y - dy * (back + 8), angle);
    S.curvature = chargeOf(hash) / (between(4, 9) * unit);
    S.range = back + forward + 24;
    S.minMomentum = 1;
    S.scatter = 0.0015;
    S.spacing = 2.8 * pixelScale;
    S.size = 0.62 * pixelScale;
    S.energy = 0.6;
    S.speed = 2400 * speedScale;
    S.delta = 1 / (0.2 * unit);
    color(repoTint(hash), 1.1);
    launch();
  }

  function decayChain(hash: number): void {
    at(hash, 0.02, homeHeading(hash) + gauss() * 0.4);
    S.charge = chargeOf(hash);
    S.curvature = S.charge / (between(0.8, 2) * unit);
    S.range = between(0.28, 0.45) * unit;
    S.curl = 0.3;
    S.bragg = 0.7;
    S.minMomentum = 0.2;
    S.scatter = 0.006;
    S.spacing = 1.2 * pixelScale;
    S.size = 0.7 * pixelScale;
    S.energy = 0.58;
    S.speed = 900 * speedScale;
    S.delta = 1 / (0.2 * unit);
    S.ending = END_MUON;
    color(repoTint(hash), 1.15);
    launch();
  }

  function vee(hash: number, scale: number): void {
    at(hash, 0.03, homeHeading(hash) + gauss() * 0.5);
    S.isInvisible = true;
    S.range = between(0.03, 0.1) * unit;
    S.speed = 1200 * speedScale;
    S.budget = scale;
    S.ending = END_V0;
    color(repoTint(hash), 1.05);
    launch();
  }

  function fork(hash: number): void {
    at(hash, 0.03, homeHeading(hash) + gauss() * 0.4);
    S.charge = chargeOf(hash);
    S.curvature = S.charge / (between(0.8, 2) * unit);
    S.range = between(0.1, 0.18) * unit;
    S.spacing = 1.3 * pixelScale;
    S.size = 0.68 * pixelScale;
    S.energy = 0.55;
    S.speed = 900 * speedScale;
    S.ending = END_FORK;
    color(repoTint(hash), 1.1);
    launch();
  }

  function showerTrack(
    x: number,
    y: number,
    angle: number,
    showerEnergy: number,
    charge: number,
    depth: number,
    rgb: Rgb,
  ): void {
    spec(x, y, angle);
    S.charge = charge;
    S.budget = showerEnergy;
    S.curvature = charge / ((0.05 + 0.75 * showerEnergy) * unit);
    S.range = (0.06 + 0.42 * showerEnergy) * unit;
    S.curl = 0.9;
    S.minMomentum = 0.12;
    S.scatter = 0.018 / Math.sqrt(Math.max(0.05, showerEnergy));
    S.spacing = 1.6 * pixelScale;
    S.size = 0.58 * pixelScale;
    S.energy = 0.36 + 0.24 * Math.min(1, showerEnergy);
    S.speed = 1000 * speedScale;
    S.radiate = showerEnergy > 0.12 && depth < 3 ? 1 / (0.06 * unit) : 0;
    S.radiationsLeft = depth === 0 ? 4 : depth === 1 ? 2 : 1;
    S.generation = depth;
    color(rgb);
    launch();
  }

  function shower(hash: number, strength: number): void {
    repoPoint(hash, 0.02);
    const showerEnergy = between(0.75, 1.0) * (0.8 + 0.4 * strength);
    const rgb: Rgb = [...repoTint(hash)];
    showerTrack(S.x, S.y, homeHeading(hash) + gauss() * 0.3, showerEnergy, chargeOf(hash), 0, [
      rgb[0] * 1.1,
      rgb[1] * 1.1,
      rgb[2] * 1.1,
    ]);
  }

  function release(hash: number): void {
    repoPoint(hash, 0);
    const vertexX = S.x + (simWidth / 2 - S.x) * 0.45;
    const vertexY = S.y + (simHeight / 2 - S.y) * 0.45;
    flash(vertexX, vertexY, 0.05, 2.4, 0.5);
    const prongs = 16 + Math.floor(random() * 8);
    for (let index = 0; index < prongs; index++) {
      const angle = random() * TAU;
      const charge = random() < 0.5 ? -1 : 1;
      spec(vertexX, vertexY, angle);
      S.charge = charge;
      S.delay = random() * random() * 0.08;
      const isTinted = random() < 0.45;
      color(isTinted ? RELEASE_TINTS[Math.floor(random() * RELEASE_TINTS.length)] : COLD, 1.1);
      if (index < 4) {
        // Stiff, fast prongs that leave the chamber.
        S.curvature = charge / (between(2.5, 7) * unit);
        S.range = 1.5 * unit;
        S.minMomentum = 1;
        S.spacing = 1.2 * pixelScale;
        S.size = 0.72 * pixelScale;
        S.energy = 0.75;
        S.speed = 1700 * speedScale;
        S.delta = 1 / (0.1 * unit);
      } else if (index < 11) {
        S.curvature = charge / (between(0.25, 0.9) * unit);
        S.range = between(0.25, 0.55) * unit;
        S.curl = 0.6;
        S.minMomentum = 0.25;
        S.spacing = 1.3 * pixelScale;
        S.size = 0.68 * pixelScale;
        S.energy = 0.62;
        S.speed = 1200 * speedScale;
        S.delta = 1 / (0.14 * unit);
        const roll = random();
        S.ending = roll < 0.22 ? END_FORK : roll < 0.4 ? END_MUON : END_NONE;
        S.bragg = S.ending === END_MUON ? 0.7 : 0;
      } else if (index < 16) {
        S.curvature = charge / (between(0.05, 0.12) * unit);
        S.range = between(0.2, 0.42) * unit;
        S.curl = 1;
        S.minMomentum = 0.08;
        S.scatter = 0.05;
        S.spacing = 1.8 * pixelScale;
        S.size = 0.58 * pixelScale;
        S.energy = 0.5;
        S.speed = 700 * speedScale;
      } else {
        // Heavy nuclear fragments: stubby and dense.
        S.curvature = charge / (6 * unit);
        S.range = between(0.025, 0.06) * unit;
        S.bragg = 1;
        S.minMomentum = 0.25;
        S.spacing = 0.28 * pixelScale;
        S.width = 0.9 * pixelScale;
        S.size = 0.85 * pixelScale;
        S.energy = 0.3;
        S.speed = 200 * speedScale;
        color(RELEASE_TINTS[0]);
      }
      launch();
    }
    for (let index = 0; index < 2; index++) {
      spec(vertexX, vertexY, random() * TAU);
      S.isInvisible = true;
      S.range = between(0.05, 0.14) * unit;
      S.speed = 1300 * speedScale;
      S.budget = 0.8;
      S.ending = END_V0;
      S.delay = 0.02;
      color(RELEASE_TINTS[1 + index]);
      launch();
    }
  }

  function photon(x: number, y: number, angle: number, photonEnergy: number, depth: number, rgb: Rgb): void {
    if (freeFraction() < 0.1) return;
    spec(x, y, angle + gauss() * 0.12);
    S.isInvisible = true;
    S.range = between(0.02, 0.08) * unit;
    S.speed = 1400 * speedScale;
    S.budget = photonEnergy;
    S.generation = depth;
    S.ending = END_CONVERT;
    color(rgb);
    launch();
  }

  /** What a track leaves behind where it stops: decay products, forks, pair conversions. */
  function finish(slot: number, x: number, y: number, angle: number): void {
    const end = ending[slot];
    if (end === END_NONE) return;
    endColor[0] = red[slot];
    endColor[1] = green[slot];
    endColor[2] = blue[slot];
    const rgb: Rgb = endColor;
    const charge = charges[slot] || 1;
    if (end === END_MUON) {
      flash(x, y, 0.012, 0.45, 0.25);
      spec(x, y, angle + (random() < 0.5 ? -1 : 1) * between(0.7, 2.6));
      S.charge = charge;
      S.curvature = charge / (between(1, 3) * unit);
      // Two-body decay: the muon always has the same range.
      S.range = 0.07 * unit;
      S.bragg = 0.8;
      S.minMomentum = 0.25;
      S.spacing = 0.9 * pixelScale;
      S.size = 0.68 * pixelScale;
      S.energy = 0.55;
      S.speed = 420 * speedScale;
      S.ending = END_ELECTRON;
      color(rgb);
      launch();
    } else if (end === END_ELECTRON) {
      flash(x, y, 0.01, 0.35, 0.25);
      spec(x, y, random() * TAU);
      S.charge = charge;
      S.curvature = charge / (between(0.09, 0.2) * unit);
      S.range = between(0.35, 0.6) * unit;
      S.curl = 1;
      S.minMomentum = 0.08;
      S.scatter = 0.04;
      S.spacing = 2 * pixelScale;
      S.size = 0.58 * pixelScale;
      S.energy = 0.45;
      S.speed = 650 * speedScale;
      color(rgb);
      launch();
    } else if (end === END_FORK) {
      const count = 2 + Math.floor(random() * 2);
      for (let index = 0; index < count; index++) {
        const sign = index % 2 === 0 ? 1 : -1;
        spec(x, y, angle + (index - (count - 1) / 2) * between(0.25, 0.6));
        S.charge = sign;
        S.curvature = sign / (between(0.2, 0.7) * unit);
        S.range = between(0.12, 0.3) * unit;
        S.curl = 0.7;
        S.minMomentum = 0.2;
        S.spacing = 1.4 * pixelScale;
        S.size = 0.62 * pixelScale;
        S.energy = 0.5;
        S.speed = 800 * speedScale;
        S.delta = 1 / (0.2 * unit);
        color(rgb);
        launch();
      }
    } else if (end === END_V0) {
      const scale = budget[slot] || 1;
      const opening = between(0.18, 0.5);
      for (const sign of [-1, 1]) {
        spec(x, y, angle + (sign * opening) / 2);
        S.charge = sign;
        S.curvature = sign / (between(0.22, 0.6) * unit);
        S.range = between(0.16, 0.34) * unit * scale;
        S.curl = 0.7;
        S.minMomentum = 0.25;
        S.spacing = 1.5 * pixelScale;
        S.size = 0.64 * pixelScale;
        S.energy = 0.5;
        S.speed = 900 * speedScale;
        S.delta = 1 / (0.2 * unit);
        color(rgb);
        launch();
      }
    } else {
      const showerEnergy = budget[slot];
      if (showerEnergy < 0.05 || freeFraction() < 0.08) return;
      const split = between(0.25, 0.75);
      const depth = generation[slot];
      showerTrack(x, y, angle + between(0.03, 0.14), showerEnergy * split, 1, depth, rgb);
      showerTrack(x, y, angle - between(0.03, 0.14), showerEnergy * (1 - split), -1, depth, rgb);
    }
  }

  // ------------------------------------------------------------------ integration into droplets
  function drop(x: number, y: number, sigma: number, strength: number, rgb: Rgb, fresh: number): boolean {
    if (dropCount >= MAX_DROPS) return false;
    const offset = dropCount++ * DROP_FLOATS;
    drops[offset] = x;
    drops[offset + 1] = y;
    drops[offset + 2] = Math.max(0.45, sigma);
    drops[offset + 3] = strength * dropGain;
    drops[offset + 4] = rgb[0];
    drops[offset + 5] = rgb[1];
    drops[offset + 6] = rgb[2];
    drops[offset + 7] = fresh;
    return true;
  }

  function update(seconds: number): void {
    dropCount = 0;
    const margin = 40;
    for (let index = 0; index < activeCount;) {
      const slot = active[index];
      if (delay[slot] > 0) {
        delay[slot] -= seconds;
        index++;
        continue;
      }
      let x = posX[slot];
      let y = posY[slot];
      let angle = heading[slot];
      let s = travelled[slot];
      let gap = carry[slot];
      let k0 = curvature[slot];
      let energyBudget = budget[slot];
      const length = range[slot];
      const floor = minMomentum[slot];
      const curling = curl[slot];
      const peak = bragg[slot];
      const scattering = scatter[slot];
      const step = spacing[slot];
      const spread = width[slot];
      const sigma = size[slot];
      const strength = energy[slot];
      const fresh = freshness[slot];
      const isInvisible = invisible[slot] === 1;
      const deltas = delta[slot];
      const radiation = radiate[slot];
      trackColor[0] = red[slot];
      trackColor[1] = green[slot];
      trackColor[2] = blue[slot];
      const rgb: Rgb = trackColor;
      let distance = speed[slot] * seconds;
      let isDone = false;
      let isFinished = false;
      while (distance > 0) {
        const p = Math.max(floor, 1 - s / length);
        const k = curling > 0 ? k0 / Math.pow(p, curling) : k0;
        const ds = Math.min(distance, 1.5, 0.3 / (Math.abs(k) + 1e-6));
        angle += k * ds;
        if (scattering > 0) angle += (scattering * gauss() * Math.sqrt(ds)) / Math.sqrt(p);
        const cos = Math.cos(angle);
        const sin = Math.sin(angle);
        x += cos * ds;
        y += sin * ds;
        s += ds;
        distance -= ds;
        if (!isInvisible) {
          gap -= ds;
          if (gap <= 0) {
            const density = peak > 0 ? Math.pow(p, peak) : 1;
            const boost = 1 + peak * (1 - p) * (1 - p) * 1.5;
            while (gap <= 0) {
              const jitter = spread > 0 ? gauss() * spread : gauss() * 0.25;
              const isDropped = drop(
                x + cos * gap - sin * jitter,
                y + sin * gap + cos * jitter,
                sigma * (0.7 + 0.6 * random()),
                strength * boost * (0.55 + 0.9 * random()),
                rgb,
                fresh,
              );
              gap += Math.max(0.08, step * density * (0.35 + 0.65 * exponential()));
              if (!isDropped) gap = Math.max(gap, step);
            }
          }
          if (deltas > 0 && random() < deltas * ds) deltaRay(x, y, angle, strength, rgb);
          if (radiation > 0 && radiationsLeft[slot] > 0 && energyBudget > 0.12 && random() < radiation * ds) {
            const fraction = between(0.3, 0.55);
            const photonEnergy = energyBudget * fraction;
            energyBudget -= photonEnergy;
            k0 /= 1 - fraction;
            radiationsLeft[slot]--;
            photon(x, y, angle, photonEnergy, generation[slot] + 1, rgb);
          }
        }
        if (s >= length) {
          isDone = true;
          isFinished = true;
          break;
        }
        if (x < -margin || y < -margin || x > simWidth + margin || y > simHeight + margin) {
          isDone = true;
          break;
        }
      }
      if (isDone) {
        if (isFinished) finish(slot, x, y, angle);
        active[index] = active[--activeCount];
        freeList[freeTop++] = slot;
        continue;
      }
      posX[slot] = x;
      posY[slot] = y;
      heading[slot] = angle;
      travelled[slot] = s;
      carry[slot] = gap;
      curvature[slot] = k0;
      budget[slot] = energyBudget;
      index++;
    }
  }

  return {
    freeFraction,
    release,
    alpha,
    electron,
    cancelled,
    speck,
    shower,
    push,
    decayChain,
    vee,
    proton,
    muon,
    fork,
    ambientSpeck,
    cosmicRay,
    resize(nextWidth, nextHeight) {
      const scaleX = nextWidth / simWidth;
      const scaleY = nextHeight / simHeight;
      for (let index = 0; index < activeCount; index++) {
        const slot = active[index];
        posX[slot] *= scaleX;
        posY[slot] *= scaleY;
      }
      simWidth = nextWidth;
      simHeight = nextHeight;
      unit = Math.min(simWidth, simHeight);
      pixelScale = Math.min(1.5, Math.max(0.6, unit / 800));
      speedScale = unit / 800;
    },
    update,
    drops,
    dropCount: () => dropCount,
    activeCount: () => activeCount,
  };
}

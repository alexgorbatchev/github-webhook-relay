import * as THREE from "three";
import {
  BED_RADIUS,
  CRYSTALS,
  DECAY_TIME,
  GLOW_ALARM,
  GLOW_FAIL,
  GLOW_GLEAM,
  GLOW_NONE,
  GLOW_OK,
  GLOW_RELEASE,
  GLOW_SEED,
  GLOW_TARNISH,
  GRACE,
  INSTANCES,
  LEDGE_CANCEL,
  LEDGE_FAIL,
  LEDGE_GLEAM,
  LEDGE_OK,
  LEDGE_QUIET,
  LEDGE_RELEASE,
  LEDGE_SEED,
  LEVELS,
  MAX_AGE,
  OXIDE_FRESH,
  OXIDE_RATE,
  SITE_COUNT,
  SITE_MAX,
  TAU,
} from "./constants";
import type { ICrystalSparkles } from "./createCrystalSparkles";
import type { ICrystalWaves } from "./createCrystalWaves";
import { clamp01, easeOutBack, easeOutCubic, paletteAt, smooth } from "./easing";
import type { ISceneClock } from "../../visuals/types";
import type { ICrystalFocus, ICrystalReleaseLight } from "./types";

/** What the bed does for each kind of event; the intake decides which one an event gets. */
export interface ICrystalReactions {
  /** A release: its cluster blooms with big new hoppers, light and iridescent rings. */
  release(hash: number): void;
  /** A finished CI job: a terrace of `ledge` kind. A failure oxidises it and raises an alarm unless `isLate`. */
  job(hash: number, ledge: number, isLate: boolean): void;
  /** A finished workflow run: a gleam climbs a crystal's staircase, or tarnish crawls down it. */
  run(hash: number, isFailure: boolean, isLate: boolean): void;
  /** Another failed check: one terrace tarnishes. */
  ciFailure(hash: number): void;
  /** Routine CI progress: a terrace's film shimmers. */
  ciProgress(hash: number): void;
  /** Issues, comments, reviews and closed pull requests: a bloom ripples out, nothing grows. */
  conversation(hash: number, strength: number, reach: number, hue: number): void;
  star(hash: number): void;
  push(hash: number): void;
  /** A merge fuses into the cluster: each of its crystals gains a gleaming terrace. */
  merge(hash: number): void;
  openPullRequest(hash: number): void;
  updatePullRequest(hash: number): void;
  fork(hash: number): void;
  createRef(hash: number): void;
  deleteRef(hash: number): void;
  other(hash: number): void;
  /**
   * Ambient growth from no repository, without a glow: a new core where a specimen has lost its tall crystal, a new
   * crystal while the bed is thin, otherwise a terrace on a random crystal.
   */
  ambientGrowth(): void;
  /**
   * How badly the bed needs ambient growth whatever the traffic, from 0 to 1: the larger of the share of specimens
   * without a tall crystal and the shortfall of healthy crystals. Real traffic comes from a handful of repositories,
   * which reach only some of the clusters.
   */
  vacancy(): number;
  /** Quiet-time ripple: a faint iridescent ring from a random cluster. */
  ambientRipple(): void;
  /** Quiet-time shimmer on a random terrace. */
  ambientShimmer(): void;
}

export interface ICrystalBed extends ICrystalReactions {
  /** Instance matrices of the terrace pool, 16 floats each. */
  readonly matrices: Float32Array;
  /** Per terrace: inner ratio, oxide thickness in nm, oxidation and shimmer. */
  readonly shapes: Float32Array;
  /** Per terrace: emissive rgb and occlusion. */
  readonly glows: Float32Array;
  /** Per terrace: magenta fault glow, lustre, roughness and exposed-edge flags. */
  readonly surfaces: Float32Array;
  /** Terrace instances to draw: the pool up to the highest crystal alive. */
  instanceCount(): number;
  readonly releaseLight: ICrystalReleaseLight;
  readonly focus: ICrystalFocus;
  /** Grows, ages and sublimates every crystal by `seconds` at the clock's current time and updates the effects. */
  update(seconds: number): void;
}

export interface ICrystalBedOptions {
  clock: ISceneClock;
  random: typeof Math.random;
  waves: ICrystalWaves;
  sparkles: ICrystalSparkles;
  /** Growth durations scale by this; reduced motion stretches them. */
  growth: number;
  /** Pulse speeds scale by this; reduced motion slows them. */
  motion: number;
}

type Placement = "floor" | "side" | "top";

interface ISite {
  x: number;
  z: number;
  /** Indices of the crystals in this specimen, oldest first. */
  list: number[];
  /** Repository hash to the index of the crystal growing for it. */
  owners: Map<number, number>;
  /** Every crystal of the specimen shares its orientation, so it reads as one intergrown mass. */
  quaternion: THREE.Quaternion;
  /** Shifts the specimen's fresh oxide colour. */
  bias: number;
}

interface ICrystal {
  index: number;
  /** Bumped each time the slot is freed, so children can tell their parent was recycled. */
  generation: number;
  isAlive: boolean;
  site: number;
  owner: number;
  parent: number;
  parentGeneration: number;
  /** Grown out of a wall or rim: it cannot outlive its parent. */
  isAttached: boolean;
  born: number;
  last: number;
  decay: number;
  boost: number;
  tarnish: number;
  levels: number;
  eroded: number;
  x: number;
  y: number;
  z: number;
  unit: number;
  quaternion: THREE.Quaternion;
  matrix: THREE.Matrix4;
  radius0: number;
  radiusNominal: number;
  slope: number;
  heightBase: number;
  wall0: number;
  wallStep: number;
  wallMin: number;
  twist: number;
  driftX: number;
  driftZ: number;
  thick0: number;
  height: number;
  tBorn: Float64Array;
  tDuration: Float32Array;
  tRadius: Float32Array;
  tStart: Float32Array;
  tHeight: Float32Array;
  tX: Float32Array;
  tY: Float32Array;
  tZ: Float32Array;
  tAngle: Float32Array;
  tCos: Float32Array;
  tSin: Float32Array;
  tInner: Float32Array;
  tThick: Float32Array;
  tOxide: Float32Array;
  tShimmer: Float64Array;
  gKind: Uint8Array;
  gAt: Float64Array;
  gDuration: Float32Array;
}

interface INucleation {
  /** The specimen's core: it stands on the floor rather than growing out of another crystal. */
  isCore?: boolean;
  isBig?: boolean;
  /** Recycles the most sublimated crystal when the pool is full, and ignores the cluster's crowding. */
  isForced?: boolean;
  owner?: number;
  levels?: number;
  delay?: number;
  stagger?: number;
  duration?: number;
  /** Kind of every terrace after the seed. */
  ledge?: number;
  /** Kind of the first terrace. */
  seed?: number;
  placement?: Placement;
  hasSparkle?: boolean;
}

/** A shared nucleation with nothing set. */
const PLAIN: INucleation = {};
/** Healthy crystals that ambient growth keeps the bed near: about the prewarmed bed's size. */
const AMBIENT_POPULATION = CRYSTALS * 0.45;
/** Below this sublimation a crystal counts as healthy, and with this many terraces as a specimen's tall core. */
const HEALTHY_DECAY = 0.3;
const CORE_LEVELS = 8;
const Y_AXIS = new THREE.Vector3(0, 1, 0);
const SIDES = [
  new THREE.Vector3(1, 0, 0),
  new THREE.Vector3(-1, 0, 0),
  new THREE.Vector3(0, 0, 1),
  new THREE.Vector3(0, 0, -1),
];
const siteOf = (hash: number) => (Math.imul(hash ^ (hash >>> 16), 0x45d9f3b) >>> 0) % SITE_COUNT;

function createCrystal(index: number): ICrystal {
  return {
    index,
    generation: 0,
    isAlive: false,
    site: -1,
    owner: -1,
    parent: -1,
    parentGeneration: 0,
    isAttached: false,
    born: 0,
    last: 0,
    decay: 0,
    boost: 1,
    tarnish: 0,
    levels: 0,
    eroded: 0,
    x: 0,
    y: 0,
    z: 0,
    unit: 0.2,
    quaternion: new THREE.Quaternion(),
    matrix: new THREE.Matrix4(),
    radius0: 1,
    radiusNominal: 1,
    slope: 0.05,
    heightBase: 0.5,
    wall0: 2,
    wallStep: 0.2,
    wallMin: 0.3,
    twist: 0,
    driftX: 0,
    driftZ: 0,
    thick0: OXIDE_FRESH,
    height: 0,
    tBorn: new Float64Array(LEVELS),
    tDuration: new Float32Array(LEVELS),
    tRadius: new Float32Array(LEVELS),
    tStart: new Float32Array(LEVELS),
    tHeight: new Float32Array(LEVELS),
    tX: new Float32Array(LEVELS),
    tY: new Float32Array(LEVELS),
    tZ: new Float32Array(LEVELS),
    tAngle: new Float32Array(LEVELS),
    tCos: new Float32Array(LEVELS),
    tSin: new Float32Array(LEVELS),
    tInner: new Float32Array(LEVELS),
    tThick: new Float32Array(LEVELS),
    tOxide: new Float32Array(LEVELS),
    tShimmer: new Float64Array(LEVELS),
    gKind: new Uint8Array(LEVELS),
    gAt: new Float64Array(LEVELS),
    gDuration: new Float32Array(LEVELS),
  };
}

function glowOf(ledge: number): number {
  switch (ledge) {
    case LEDGE_FAIL:
      return GLOW_FAIL;
    case LEDGE_OK:
      return GLOW_OK;
    case LEDGE_RELEASE:
      return GLOW_RELEASE;
    case LEDGE_GLEAM:
      return GLOW_GLEAM;
    case LEDGE_SEED:
      return GLOW_SEED;
    default:
      return GLOW_NONE;
  }
}

/**
 * Crystal bed: specimen clusters of bismuth hopper crystals on an obsidian floor. Repositories hash to nucleation
 * sites; CI extrudes terraces, pushes and pull requests nucleate new hoppers, failures tarnish, releases bloom a
 * whole cluster, and old crystals sublimate back into the floor. Crystals live in a fixed pool of `CRYSTALS`, each
 * with `LEVELS` terrace instances; sublimation speeds up as the pool fills, so the bed never fills and never purges.
 */
export function createCrystalBed({ clock, random, waves, sparkles, growth, motion }: ICrystalBedOptions): ICrystalBed {
  const matrices = new Float32Array(INSTANCES * 16);
  const shapes = new Float32Array(INSTANCES * 4);
  const glows = new Float32Array(INSTANCES * 4);
  const surfaces = new Float32Array(INSTANCES * 4);
  let drawn = 0;

  const scratchAxis = new THREE.Vector3();
  const scratchQuaternion = new THREE.Quaternion();
  const scratchVector = new THREE.Vector3();
  const scratchScale = new THREE.Vector3();
  const scratchDirection = new THREE.Vector3();
  const tint = [0, 0, 0];
  const point = [0, 0, 0];
  const lightColour = [0, 0, 0];

  const sites: ISite[] = Array.from({ length: SITE_COUNT }, (_, index) => {
    const angle = index * 2.399963 + 0.9;
    const radius = BED_RADIUS * Math.sqrt((index + 0.3) / SITE_COUNT);
    return {
      x: Math.cos(angle) * radius + (random() - 0.5) * 0.5,
      z: Math.sin(angle) * radius + (random() - 0.5) * 0.5,
      list: [],
      owners: new Map(),
      quaternion: new THREE.Quaternion(),
      bias: (random() - 0.5) * 40,
    };
  });
  const crystals = Array.from({ length: CRYSTALS }, (_, index) => createCrystal(index));
  let aliveCount = 0;
  // Counted on each update: crystals and specimens that are not yet sublimating noticeably.
  let healthyCount = 0;
  const siteHealthy = new Uint16Array(SITE_COUNT);
  const siteHasCore = new Uint8Array(SITE_COUNT);

  const release = { x: 0, z: 0, start: -1e9, hue: 0 };
  let releaseHeat = 0;
  let releaseHeatAt = 0;
  const focusPoint = { x: 0, z: 0, start: -1e9 };
  const releaseLight: ICrystalReleaseLight = { x: 0, z: 0, intensity: 0, red: 1, green: 1, blue: 1 };
  const focus: ICrystalFocus = { x: 0, z: 0, weight: 0 };

  function reorientSite(site: ISite): void {
    // tilt the whole specimen a little, then a random yaw
    scratchAxis.set(random() - 0.5, 0, random() - 0.5).normalize();
    site.quaternion.setFromAxisAngle(scratchAxis, random() * 0.16);
    scratchQuaternion.setFromAxisAngle(Y_AXIS, random() * TAU);
    site.quaternion.multiply(scratchQuaternion);
  }
  for (const site of sites) reorientSite(site);

  // ---- Pools ----

  function zeroCrystalInstances(crystal: ICrystal): void {
    matrices.fill(0, crystal.index * LEVELS * 16, (crystal.index + 1) * LEVELS * 16);
    glows.fill(0, crystal.index * LEVELS * 4, (crystal.index + 1) * LEVELS * 4);
    surfaces.fill(0, crystal.index * LEVELS * 4, (crystal.index + 1) * LEVELS * 4);
  }

  function freeCrystal(crystal: ICrystal): void {
    if (!crystal.isAlive) return;
    crystal.isAlive = false;
    crystal.generation++;
    aliveCount--;
    if (crystal.site >= 0) {
      const site = sites[crystal.site];
      const at = site.list.indexOf(crystal.index);
      if (at >= 0) site.list.splice(at, 1);
      if (crystal.owner !== -1 && site.owners.get(crystal.owner) === crystal.index) site.owners.delete(crystal.owner);
    }
    crystal.site = -1;
    crystal.owner = -1;
    zeroCrystalInstances(crystal);
  }

  function allocateCrystal(isForced: boolean): ICrystal | null {
    for (const crystal of crystals) if (!crystal.isAlive) return crystal;
    let victim: ICrystal | null = null;
    for (const crystal of crystals) if (!victim || crystal.decay > victim.decay) victim = crystal;
    if (!victim || (!isForced && victim.decay < 0.45)) return null;
    freeCrystal(victim);
    return victim;
  }

  // ---- Crystal growth ----

  function computeCrystalMatrix(crystal: ICrystal): void {
    const decay = crystal.decay;
    const shrink = 1 - 0.22 * decay * decay;
    // In the last fifth of its life the remaining stump sinks fully into the floor.
    const finalSink = smooth((decay - 0.78) / 0.22) * (crystal.height + 1) * crystal.unit * 1.4;
    scratchVector.set(crystal.x, crystal.y - decay * decay * 0.45 - finalSink, crystal.z);
    const scale = crystal.unit * shrink;
    scratchScale.set(scale, scale, scale);
    crystal.matrix.compose(scratchVector, crystal.quaternion, scratchScale);
  }

  function worldPoint(crystal: ICrystal, x: number, y: number, z: number, out: number[]): number[] {
    const e = crystal.matrix.elements;
    out[0] = e[0] * x + e[4] * y + e[8] * z + e[12];
    out[1] = e[1] * x + e[5] * y + e[9] * z + e[13];
    out[2] = e[2] * x + e[6] * y + e[10] * z + e[14];
    return out;
  }

  function addTerrace(crystal: ICrystal, ledge: number, bornAt: number, duration: number): number {
    if (crystal.levels >= LEVELS) return -1;
    const k = crystal.levels++;
    let radius: number;
    let height: number;
    let x = 0;
    let z = 0;
    let angle = 0;
    let y: number;
    let wall: number;
    if (k === 0) {
      radius = crystal.radius0;
      height = crystal.heightBase * (1.3 + 0.3 * random());
      y = -height * 0.5;
      wall = crystal.wall0;
    } else {
      const step = crystal.slope * (0.6 + 0.8 * random());
      radius = Math.max(0.8, crystal.radiusNominal + step);
      height = crystal.heightBase * (0.8 + 0.4 * random());
      x = crystal.tX[k - 1] + crystal.driftX * (random() - 0.3);
      z = crystal.tZ[k - 1] + crystal.driftZ * (random() - 0.3);
      angle = crystal.tAngle[k - 1] + crystal.twist;
      y = crystal.tY[k - 1] + crystal.tHeight[k - 1] * 0.996;
      // Walls thin out as the crystal rises, so the hollow is a stepped funnel: the hopper face.
      wall = Math.max(crystal.wallMin, crystal.wall0 - crystal.wallStep * k, Math.abs(step) * 1.35);
    }
    crystal.radiusNominal = radius;
    if (ledge === LEDGE_FAIL) {
      // a failed run leaves a thin oxidised lip jutting out of the staircase
      radius *= 1.1;
      height *= 0.6;
    } else if (ledge === LEDGE_CANCEL) {
      height *= 0.45;
    }
    crystal.tRadius[k] = radius;
    crystal.tStart[k] = k === 0 ? 0.3 : Math.min(1, Math.max(0.55, crystal.tRadius[k - 1] / radius));
    crystal.tHeight[k] = height;
    crystal.tX[k] = x;
    crystal.tY[k] = y;
    crystal.tZ[k] = z;
    crystal.tAngle[k] = angle;
    crystal.tCos[k] = Math.cos(angle);
    crystal.tSin[k] = Math.sin(angle);
    crystal.tInner[k] = Math.min(0.94, Math.max(0, (radius - wall) / radius));
    crystal.tThick[k] = crystal.thick0 + (random() - 0.5) * 22;
    crystal.tOxide[k] = ledge === LEDGE_FAIL ? 1 : ledge === LEDGE_CANCEL ? 0.45 : 0;
    crystal.tShimmer[k] = -1e9;
    crystal.tBorn[k] = bornAt;
    crystal.tDuration[k] = duration * growth;
    crystal.height = y + height;
    const glow = glowOf(ledge);
    crystal.gKind[k] = glow;
    crystal.gAt[k] = bornAt;
    crystal.gDuration[k] = (glow === GLOW_FAIL ? 2.2 : glow === GLOW_RELEASE ? 3.2 : 1.4) * growth;
    crystal.last = Math.max(crystal.last, bornAt + duration * growth);
    return k;
  }

  function pickParent(site: ISite): ICrystal | null {
    let best: ICrystal | null = null;
    let bestScore = -1;
    for (const index of site.list) {
      const crystal = crystals[index];
      if (crystal.levels < 4 || crystal.decay > 0.25) continue;
      const score = crystal.unit * crystal.levels * (0.5 + random());
      if (score > bestScore) {
        bestScore = score;
        best = crystal;
      }
    }
    return best;
  }

  function shapeCrystal(crystal: ICrystal, isBig: boolean): void {
    const form = random();
    if (form < 0.55 || isBig) {
      // hopper: every terrace steps outward and the hollow inside steps down to a small floor
      crystal.slope = 0.16 + 0.16 * random();
      crystal.radius0 = 1.5 + 0.7 * random();
      crystal.wall0 = crystal.radius0 * 0.82;
      crystal.wallStep = 0.1 + 0.06 * random();
      crystal.wallMin = 0.3 + 0.08 * random();
    } else if (form < 0.9) {
      // hopper box: near-straight outer walls stepped in fine lamellae, a stepped funnel inside
      crystal.slope = 0.06 + 0.08 * random();
      crystal.radius0 = 2.3 + 1.0 * random();
      crystal.wall0 = crystal.radius0 * 0.86;
      crystal.wallStep = 0.15 + 0.1 * random();
      crystal.wallMin = 0.26 + 0.1 * random();
    } else {
      // stepped pyramid with a hollow core
      crystal.slope = -(0.18 + 0.12 * random());
      crystal.radius0 = 4.0 + 1.2 * random();
      crystal.wall0 = 1.6;
      crystal.wallStep = 0.06;
      crystal.wallMin = 0.42;
    }
    crystal.heightBase = 0.36 + 0.16 * random();
    crystal.twist = (random() < 0.5 ? -1 : 1) * (0.003 + 0.01 * random());
    crystal.driftX = (random() - 0.5) * 0.14;
    crystal.driftZ = (random() - 0.5) * 0.14;
  }

  /**
   * Places a new crystal in its site's specimen: the first is the core; later ones grow beside it on the floor,
   * sideways out of a wall, or on top of a rim, all aligned with the specimen's axes.
   */
  function placeCrystal(crystal: ICrystal, site: ISite, options: INucleation): void {
    const parent = options.isCore ? null : pickParent(site);
    if (!parent) {
      if (site.list.length <= 1) reorientSite(site);
      crystal.unit = (options.isBig ? 0.2 : 0.165) + 0.04 * random();
      crystal.x = site.x + (random() - 0.5) * 0.4;
      crystal.z = site.z + (random() - 0.5) * 0.4;
      scratchQuaternion.setFromAxisAngle(Y_AXIS, (random() - 0.5) * 0.08);
      crystal.quaternion.copy(site.quaternion).multiply(scratchQuaternion);
      crystal.y = -0.04;
      crystal.parent = -1;
      crystal.isAttached = false;
      return;
    }
    crystal.parent = parent.index;
    crystal.parentGeneration = parent.generation;
    crystal.unit = parent.unit * (options.isBig ? 0.75 + 0.2 * random() : 0.5 + 0.35 * random());
    const roll = random();
    const placement = options.placement ?? (roll < 0.48 ? "floor" : roll < 0.78 ? "side" : "top");
    crystal.isAttached = placement !== "floor";
    const side = SIDES[Math.floor(random() * 4)];
    const across = side.x !== 0 ? SIDES[2] : SIDES[0];
    const top = Math.max(1, parent.levels - 1);
    const childRadius = crystal.radius0 * crystal.unit;
    if (placement === "floor") {
      const level = Math.floor(top * 0.3);
      const reach =
        parent.tRadius[level] * parent.unit * (0.55 + 0.3 * random()) + childRadius * (0.2 + 0.35 * random());
      scratchDirection.copy(side).multiplyScalar(reach);
      scratchDirection.addScaledVector(across, (random() - 0.5) * childRadius * 1.6);
      scratchDirection.applyQuaternion(parent.quaternion);
      crystal.x = parent.x + scratchDirection.x;
      crystal.z = parent.z + scratchDirection.z;
      crystal.y = -0.05;
      scratchQuaternion.setFromAxisAngle(Y_AXIS, Math.floor(random() * 4) * (Math.PI / 2) + (random() - 0.5) * 0.06);
      crystal.quaternion.copy(parent.quaternion).multiply(scratchQuaternion);
    } else if (placement === "side") {
      const level = Math.max(1, Math.floor(top * (0.25 + 0.45 * random())));
      scratchDirection.copy(side).multiplyScalar(parent.tRadius[level] * 0.9);
      scratchDirection.y = parent.tY[level] + parent.tHeight[level] * 0.5;
      scratchDirection.multiplyScalar(parent.unit).applyQuaternion(parent.quaternion);
      crystal.x = parent.x + scratchDirection.x;
      crystal.y = parent.y + scratchDirection.y;
      crystal.z = parent.z + scratchDirection.z;
      // the child's growth axis points out of the parent's wall
      scratchQuaternion.setFromUnitVectors(Y_AXIS, side);
      crystal.quaternion.copy(parent.quaternion).multiply(scratchQuaternion);
      scratchQuaternion.setFromAxisAngle(Y_AXIS, Math.floor(random() * 4) * (Math.PI / 2));
      crystal.quaternion.multiply(scratchQuaternion);
    } else {
      const level = top;
      scratchDirection.copy(side).multiplyScalar(parent.tRadius[level] * (0.35 + 0.45 * random()));
      scratchDirection.addScaledVector(across, (random() - 0.5) * parent.tRadius[level]);
      scratchDirection.y = parent.tY[level] + parent.tHeight[level] * 0.6;
      scratchDirection.multiplyScalar(parent.unit).applyQuaternion(parent.quaternion);
      crystal.x = parent.x + scratchDirection.x;
      crystal.y = parent.y + scratchDirection.y;
      crystal.z = parent.z + scratchDirection.z;
      scratchQuaternion.setFromAxisAngle(Y_AXIS, Math.floor(random() * 4) * (Math.PI / 2) + (random() - 0.5) * 0.05);
      crystal.quaternion.copy(parent.quaternion).multiply(scratchQuaternion);
    }
  }

  function nucleate(siteIndex: number, options: INucleation = PLAIN): ICrystal | null {
    const now = clock.now;
    const site = sites[siteIndex];
    if (site.list.length >= SITE_MAX) {
      boostOldest(site, 4);
      if (site.list.length >= SITE_MAX + 2 && !options.isForced) return null;
    }
    const crystal = allocateCrystal(options.isForced === true);
    if (!crystal) return null;
    crystal.isAlive = true;
    aliveCount++;
    crystal.site = siteIndex;
    crystal.born = now;
    crystal.last = now;
    crystal.decay = 0;
    crystal.boost = 1;
    crystal.tarnish = 0;
    crystal.levels = 0;
    crystal.eroded = 0;
    crystal.owner = options.owner ?? -1;
    if (crystal.owner !== -1) site.owners.set(crystal.owner, crystal.index);
    crystal.thick0 = OXIDE_FRESH + site.bias * 0.3 + (random() - 0.5) * 14;
    shapeCrystal(crystal, options.isBig === true);
    placeCrystal(crystal, site, options);
    site.list.push(crystal.index);
    computeCrystalMatrix(crystal);

    const delay = options.delay ?? 0;
    const stagger = options.stagger ?? 0.22;
    addTerrace(crystal, options.seed ?? LEDGE_SEED, now + delay, 0.7);
    const levels = Math.min(LEVELS, options.levels ?? 3);
    for (let n = 1; n < levels; n++)
      addTerrace(crystal, options.ledge ?? LEDGE_OK, now + delay + 0.25 + (n - 1) * stagger, options.duration ?? 0.9);
    if (options.hasSparkle) {
      // a nucleation spark: during a dependency wave these pepper the whole bed
      worldPoint(crystal, 0, 0, 0, point);
      sparkles.addGlint(point[0], Math.max(0.25, point[1] + 0.3), point[2], 0.9, random(), delay + 0.1, 1.5);
    }
    return crystal;
  }

  function supportsOthers(crystal: ICrystal): boolean {
    for (const index of sites[crystal.site].list) {
      const other = crystals[index];
      if (other.isAttached && other.parent === crystal.index && other.parentGeneration === crystal.generation)
        return true;
    }
    return false;
  }

  /**
   * Pushes a crystal to sublimate to make room: the oldest one nothing else is growing out of, so a specimen thins
   * from its edges instead of losing its core and everything attached to it.
   */
  function boostOldest(site: ISite, boost: number): void {
    let oldest: ICrystal | null = null;
    let fallback: ICrystal | null = null;
    for (const index of site.list) {
      const crystal = crystals[index];
      if (crystal.boost >= boost) continue;
      if (!fallback || crystal.born < fallback.born) fallback = crystal;
      if (!supportsOthers(crystal) && (!oldest || crystal.born < oldest.born)) oldest = crystal;
    }
    const chosen = oldest ?? fallback;
    if (chosen) {
      chosen.boost = boost;
      chosen.last = Math.min(chosen.last, clock.now - GRACE);
    }
  }

  /** The crystal a repository's activity grows, while it can still grow. */
  function ownCrystal(siteIndex: number, hash: number): ICrystal | null {
    const index = sites[siteIndex].owners.get(hash);
    if (index === undefined) return null;
    const crystal = crystals[index];
    if (!crystal.isAlive || crystal.site !== siteIndex || crystal.owner !== hash) return null;
    return crystal.levels < LEVELS && crystal.decay < 0.15 ? crystal : null;
  }

  function growingCrystal(siteIndex: number): ICrystal | null {
    const list = sites[siteIndex].list;
    for (let index = list.length - 1; index >= 0; index--) {
      const crystal = crystals[list[index]];
      if (crystal.levels < LEVELS && crystal.decay < 0.12 && crystal.boost === 1) return crystal;
    }
    return null;
  }

  /**
   * Under heavy traffic the pool fills; new repositories then grow onto the existing hoppers instead of each seeding
   * its own, so the bed keeps a few large specimens rather than churning into chips.
   */
  const isCrowded = () => aliveCount > CRYSTALS * 0.55;

  /** The crystal a repository's activity grows: its own, a new one for it, or a shared one when crowded. */
  function growTarget(siteIndex: number, hash: number, levels: number, isForced: boolean): ICrystal | null {
    const own = ownCrystal(siteIndex, hash);
    if (own) return own;
    const shared = growingCrystal(siteIndex);
    if (shared && isCrowded()) return shared;
    const options: INucleation = { owner: hash, levels, isForced };
    const fresh = sites[siteIndex].list.length < SITE_MAX ? nucleate(siteIndex, options) : null;
    return fresh ?? shared ?? (isForced ? nucleate(siteIndex, options) : null);
  }

  /**
   * A new crystal for the event, or, when the pool is crowded, the same number of terraces grown onto a hopper that
   * is already growing, marked with a spark.
   */
  function seedOrGrow(siteIndex: number, hash: number, terraces: number, options: INucleation): void {
    const shared = isCrowded() ? growingCrystal(siteIndex) : null;
    if (!shared) {
      nucleate(siteIndex, options);
      return;
    }
    for (let n = 0; n < terraces; n++) ledge(siteIndex, hash, LEDGE_OK, false);
    if (options.hasSparkle) {
      rimPoint(shared, point);
      sparkles.addGlint(point[0], point[1], point[2], 0.9, random(), 0.2, 1.5);
    }
  }

  // ---- Event effects ----

  function ledge(siteIndex: number, hash: number, kind: number, isLate: boolean): void {
    const now = clock.now;
    const crystal = growTarget(siteIndex, hash, 3, kind === LEDGE_FAIL);
    if (!crystal) {
      shimmer(siteIndex, -1, 2);
      return;
    }
    const at = Math.max(now, crystal.tBorn[crystal.levels - 1] + 0.2);
    const k = addTerrace(crystal, kind, at, kind === LEDGE_FAIL ? 1.1 : 0.9);
    if (kind !== LEDGE_FAIL || k < 0) return;
    // the cluster flares magenta, a spark marks the failed ledge, the crystal loses lustre
    crystal.tarnish = Math.min(1, crystal.tarnish + 0.3);
    if (isLate) {
      crystal.gKind[k] = GLOW_NONE;
      return;
    }
    alarm(siteIndex, crystal);
    waves.add(crystal.x, crystal.z, 1.3, 4.2, 2.4, 0.6, -1);
    computeCrystalMatrix(crystal);
    rimPoint(crystal, point, k);
    sparkles.addGlint(point[0], point[1], point[2], 0.75, -1, at - now + 0.2, 1.4);
  }

  /** The failing crystal and its neighbours within reach pulse magenta from the top down. */
  function alarm(siteIndex: number, origin: ICrystal): void {
    const now = clock.now;
    for (const index of sites[siteIndex].list) {
      const crystal = crystals[index];
      const dx = crystal.x - origin.x;
      const dz = crystal.z - origin.z;
      if (crystal !== origin && dx * dx + dz * dz > 2.2) continue;
      const delay = crystal === origin ? 0 : 0.1 + random() * 0.25;
      for (let level = 0; level < crystal.levels; level++) {
        if (crystal.tBorn[level] > now) continue;
        crystal.gKind[level] = GLOW_ALARM;
        crystal.gAt[level] = now + delay + (crystal.levels - level) * 0.035;
        crystal.gDuration[level] = 3 * growth;
      }
      crystal.tarnish = Math.min(1, crystal.tarnish + 0.1);
    }
  }

  function shimmer(siteIndex: number, hash: number, count: number): void {
    const own = hash === -1 ? null : ownCrystal(siteIndex, hash);
    const list = sites[siteIndex].list;
    if (!own && list.length === 0) return;
    for (let n = 0; n < count; n++) {
      const crystal = own ?? crystals[list[Math.floor(random() * list.length)]];
      if (crystal.levels === 0) continue;
      crystal.tShimmer[Math.floor(random() * crystal.levels)] = clock.now;
    }
  }

  /** A completed workflow run: a gleam climbs a crystal's staircase, or tarnish crawls down it. */
  function sweep(siteIndex: number, hash: number, kind: number): ICrystal | null {
    const now = clock.now;
    const crystal = ownCrystal(siteIndex, hash) ?? tallest(siteIndex);
    if (!crystal) return null;
    if (kind === GLOW_TARNISH) crystal.tarnish = Math.min(1, crystal.tarnish + 0.5);
    // a green run polishes the crystal back to full lustre
    else crystal.last = Math.max(crystal.last, now);
    for (let k = 0; k < crystal.levels; k++) {
      if (crystal.tBorn[k] > now) continue;
      const order = kind === GLOW_TARNISH ? crystal.levels - 1 - k : k;
      crystal.gKind[k] = kind;
      crystal.gAt[k] = now + order * 0.09 * growth;
      crystal.gDuration[k] = 0.9 * growth;
      if (kind === GLOW_TARNISH && random() < 0.5) crystal.tOxide[k] = Math.max(crystal.tOxide[k], 0.7);
    }
    return crystal;
  }

  function tallest(siteIndex: number): ICrystal | null {
    let best: ICrystal | null = null;
    for (const index of sites[siteIndex].list) {
      const crystal = crystals[index];
      if (
        crystal.levels > 0 &&
        crystal.decay < 0.5 &&
        (!best || crystal.height * crystal.unit + crystal.y > best.height * best.unit + best.y)
      )
        best = crystal;
    }
    return best;
  }

  function rimPoint(crystal: ICrystal, out: number[], level = crystal.levels - 1): number[] {
    const k = Math.max(0, level);
    const radius = crystal.tRadius[k];
    const corner = Math.floor(random() * 4);
    const cx = corner & 1 ? radius : -radius;
    const cz = corner & 2 ? radius : -radius;
    const x = crystal.tX[k] + crystal.tCos[k] * cx + crystal.tSin[k] * cz;
    const z = crystal.tZ[k] - crystal.tSin[k] * cx + crystal.tCos[k] * cz;
    return worldPoint(crystal, x, crystal.tY[k] + crystal.tHeight[k], z, out);
  }

  function bloom(siteIndex: number): void {
    const now = clock.now;
    const site = sites[siteIndex];
    // make room by retiring a few of the oldest outlying crystals; the specimen's core stays
    for (let n = 0; n < 3; n++) boostOldest(site, 3);
    // Releases are rare at normal rates; when they come often, each bloom is smaller so the bed stays balanced.
    const heat = releaseHeat * Math.exp(-(now - releaseHeatAt) / 40);
    releaseHeat = heat + 1;
    releaseHeatAt = now;
    const count = heat < 0.5 ? 4 : heat < 1.5 ? 3 : 2;
    for (let n = 0; n < count; n++) {
      nucleate(siteIndex, {
        isForced: true,
        isBig: heat < 1.5,
        isCore: n === 0,
        placement: n === 0 ? undefined : n % 2 ? "floor" : "side",
        delay: n * 0.3,
        levels: (heat < 1.5 ? 12 : 8) + Math.floor(random() * 3),
        stagger: 0.13,
        duration: 0.8,
        ledge: LEDGE_RELEASE,
      });
    }
    release.x = site.x;
    release.z = site.z;
    release.start = now;
    release.hue = random();
    if (now - focusPoint.start > 45) {
      // the camera leans toward a release, but not again for a while
      focusPoint.x = site.x;
      focusPoint.z = site.z;
      focusPoint.start = now;
    }
    waves.add(site.x, site.z, 1.6, 22, 4.2, 0.9, release.hue);
    waves.add(site.x, site.z, 1.1, 14, 3.0, 0.75, release.hue + 0.35, 1.2);
    waves.add(site.x, site.z, 0.9, 9, 2.2, 0.7, release.hue + 0.7, 2.5);
    for (let n = 0; n < 9; n++) {
      const angle = random() * TAU;
      const distance = random() * 1.3;
      sparkles.addGlint(
        site.x + Math.cos(angle) * distance,
        0.6 + random() * 1.8,
        site.z + Math.sin(angle) * distance,
        1.1 + random() * 0.9,
        random(),
        0.4 + n * 0.32,
        1.8,
      );
    }
    for (let n = 0; n < (heat < 1.5 ? 140 : 60); n++) {
      const angle = random() * TAU;
      const distance = random() * 1.6;
      sparkles.addMote(
        site.x + Math.cos(angle) * distance,
        0.1 + random() * 1.6,
        site.z + Math.sin(angle) * distance,
        0.35 + random() * 0.4,
        random(),
        1.6,
        0.08,
      );
    }
  }

  // ---- Prewarm: an existing bed so the first minute is not empty ----

  for (let siteIndex = 0; siteIndex < SITE_COUNT; siteIndex++) {
    const count = 7 + Math.floor(random() * 4);
    for (let n = 0; n < count; n++) {
      const age = 30 + random() * 260;
      clock.now = -age;
      const crystal = nucleate(siteIndex, {
        isCore: n === 0,
        isBig: n === 0,
        levels: n === 0 ? 11 + Math.floor(random() * 3) : 4 + Math.floor(random() * 8),
      });
      if (!crystal) break;
      for (let k = 0; k < crystal.levels; k++) {
        crystal.tBorn[k] = -age + k * 0.1;
        crystal.gKind[k] = GLOW_NONE;
        if (random() < 0.05) crystal.tOxide[k] = 0.7;
      }
      crystal.last = -age * (0.3 + 0.5 * random());
      crystal.decay = random() * 0.12;
    }
  }
  clock.now = 0;

  // ---- Per-frame update ----

  /** Counts the healthy crystals, overall and per specimen, and which specimens still have a tall core. */
  function census(): void {
    healthyCount = 0;
    siteHealthy.fill(0);
    siteHasCore.fill(0);
    for (const crystal of crystals) {
      if (!crystal.isAlive || crystal.decay >= HEALTHY_DECAY) continue;
      healthyCount++;
      siteHealthy[crystal.site]++;
      if (crystal.levels >= CORE_LEVELS) siteHasCore[crystal.site] = 1;
    }
  }
  census();

  function terraceGlow(crystal: ICrystal, k: number, now: number, out: number[]): number {
    out[0] = 0;
    out[1] = 0;
    out[2] = 0;
    let fault = 0;
    const kind = crystal.gKind[k];
    if (kind === GLOW_NONE) return fault;
    const x = (now - crystal.gAt[k]) / crystal.gDuration[k];
    if (x >= 1) {
      crystal.gKind[k] = GLOW_NONE;
      return fault;
    }
    if (x < 0) return fault;
    const fall = (1 - x) * (1 - x);
    if (kind === GLOW_OK) {
      // teal while extruding, settling into gold
      const blend = smooth(x / 0.55);
      const level = fall * 0.9;
      out[0] = (0.08 + 0.92 * blend) * level;
      out[1] = (0.85 - 0.2 * blend) * level;
      out[2] = (0.75 - 0.55 * blend) * level;
    } else if (kind === GLOW_FAIL) {
      // the fault line flares in slow magenta pulses (under 2 Hz), then cools
      const pulse = 0.5 + 0.5 * Math.cos(x * crystal.gDuration[k] * TAU * 1.6 * motion);
      fault += (1 - x) * pulse * 3.2;
    } else if (kind === GLOW_GLEAM) {
      const level = Math.sin(Math.PI * x) * 0.6;
      out[0] = 1.0 * level;
      out[1] = 0.82 * level;
      out[2] = 0.55 * level;
    } else if (kind === GLOW_RELEASE) {
      // iridescent bloom: each terrace cycles through the oxide colours as it extrudes
      paletteAt(crystal.tThick[k] * 0.004 + x * 0.9, out);
      const level = fall * 1.1;
      out[0] *= level;
      out[1] *= level;
      out[2] *= level;
    } else if (kind === GLOW_SEED) {
      const level = fall * 0.5;
      out[0] = 1.0 * level;
      out[1] = 0.85 * level;
      out[2] = 0.6 * level;
    } else if (kind === GLOW_TARNISH) {
      fault += Math.sin(Math.PI * x) * 2.2;
    } else if (kind === GLOW_ALARM) {
      const pulse = 0.5 + 0.5 * Math.cos(x * crystal.gDuration[k] * TAU * 1.4 * motion);
      fault += smooth(x / 0.06) * (1 - x) * pulse * 2.6;
    }
    return fault;
  }

  function updateCrystals(seconds: number): void {
    const now = clock.now;
    const occupancy = aliveCount / CRYSTALS;
    // Sublimation speeds up only as the crystal pool nears full, so the bed never fills and never purges.
    const pressure = occupancy < 0.6 ? 0.4 + occupancy : 1 + ((occupancy - 0.6) / 0.4) ** 2 * 10;
    let highest = -1;
    for (const crystal of crystals) {
      if (!crystal.isAlive) continue;
      const idle = now - crystal.last;
      const age = now - crystal.born;
      const isSublimating =
        idle > 0 &&
        (idle > GRACE ||
          age > (crystal.parent < 0 ? MAX_AGE * 1.6 : MAX_AGE) ||
          crystal.boost > 1 ||
          (crystal.levels >= LEVELS && idle > 6));
      crystal.decay += seconds * (isSublimating ? 1 / DECAY_TIME : 0) * pressure * crystal.boost;
      // A crystal grown out of another sublimates with it.
      if (crystal.parent >= 0 && crystal.isAttached) {
        const parent = crystals[crystal.parent];
        // its support is gone: dissolve within a few seconds instead of floating
        if (parent.generation !== crystal.parentGeneration)
          crystal.decay = Math.max(crystal.decay, 0.45) + seconds * 0.25;
        else crystal.decay = Math.max(crystal.decay, parent.decay - 0.05);
      }
      if (crystal.decay >= 1) {
        freeCrystal(crystal);
        continue;
      }
      highest = crystal.index;
      computeCrystalMatrix(crystal);
      const e = crystal.matrix.elements;
      const levels = crystal.levels;
      // Sublimation first dulls and thickens the oxide; only in its second half do terraces erode away.
      const erosion = smooth((crystal.decay - 0.42) / 0.55) * levels;
      const erodedNow = Math.floor(erosion);
      if (erodedNow > crystal.eroded) {
        // A terrace has sublimated away: release a few motes from where it stood.
        const k = Math.max(0, levels - erodedNow);
        worldPoint(crystal, crystal.tX[k], crystal.tY[k] + crystal.tHeight[k], crystal.tZ[k], point);
        for (let n = 0; n < 5; n++)
          sparkles.addMote(
            point[0] + (random() - 0.5) * 0.4,
            point[1] + random() * 0.15,
            point[2] + (random() - 0.5) * 0.4,
            0.16,
            0.2 + random() * 0.6,
            0.8,
          );
        crystal.eroded = erodedNow;
      }
      if (crystal.decay > 0.15 && random() < seconds * 0.9 * crystal.decay) {
        rimPoint(crystal, point);
        sparkles.addMote(point[0], point[1], point[2], 0.12, random(), 0.55);
      }
      let grown = 0;
      while (grown < levels && crystal.tBorn[grown] <= now) grown++;
      const top = Math.min(grown, levels - erosion);
      const shade = crystal.slope > 0.15 ? 0.6 : 0.75;
      // Lustre follows activity: growing crystals gleam, dormant ones dull, tarnished and sublimating ones darken.
      const activity = Math.exp(-Math.max(0, now - crystal.last) / 50);
      const lustre = (0.62 + 0.38 * activity) * (1 - 0.5 * crystal.tarnish) * (1 - 0.6 * smooth(crystal.decay / 0.6));
      const roughness = 0.055 + 0.05 * (1 - activity) + 0.16 * crystal.decay + 0.1 * crystal.tarnish;
      for (let k = 0; k < LEVELS; k++) {
        const instance = crystal.index * LEVELS + k;
        const m = instance * 16;
        const s = instance * 4;
        const born = crystal.tBorn[k];
        const visible = k < levels ? clamp01(levels - erosion - k) : 0;
        if (k >= levels || now < born || visible <= 0) {
          if (matrices[m + 15] !== 0) matrices.fill(0, m, m + 16);
          glows[s] = 0;
          glows[s + 1] = 0;
          glows[s + 2] = 0;
          continue;
        }
        const g = Math.min(1, (now - born) / crystal.tDuration[k]);
        const rise = g < 1 ? easeOutBack(g) : 1;
        const spread = crystal.tStart[k] + (1 - crystal.tStart[k]) * easeOutCubic(g);
        const keep = smooth(visible);
        const sx = crystal.tRadius[k] * spread * (0.72 + 0.28 * keep);
        const sy = Math.max(0.0001, crystal.tHeight[k] * rise * keep);
        const cos = crystal.tCos[k];
        const sin = crystal.tSin[k];
        const a0 = cos * sx;
        const a2 = -sin * sx;
        const b0 = sin * sx;
        const b2 = cos * sx;
        const tx = crystal.tX[k];
        const ty = crystal.tY[k];
        const tz = crystal.tZ[k];
        matrices[m] = e[0] * a0 + e[8] * a2;
        matrices[m + 1] = e[1] * a0 + e[9] * a2;
        matrices[m + 2] = e[2] * a0 + e[10] * a2;
        matrices[m + 3] = 0;
        matrices[m + 4] = e[4] * sy;
        matrices[m + 5] = e[5] * sy;
        matrices[m + 6] = e[6] * sy;
        matrices[m + 7] = 0;
        matrices[m + 8] = e[0] * b0 + e[8] * b2;
        matrices[m + 9] = e[1] * b0 + e[9] * b2;
        matrices[m + 10] = e[2] * b0 + e[10] * b2;
        matrices[m + 11] = 0;
        matrices[m + 12] = e[0] * tx + e[4] * ty + e[8] * tz + e[12];
        matrices[m + 13] = e[1] * tx + e[5] * ty + e[9] * tz + e[13];
        matrices[m + 14] = e[2] * tx + e[6] * ty + e[10] * tz + e[14];
        matrices[m + 15] = 1;

        shapes[s] = crystal.tInner[k];
        // The oxide film thickens with age, so a terrace's colour creeps along the interference sequence.
        shapes[s + 1] = Math.min(640, crystal.tThick[k] + (now - born) * OXIDE_RATE + crystal.decay * 160);
        shapes[s + 2] = crystal.tOxide[k];
        const shimmerAge = now - crystal.tShimmer[k];
        shapes[s + 3] = shimmerAge < 1.5 ? Math.exp(-shimmerAge * 3.2) : 0;

        let fault = terraceGlow(crystal, k, now, tint);
        const oxide = crystal.tOxide[k];
        // oxidised ledges keep a smouldering fault line long after the failure flash
        if (oxide > 0) fault += (0.22 + 0.9 * Math.exp(-(now - born) / 25)) * oxide;
        glows[s] = tint[0];
        glows[s + 1] = tint[1];
        glows[s + 2] = tint[2];
        glows[s + 3] = 1 - shade * smooth((top - 1 - k) / 5);
        surfaces[s] = fault;
        surfaces[s + 1] = lustre;
        surfaces[s + 2] = roughness;
        // Which outer edges are exposed: the top unless a terrace at least as wide sits on it, the bottom when this
        // terrace overhangs the one below.
        const above = k + 1;
        const isCovered =
          above < levels &&
          crystal.tBorn[above] <= now &&
          above < levels - erosion - 0.5 &&
          crystal.tRadius[above] >= crystal.tRadius[k] - 0.05;
        const isOverhang = k > 0 && crystal.tRadius[k] > crystal.tRadius[k - 1] + 0.06;
        surfaces[s + 3] = (isCovered ? 0 : 1) + (isOverhang ? 2 : 0);
      }
    }
    drawn = (highest + 1) * LEVELS;
    census();
  }

  function updateRelease(): void {
    const age = clock.now - release.start;
    const intensity = age >= 0 && age < 12 ? smooth(age / 0.9) * Math.exp(-Math.max(0, age - 1.6) / 2.6) : 0;
    paletteAt(release.hue + age * 0.08, lightColour);
    const white = 0.3;
    releaseLight.x = release.x;
    releaseLight.z = release.z;
    releaseLight.intensity = intensity;
    releaseLight.red = white + (1 - white) * lightColour[0];
    releaseLight.green = white + (1 - white) * lightColour[1];
    releaseLight.blue = white + (1 - white) * lightColour[2];
  }

  function updateFocus(): void {
    const focusAge = clock.now - focusPoint.start;
    focus.x = focusPoint.x;
    focus.z = focusPoint.z;
    focus.weight = focusAge < 0 ? 0 : smooth(focusAge / 3.5) * (1 - smooth((focusAge - 13) / 6)) * 0.35;
  }

  return {
    matrices,
    shapes,
    glows,
    surfaces,
    instanceCount: () => drawn,
    releaseLight,
    focus,
    update(seconds) {
      updateCrystals(seconds);
      waves.update();
      sparkles.update(seconds);
      updateRelease();
      updateFocus();
    },
    release(hash) {
      bloom(siteOf(hash));
    },
    job(hash, kind, isLate) {
      ledge(siteOf(hash), hash, kind, isLate);
    },
    run(hash, isFailure, isLate) {
      const crystal = sweep(siteOf(hash), hash, isFailure ? GLOW_TARNISH : GLOW_GLEAM);
      if (crystal && isFailure && !isLate) waves.add(crystal.x, crystal.z, 0.9, 3, 2, 0.5, -1);
    },
    ciFailure(hash) {
      const crystal = ownCrystal(siteOf(hash), hash) ?? tallest(siteOf(hash));
      if (!crystal || crystal.levels === 0) return;
      const k = Math.floor(random() * crystal.levels);
      crystal.tOxide[k] = Math.max(crystal.tOxide[k], 0.7);
      crystal.tarnish = Math.min(1, crystal.tarnish + 0.15);
      crystal.gKind[k] = GLOW_TARNISH;
      crystal.gAt[k] = clock.now;
      crystal.gDuration[k] = 0.9 * growth;
    },
    ciProgress(hash) {
      shimmer(siteOf(hash), hash, 1);
    },
    conversation(hash, strength, reach, hue) {
      const siteIndex = siteOf(hash);
      const site = sites[siteIndex];
      shimmer(siteIndex, hash, 3);
      waves.add(site.x, site.z, strength, reach, 2.6, 0.8, hue);
    },
    star(hash) {
      const siteIndex = siteOf(hash);
      const site = sites[siteIndex];
      const crystal = tallest(siteIndex);
      if (crystal) {
        rimPoint(crystal, point);
        sparkles.addGlint(point[0], point[1], point[2], 1.3, 0.55 + random() * 0.3);
      }
      waves.add(site.x, site.z, 0.8, 4.5, 3.2, 0.9, 0.55);
    },
    push(hash) {
      const siteIndex = siteOf(hash);
      const site = sites[siteIndex];
      const crystal = ownCrystal(siteIndex, hash) ?? (isCrowded() ? growingCrystal(siteIndex) : null);
      if (crystal && crystal.levels < LEVELS - 2) {
        ledge(siteIndex, hash, LEDGE_OK, false);
        ledge(siteIndex, hash, LEDGE_OK, false);
      } else nucleate(siteIndex, { owner: hash, levels: 5 + Math.floor(random() * 3) });
      waves.add(site.x, site.z, 0.85, 5, 3, 0.9, 0.05);
    },
    merge(hash) {
      const now = clock.now;
      const siteIndex = siteOf(hash);
      const site = sites[siteIndex];
      for (const index of site.list.slice()) {
        const crystal = crystals[index];
        if (crystal.levels < LEVELS && crystal.decay < 0.3) addTerrace(crystal, LEDGE_GLEAM, now + random() * 0.4, 0.9);
      }
      waves.add(site.x, site.z, 1.25, 8, 3.6, 1.2, 0.0);
      const crystal = tallest(siteIndex);
      if (crystal) {
        rimPoint(crystal, point);
        sparkles.addGlint(point[0], point[1], point[2], 1.0, 0.1, 0.3);
      }
    },
    openPullRequest(hash) {
      const siteIndex = siteOf(hash);
      const site = sites[siteIndex];
      seedOrGrow(siteIndex, hash, 3, { owner: hash, levels: 6 + Math.floor(random() * 3), hasSparkle: true });
      waves.add(site.x, site.z, 1.0, 6, 3.2, 1, 0.3);
    },
    updatePullRequest(hash) {
      const siteIndex = siteOf(hash);
      const site = sites[siteIndex];
      ledge(siteIndex, hash, LEDGE_OK, false);
      waves.add(site.x, site.z, 0.6, 3.5, 2.8, 0.8, 0.3);
    },
    fork(hash) {
      const siteIndex = siteOf(hash);
      const site = sites[siteIndex];
      seedOrGrow(siteIndex, hash, 2, { owner: hash, levels: 5, placement: "side" });
      waves.add(site.x, site.z, 0.9, 5, 3, 1, 0.62);
    },
    createRef(hash) {
      const siteIndex = siteOf(hash);
      const site = sites[siteIndex];
      seedOrGrow(siteIndex, hash, 1, { owner: hash, levels: 3, placement: "top" });
      waves.add(site.x, site.z, 0.5, 3, 2.6, 0.7, 0.85);
    },
    deleteRef(hash) {
      const site = sites[siteOf(hash)];
      boostOldest(site, 4);
      waves.add(site.x, site.z, 0.35, 2.5, 2.4, 0.7, 0.2);
    },
    other(hash) {
      const siteIndex = siteOf(hash);
      const site = sites[siteIndex];
      shimmer(siteIndex, hash, 3);
      waves.add(site.x, site.z, 0.5, 3.5, 2.6, 0.8, 0.5);
    },
    ambientGrowth() {
      const quiet: INucleation = { ledge: LEDGE_QUIET, seed: LEDGE_QUIET, stagger: 0.45, duration: 1.3 };
      const start = Math.floor(random() * SITE_COUNT);
      let emptiest = start;
      for (let n = 0; n < SITE_COUNT; n++) {
        const siteIndex = (start + n) % SITE_COUNT;
        if (!siteHasCore[siteIndex]) {
          // The specimen has lost its tall core: a new one rises slowly in its place.
          nucleate(siteIndex, { ...quiet, isCore: true, isBig: true, levels: 10 + Math.floor(random() * 4) });
          siteHasCore[siteIndex] = 1;
          return;
        }
        if (siteHealthy[siteIndex] < siteHealthy[emptiest]) emptiest = siteIndex;
      }
      if (healthyCount < AMBIENT_POPULATION && sites[emptiest].list.length < SITE_MAX - 2) {
        nucleate(emptiest, { ...quiet, levels: 5 + Math.floor(random() * 4) });
        healthyCount++;
        siteHealthy[emptiest]++;
        return;
      }
      // Otherwise one of a specimen's crystals grows a terrace, which keeps it lustrous a while longer.
      const list = sites[start].list;
      const crystal = crystals[list[Math.floor(random() * list.length)]];
      if (crystal.levels < LEVELS && crystal.decay < 0.12)
        addTerrace(crystal, LEDGE_QUIET, Math.max(clock.now, crystal.tBorn[crystal.levels - 1] + 0.2), 1.3);
    },
    vacancy() {
      let bare = 0;
      for (let siteIndex = 0; siteIndex < SITE_COUNT; siteIndex++) if (!siteHasCore[siteIndex]) bare++;
      return Math.max(bare / SITE_COUNT, clamp01(2 * (1 - healthyCount / AMBIENT_POPULATION)));
    },
    ambientRipple() {
      const site = sites[Math.floor(random() * SITE_COUNT)];
      waves.add(site.x, site.z, 0.4, 4.5, 1.6, 1.0, random());
    },
    ambientShimmer() {
      shimmer(Math.floor(random() * SITE_COUNT), -1, 1);
    },
  };
}

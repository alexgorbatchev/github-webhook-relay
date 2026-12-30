import {
  KINDS,
  LAMPS,
  MAX_EVENT_SOURCES,
  MAX_SOURCES,
  POWER_CEILING,
  RAY_HEIGHT,
  RAY_WIDTH,
  ROUTINE_KINDS,
  SHEET_BAND,
  SHEET_SHARE,
  TAU,
  WHITE_BAND,
} from "./constants";
import { PERMANENT_OPTICS } from "./createOpticsBench";
import type { IOpticsBench } from "./createOpticsBench";
import type { ISpectrum } from "./createSpectrum";
import type { Band, IEventSource, IKind, ISourceRow, KindName } from "./types";

export interface IOpticsSources {
  /** Lights a laser for an event of `kindName` from the repository with `hash`. */
  fire(kindName: KindName, hash: number): void;
  /**
   * Ages the lasers and moves the lamps by `seconds`, then writes this frame's source table: four RGBA texels per
   * source. Returns the number of sources.
   */
  build(seconds: number): number;
  /** The source texture's texels, `MAX_SOURCES` rows of four. */
  readonly table: Float32Array;
}

const RAY_COUNT = RAY_WIDTH * RAY_HEIGHT;

/** One strobe flash: 35 ms attack, 75 ms decay. Failures fire two of these 340 ms apart, under 3 Hz. */
function flash(age: number): number {
  if (age < 0) return 0;
  return age < 0.035 ? age / 0.035 : Math.exp(-(age - 0.035) / 0.075);
}

/**
 * The bench's light: a faint ambient sheet that turns slowly, two white lamps that slide along the rail tracking
 * their prisms, and a pool of event lasers. Each laser fires from its repository's spot on the rail at one of the
 * permanent optics, chosen by hash, or at the temporary prism it spawned. A full pool steals the weakest laser of
 * equal or lower priority. Total event power is softly capped and a release ducks everything else, so bursts read as
 * bursts rather than a whiteout.
 */
export function createOpticsSources(
  bench: IOpticsBench,
  spectrum: ISpectrum,
  random: typeof Math.random,
  isReduced: boolean,
): IOpticsSources {
  const sources: IEventSource[] = Array.from({ length: MAX_EVENT_SOURCES }, () => ({
    isActive: false,
    kind: KINDS.tick,
    kindName: "tick",
    hash: 0,
    rail: 0,
    offset: 0,
    optic: 0,
    age: 0,
    level: 0,
    duration: 1,
    aim: null,
    isSweeping: false,
    norm: 1,
  }));
  const rows: ISourceRow[] = Array.from({ length: MAX_SOURCES }, () => ({
    x: 0,
    y: 0,
    directionX: 0,
    directionY: 0,
    halfWidth: 0,
    divergence: 0,
    band: WHITE_BAND,
    secondBand: null,
    mix: 0,
    uniform: 0,
    power: 0,
    norm: 1,
    weight: 0,
  }));
  const table = new Float32Array(4 * 4 * MAX_SOURCES);
  const lampRail = LAMPS.map((lamp) => lamp.start);
  const emitter = new Float64Array(2);
  const aim = new Float64Array(2);
  let releaseLevel = 0;

  function envelope(source: IEventSource): number {
    const kind = source.kind;
    const age = source.age;
    const slow = isReduced ? 1.7 : 1;
    if (kind.envelope === "pulse") {
      const attack = kind.attack * slow;
      const decay = kind.decay * slow;
      source.duration = attack + 5 * decay;
      return age < attack ? Math.sin(((age / attack) * Math.PI) / 2) : Math.exp(-(age - attack) / decay);
    }
    if (kind.envelope === "strobe") {
      if (isReduced) {
        source.duration = 2.6;
        return age < 0.15 ? age / 0.15 : Math.exp(-(age - 0.15) / 0.5);
      }
      source.duration = 3.2;
      const ember = age < 0.34 ? 0 : 0.42 * Math.exp(-(age - 0.34) / 0.75);
      return flash(age) + 0.85 * flash(age - 0.34) + ember;
    }
    source.duration = 9;
    const up = Math.min(1, age / 1.1);
    const down = 1 - Math.min(1, Math.max(0, (age - 6.2) / 2.8));
    return up * up * (3 - 2 * up) * down * down * (3 - 2 * down);
  }

  /** A free laser, or the weakest one of `priority` or lower to steal; null when every laser outranks it. */
  function allocate(priority: number): IEventSource | null {
    let victim: IEventSource | null = null;
    let victimScore = Infinity;
    for (const source of sources) {
      if (!source.isActive) return source;
      if (source.kind.priority > priority) continue;
      const score = source.kind.priority * 10 + source.level * source.kind.power - source.age * 0.01;
      if (score < victimScore) {
        victimScore = score;
        victim = source;
      }
    }
    return victim;
  }

  function fire(kindName: KindName, hash: number): void {
    const kind = KINDS[kindName];
    if (ROUTINE_KINDS.has(kindName)) {
      // Re-trigger an active beam from the same repository instead of stacking a duplicate.
      const active = sources.find((source) => source.isActive && source.hash === hash && source.kindName === kindName);
      if (active) {
        active.age = Math.min(active.age, kind.attack * 0.5);
        return;
      }
    }
    const source = allocate(kind.priority);
    if (!source) return;
    source.isActive = true;
    source.kind = kind;
    source.kindName = kindName;
    source.hash = hash;
    source.rail = (hash & 0xffff) / 65536;
    source.offset = (((hash >>> 16) & 0xff) / 255) * 2 - 1 + (random() - 0.5) * 0.04;
    source.optic = kind.spawn === "release" ? -1 : ((hash >>> 24) ^ ((hash >>> 8) & 0xff)) % PERMANENT_OPTICS;
    source.age = 0;
    source.level = 0;
    source.duration = 1;
    source.aim = null;
    source.isSweeping = false;
    source.norm = spectrum.norm(kind);
    if (kind.spawn === null) return;
    source.aim = bench.spawn(kind.spawn, source.rail, source.offset, source.optic);
    if (kind.spawn === "release") {
      source.isSweeping = true;
      bench.kickAll();
    }
    if (kind.spawn === "merge") bench.kickNearest(source.aim);
  }

  function setRow(
    row: ISourceRow,
    from: Float64Array,
    directionX: number,
    directionY: number,
    halfWidth: number,
    divergence: number,
    band: Band,
  ): ISourceRow {
    row.x = from[0];
    row.y = from[1];
    row.directionX = directionX;
    row.directionY = directionY;
    row.halfWidth = halfWidth;
    row.divergence = divergence;
    row.band = band;
    row.secondBand = null;
    row.mix = 0;
    row.uniform = 0;
    row.norm = 1;
    row.weight = 0;
    return row;
  }

  function setKind(row: ISourceRow, kind: IKind): void {
    row.secondBand = kind.secondBand;
    row.mix = kind.secondBand ? kind.mix : 0;
  }

  function build(seconds: number): number {
    const { width, height, unit, centerX, centerY } = bench.table;
    const clock = bench.clock();
    // Envelopes.
    let eventPower = 0;
    let release = 0;
    let releasePower = 0;
    for (const source of sources) {
      if (!source.isActive) continue;
      source.age += seconds;
      source.level = envelope(source);
      if (source.age >= source.duration) {
        source.isActive = false;
        continue;
      }
      if (source.kind.spawn === "release") {
        release = Math.max(release, source.level);
        releasePower += source.level;
      } else eventPower += source.kind.power * source.level;
    }
    releaseLevel += (release - releaseLevel) * (1 - Math.exp(-seconds / 0.3));
    const compress = eventPower > 0 ? (POWER_CEILING * (1 - Math.exp(-eventPower / POWER_CEILING))) / eventPower : 1;
    // Overlapping releases share roughly one release worth of light instead of stacking.
    const releaseCompress = releasePower > 1 ? Math.pow(releasePower, -0.75) : 1;
    const duck = 1 - 0.6 * releaseLevel;
    // Light pixels per width unit.
    const pixels = unit / 400;

    let count = 0;
    // Ambient 1: a faint, wide warm sheet whose direction turns slowly: caustics everywhere.
    const half = Math.hypot(width, height) / 2 + 4;
    const sheetAngle = clock * (TAU / 420) + 0.6 * Math.sin(clock * (TAU / 170));
    const sheetX = Math.cos(sheetAngle);
    const sheetY = Math.sin(sheetAngle);
    emitter[0] = centerX - sheetX * half;
    emitter[1] = centerY - sheetY * half;
    const sheet = setRow(rows[count++], emitter, sheetX, sheetY, half, 0.0006, SHEET_BAND);
    sheet.power = 0.0019 * 2 * half * duck;
    sheet.uniform = 1;
    // White lamps sliding along the rail, each tracking a prism so a dispersion fan is always on the table. A lamp
    // whose line of sight is blocked by other glass slides faster until it clears.
    for (const [index, lamp] of LAMPS.entries()) {
      const target = bench.optic(lamp.target);
      const wobble = (target ? target.geometry.radius * lamp.wobble : 0.5) * unit;
      aim[0] = (target ? target.x : centerX) + wobble * Math.sin(clock * (TAU / lamp.wanderX));
      aim[1] = (target ? target.y : centerY) + wobble * Math.sin(clock * (TAU / lamp.wanderY) + 1.3);
      bench.railPoint(lampRail[index] ?? 0, emitter);
      const isBlocked = target !== null && bench.isOccluded(emitter[0], emitter[1], aim[0], aim[1], target);
      lampRail[index] = (lampRail[index] ?? 0) + (seconds * (isReduced ? 0.35 : 1) * (isBlocked ? 9 : 1)) / lamp.period;
      const dx = aim[0] - emitter[0];
      const dy = aim[1] - emitter[1];
      const length = Math.hypot(dx, dy) || 1;
      const halfWidth = lamp.halfWidth * pixels;
      const row = setRow(rows[count++], emitter, dx / length, dy / length, halfWidth, 0.0008, WHITE_BAND);
      row.power = (lamp.peak / 0.595) * halfWidth * duck;
    }

    let eventWeight = 0;
    const firstEvent = count;
    for (const source of sources) {
      if (!source.isActive || source.level < 0.002 || count >= MAX_SOURCES) continue;
      const kind = source.kind;
      bench.railPoint(source.rail, emitter);
      if (source.aim) {
        aim[0] = source.aim.x;
        aim[1] = source.aim.y;
      } else bench.aimPoint(source.rail, source.offset, source.optic, aim);
      let dx = aim[0] - emitter[0];
      let dy = aim[1] - emitter[1];
      const length = Math.hypot(dx, dy) || 1;
      dx /= length;
      dy /= length;
      if (source.isSweeping) {
        const angle = 0.075 * Math.sin(source.age * (isReduced ? 0.3 : 0.75)) - 0.02;
        const cos = Math.cos(angle);
        const sin = Math.sin(angle);
        const turnedX = dx * cos - dy * sin;
        dy = dx * sin + dy * cos;
        dx = turnedX;
      }
      const isRelease = kind.spawn === "release";
      const row = setRow(rows[count++], emitter, dx, dy, kind.halfWidth * pixels, kind.divergence, kind.band);
      setKind(row, kind);
      row.power = kind.power * source.level * (isRelease ? releaseCompress : compress * duck) * pixels;
      row.norm = source.norm;
      row.weight = Math.pow(kind.power * source.level, 0.7);
      eventWeight += row.weight;
    }

    // Ray allocation: ambient keeps a fixed share; events share the rest, with a floor per beam.
    const ambientShare = count > firstEvent ? 0.36 : 1;
    sheet.weight = ambientShare * SHEET_SHARE;
    LAMPS.forEach((lamp, index) => {
      const row = rows[index + 1];
      if (row) row.weight = ambientShare * lamp.share;
    });
    const floor = 48 / RAY_COUNT;
    for (let index = firstEvent; index < count; index++) {
      const row = rows[index];
      if (row) row.weight = Math.max(floor, ((1 - ambientShare) * row.weight) / eventWeight);
    }
    let total = 0;
    for (let index = 0; index < count; index++) total += rows[index]?.weight ?? 0;
    let cdf = 0;
    for (let index = 0; index < count; index++) {
      const row = rows[index];
      if (!row) continue;
      const share = row.weight / total;
      const start = cdf;
      cdf += share;
      const second = row.secondBand;
      const offset = index * 16;
      // Texel 0: origin and direction. 1: half-width, divergence and band. 2: energy per ray and the source's CDF
      // span. 3: second band, its share and whether rays spread evenly across the beam.
      table[offset] = row.x;
      table[offset + 1] = row.y;
      table[offset + 2] = row.directionX;
      table[offset + 3] = row.directionY;
      table[offset + 4] = row.halfWidth;
      table[offset + 5] = row.divergence;
      table[offset + 6] = row.band[0];
      table[offset + 7] = row.band[1];
      table[offset + 8] = (row.power * row.norm) / Math.max(1, share * RAY_COUNT);
      table[offset + 9] = start;
      table[offset + 10] = index === count - 1 ? 1.0001 : cdf;
      table[offset + 11] = 0;
      table[offset + 12] = second ? second[0] : 0;
      table[offset + 13] = second ? second[1] : 0;
      table[offset + 14] = row.mix;
      table[offset + 15] = row.uniform;
    }
    return count;
  }

  return { fire, build, table };
}

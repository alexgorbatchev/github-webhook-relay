import {
  CROWN,
  CRYSTAL,
  DENSE,
  FLINT,
  MASK_FILL_FLOATS,
  MASK_FLOATS,
  MAX_SHAPES,
  MAX_TEMPORARY,
  SHARD,
  TAU,
} from "./constants";
import { createSeededRandom } from "./createSeededRandom";
import { ball, biconvex, planoConvex, regular, rhombus, rightPrism, slab } from "./glassGeometry";
import type { IGlass, IGlassGeometry, IPermanentShape, IShape, ITemporaryShape, ILife, Spawn } from "./types";

/** The table in light pixels. */
export interface IOpticsTable {
  width: number;
  height: number;
  /** Light pixels per table unit: half the table's short side. */
  unit: number;
  centerX: number;
  centerY: number;
}

/** The glass of one frame, as the tracer's uniforms and the mask's vertices. */
export interface IGlassFrame {
  /** Two discs per shape: centre x, centre y, radius (0 for none), unused. */
  discs: Float32Array;
  /** Six half-planes per shape: normal x, normal y, distance, 1 when present. */
  planes: Float32Array;
  /** Per shape: 1, Cauchy A, Cauchy B, presence. */
  materials: Float32Array;
  shapeCount: number;
  /** x, y, alpha vertices: triangle fans from the start, rim segments from `MASK_FILL_FLOATS`. */
  mask: Float32Array;
  fillVertices: number;
  lineVertices: number;
  /** The first rim vertex of the temporary prisms, which sparkle; -1 when there are none. */
  sparkleFirst: number;
}

export interface IOpticsBench {
  /** Sizes the table in light pixels; the permanent optics are laid out anew when its shape changes. */
  resize(width: number, height: number): void;
  /** Advances drift, spin and the temporary prisms. */
  update(seconds: number): void;
  /** Seconds on the bench's clock, which reduced motion slows. */
  clock(): number;
  /** The table's size and centre. */
  readonly table: Readonly<IOpticsTable>;
  /** The point at `rail` (0 to 1, wrapping) on the emitter rail around the table's edge. */
  railPoint(rail: number, out: Float64Array): Float64Array;
  /**
   * Where a laser from `rail` aims: across the aperture of permanent optic `optic`, `offset` (-1 to 1) from its
   * middle, or near the table's centre when `optic` is -1.
   */
  aimPoint(rail: number, offset: number, optic: number, out: Float64Array): Float64Array;
  /** The permanent optic with index `order`, or null when the layout had no room for it. */
  optic(order: number): IPermanentShape | null;
  /** Whether glass other than `target` sits on the segment from (x0, y0) to (x1, y1). */
  isOccluded(x0: number, y0: number, x1: number, y1: number, target: IShape | null): boolean;
  /** Materialises a prism in the beam of a laser from `rail`; null when the table already holds enough of them. */
  spawn(type: Spawn, rail: number, offset: number, optic: number): ITemporaryShape | null;
  /** Nudges the spin of the permanent optic nearest `aim`, or nearest the centre. */
  kickNearest(aim: ITemporaryShape | null): void;
  /** Nudges the spin of every permanent optic. */
  kickAll(): void;
  /** The glass as this frame's uniforms and mask vertices. */
  glass(): IGlassFrame;
}

interface IPermanentRecipe {
  geometry: IGlassGeometry;
  glass: IGlass;
}

type MakeRecipe = () => IPermanentRecipe;

/** The bench's permanent optics, by index. Lamps aim at indices 0 and 5; lasers at any of them by hash. */
const PERMANENT: readonly MakeRecipe[] = [
  () => ({ geometry: regular(3, 0.3), glass: FLINT }),
  () => ({ geometry: biconvex(0.78, 0.13), glass: CROWN }),
  () => ({ geometry: ball(0.13), glass: { base: 1.52, dispersion: 0.016 } }),
  () => ({ geometry: planoConvex(0.46, 0.1), glass: CROWN }),
  () => ({ geometry: rightPrism(0.36), glass: DENSE }),
  () => ({ geometry: regular(3, 0.17), glass: DENSE }),
  () => ({ geometry: biconvex(0.32, 0.12), glass: { base: 1.55, dispersion: 0.012 } }),
  () => ({ geometry: regular(6, 0.14, 0.2), glass: { base: 1.47, dispersion: 0.04 } }),
  () => ({ geometry: slab(0.4, 0.07), glass: CROWN }),
];

/** Permanent optics on the bench; a laser's optic index wraps over them. */
export const PERMANENT_OPTICS = PERMANENT.length;

/** How far each permanent optic drifts about its anchor, in table units. */
const DRIFT = 0.05;

/**
 * The optical table: permanent prisms and lenses laid out without overlapping, drifting and spinning slowly, and
 * the temporary prisms stars, merges and releases materialise in their beams. Permanent optics step aside for
 * temporary ones, and out of a release beam's corridor. `random` drives the temporary prisms and spin kicks; the
 * layout comes from the table's shape, so it is the same whenever the table is.
 */
export function createOpticsBench(random: typeof Math.random, isReduced: boolean): IOpticsBench {
  const motion = isReduced ? 0.35 : 1;
  let width = 1;
  let height = 1;
  let unit = 1;
  let centerX = 0;
  let centerY = 0;
  let clock = 0;
  let layoutKey = "";
  let permanent: IPermanentShape[] = [];
  const temporary: ITemporaryShape[] = [];
  const optics: (IPermanentShape | null)[] = PERMANENT.map(() => null);
  const emitter = new Float64Array(2);
  const table: IOpticsTable = { width, height, unit, centerX, centerY };

  const frame: IGlassFrame = {
    discs: new Float32Array(MAX_SHAPES * 2 * 4),
    planes: new Float32Array(MAX_SHAPES * 6 * 4),
    materials: new Float32Array(MAX_SHAPES * 4),
    shapeCount: 0,
    mask: new Float32Array(MASK_FLOATS),
    fillVertices: 0,
    lineVertices: 0,
    sparkleFirst: -1,
  };

  function layout(): void {
    const halfX = Math.max(0.3, width / (2 * unit) - 0.36);
    const halfY = Math.max(0.3, height / (2 * unit) - 0.3);
    const key = `${halfX.toFixed(2)}x${halfY.toFixed(2)}`;
    if (key === layoutKey) return;
    layoutKey = key;
    const seeded = createSeededRandom(0x0b7c5 ^ Math.round(halfX * 100) ^ (Math.round(halfY * 100) << 8));
    const recipes = PERMANENT.map((make, order) => ({ ...make(), order }));
    recipes.sort((left, right) => right.geometry.radius - left.geometry.radius);
    const placed: IPermanentShape[] = [];
    for (const recipe of recipes) {
      for (let attempt = 0; attempt < 900; attempt++) {
        const limitX = Math.max(0.05, halfX - recipe.geometry.radius * 0.6);
        const limitY = Math.max(0.05, halfY - recipe.geometry.radius * 0.6);
        const x = (seeded() * 2 - 1) * limitX;
        const y = (seeded() * 2 - 1) * limitY;
        const slack = attempt > 600 ? 0.02 : 0.08;
        const isClear = placed.every(
          (other) =>
            Math.hypot(x - other.anchorX, y - other.anchorY) >=
            recipe.geometry.radius + other.geometry.radius + 2 * DRIFT + slack,
        );
        if (!isClear) continue;
        const phaseX = seeded() * TAU;
        const phaseY = seeded() * TAU;
        // The lab's layout drew a third phase it never used; drawing it keeps the same layouts.
        seeded();
        const frequencyX = TAU / (70 + seeded() * 60);
        const frequencyY = TAU / (80 + seeded() * 70);
        const angle = seeded() * TAU;
        const direction = seeded() < 0.5 ? -1 : 1;
        placed.push({
          geometry: recipe.geometry,
          glass: recipe.glass,
          order: recipe.order,
          anchorX: x,
          anchorY: y,
          phaseX,
          phaseY,
          frequencyX,
          frequencyY,
          drift: DRIFT,
          spin: direction * (TAU / (160 + seeded() * 200)),
          spinKick: 0,
          displaceX: 0,
          displaceY: 0,
          x: 0,
          y: 0,
          angle,
          presence: 1,
        });
        break;
      }
    }
    permanent = placed;
    for (let order = 0; order < optics.length; order++)
      optics[order] = placed.find((shape) => shape.order === order) ?? null;
  }

  function railPoint(rail: number, out: Float64Array): Float64Array {
    const margin = Math.min(width, height) * 0.03;
    const inner = width - 2 * margin;
    const tall = height - 2 * margin;
    let distance = (((rail % 1) + 1) % 1) * 2 * (inner + tall);
    if (distance < inner) {
      out[0] = margin + distance;
      out[1] = margin;
    } else if ((distance -= inner) < tall) {
      out[0] = margin + inner;
      out[1] = margin + distance;
    } else if ((distance -= tall) < inner) {
      out[0] = margin + inner - distance;
      out[1] = margin + tall;
    } else {
      distance -= inner;
      out[0] = margin;
      out[1] = margin + tall - distance;
    }
    return out;
  }

  function aimPoint(rail: number, offset: number, optic: number, out: Float64Array): Float64Array {
    railPoint(rail, emitter);
    const shape = optic >= 0 ? (optics[optic % optics.length] ?? null) : null;
    const ox = shape ? shape.x : centerX;
    const oy = shape ? shape.y : centerY;
    const reach = shape ? shape.geometry.radius * 0.75 * unit : unit * 0.6;
    let dx = ox - emitter[0];
    let dy = oy - emitter[1];
    const length = Math.hypot(dx, dy) || 1;
    dx /= length;
    dy /= length;
    out[0] = ox - dy * offset * reach;
    out[1] = oy + dx * offset * reach;
    return out;
  }

  function isOccluded(x0: number, y0: number, x1: number, y1: number, target: IShape | null): boolean {
    const dx = x1 - x0;
    const dy = y1 - y0;
    const lengthSquared = dx * dx + dy * dy || 1;
    const blocks = (shape: IShape) => {
      if (shape === target || shape.presence < 0.2) return false;
      const t = Math.max(0, Math.min(1, ((shape.x - x0) * dx + (shape.y - y0) * dy) / lengthSquared));
      const ex = x0 + dx * t - shape.x;
      const ey = y0 + dy * t - shape.y;
      const radius = shape.geometry.radius * unit * 0.95;
      return ex * ex + ey * ey < radius * radius;
    };
    return permanent.some(blocks) || temporary.some(blocks);
  }

  /** Room around (x, y) in table units: the distance to the nearest glass's bounding circle. */
  function clearance(x: number, y: number): number {
    let clear = Infinity;
    for (const shape of permanent)
      clear = Math.min(clear, Math.hypot(x - shape.x, y - shape.y) / unit - shape.geometry.radius);
    for (const shape of temporary)
      clear = Math.min(clear, Math.hypot(x - shape.x, y - shape.y) / unit - shape.geometry.radius);
    return clear;
  }

  function spawn(type: Spawn, rail: number, offset: number, optic: number): ITemporaryShape | null {
    const isRelease = type === "release";
    if (isRelease) {
      const existing = temporary.find((shape) => shape.isRelease);
      if (existing) {
        existing.age = Math.min(existing.age, existing.life.fadeIn);
        return existing;
      }
    } else if (temporary.filter((shape) => !shape.isRelease).length >= MAX_TEMPORARY - 1) {
      return null;
    }
    const target = new Float64Array(2);
    aimPoint(rail, offset, optic, target);
    const ex = emitter[0];
    const ey = emitter[1];
    const dx = target[0] - ex;
    const dy = target[1] - ey;
    let geometry: IGlassGeometry;
    let glass: IGlass;
    let life: ILife;
    if (isRelease) {
      geometry = regular(3, 0.34);
      glass = CRYSTAL;
      life = { fadeIn: 1.3, hold: 6.5, fadeOut: 3.5 };
    } else if (type === "star") {
      geometry = regular(5, 0.1, random() * TAU);
      glass = SHARD;
      life = { fadeIn: 0.7, hold: 3.8, fadeOut: 2.6 };
    } else {
      geometry = rhombus(0.14, 0.58);
      glass = SHARD;
      life = { fadeIn: 0.7, hold: 3.8, fadeOut: 2.6 };
    }
    // Along the beam: a release prism lands near the middle (its corridor is cleared later); small ones take the
    // roomiest spot whose line of sight back to the emitter is not blocked by glass.
    let bestX = 0;
    let bestY = 0;
    let bestClear = -Infinity;
    const tries = isRelease ? 1 : 8;
    for (let attempt = 0; attempt < tries; attempt++) {
      const along = isRelease ? 0.78 : 0.2 + (attempt / (tries - 1)) * 0.55;
      const x = ex + dx * along;
      const y = ey + dy * along;
      let clear = clearance(x, y);
      if (!isRelease && isOccluded(ex, ey, x, y, null)) clear -= 1;
      if (clear > bestClear) {
        bestClear = clear;
        bestX = x;
        bestY = y;
      }
    }
    const heading = Math.atan2(dy, dx);
    // Equilateral faces have outward normals at angle + 60 deg + k * 120 deg. With angle = heading + 180 deg + 4 deg,
    // the beam meets one face at about 64 deg: every wavelength clears total internal reflection at the exit face and
    // the fan opens widest. The slow negative spin walks it down toward 57 deg.
    const angle = geometry.cornerCount === 3 ? heading + Math.PI + 0.07 : random() * TAU;
    const spin = isRelease ? -0.011 : (random() < 0.5 ? -1 : 1) * (0.12 + random() * 0.1);
    const shape: ITemporaryShape = {
      geometry,
      glass,
      isRelease,
      x: bestX,
      y: bestY,
      tableX: (bestX - centerX) / unit,
      tableY: (bestY - centerY) / unit,
      angle,
      spin,
      life,
      age: 0,
      presence: 0,
      clearing: 0,
      // The release beam needs a clear line from its emitter: other optics step out of the corridor.
      corridor: isRelease ? { emitterX: (ex - centerX) / unit, emitterY: (ey - centerY) / unit } : null,
    };
    temporary.push(shape);
    return shape;
  }

  function kickNearest(aim: ITemporaryShape | null): void {
    let best: IPermanentShape | null = null;
    let bestDistance = Infinity;
    for (const shape of permanent) {
      const distance = aim
        ? Math.hypot(shape.x - aim.x, shape.y - aim.y)
        : Math.hypot(shape.x - centerX, shape.y - centerY);
      if (distance < bestDistance) {
        bestDistance = distance;
        best = shape;
      }
    }
    if (best) best.spinKick += (random() < 0.5 ? -1 : 1) * 0.16;
  }

  function update(seconds: number): void {
    clock += seconds * motion;
    for (let index = temporary.length - 1; index >= 0; index--) {
      const shape = temporary[index];
      if (!shape) continue;
      shape.age += seconds;
      const { fadeIn, hold, fadeOut } = shape.life;
      const up = Math.min(1, shape.age / fadeIn);
      const down = 1 - Math.min(1, Math.max(0, (shape.age - fadeIn - hold) / fadeOut));
      const out = down * down * (3 - 2 * down);
      shape.presence = up * up * (3 - 2 * up) * out;
      shape.clearing = Math.min(1, shape.age / 0.4) * out;
      shape.angle += shape.spin * seconds * motion;
      shape.x = centerX + shape.tableX * unit;
      shape.y = centerY + shape.tableY * unit;
      if (shape.age > fadeIn + hold + fadeOut) temporary.splice(index, 1);
    }
    const ease = 1 - Math.exp(-seconds / 0.9);
    for (const shape of permanent) {
      // Make room for temporary prisms.
      let pushX = 0;
      let pushY = 0;
      const baseX = shape.anchorX + shape.drift * Math.sin(clock * shape.frequencyX + shape.phaseX);
      const baseY = shape.anchorY + shape.drift * Math.sin(clock * shape.frequencyY + shape.phaseY);
      for (const temp of temporary) {
        const dx = baseX - temp.tableX;
        const dy = baseY - temp.tableY;
        const distance = Math.hypot(dx, dy) || 1e-3;
        const overlap = shape.geometry.radius + temp.geometry.radius + 0.05 - distance;
        if (overlap > 0) {
          pushX += (dx / distance) * overlap * temp.clearing;
          pushY += (dy / distance) * overlap * temp.clearing;
        }
        if (temp.corridor) {
          const ax = temp.corridor.emitterX;
          const ay = temp.corridor.emitterY;
          const sx = temp.tableX - ax;
          const sy = temp.tableY - ay;
          const along = Math.max(0, Math.min(1, ((baseX - ax) * sx + (baseY - ay) * sy) / (sx * sx + sy * sy || 1)));
          const ox = baseX - (ax + sx * along);
          const oy = baseY - (ay + sy * along);
          const gap = Math.hypot(ox, oy) || 1e-3;
          const push = shape.geometry.radius + 0.06 - gap;
          if (push > 0 && along < 0.98) {
            pushX += (ox / gap) * push * temp.clearing;
            pushY += (oy / gap) * push * temp.clearing;
          }
        }
      }
      shape.displaceX += (pushX - shape.displaceX) * ease;
      shape.displaceY += (pushY - shape.displaceY) * ease;
      shape.spinKick *= Math.exp(-seconds / 4);
      shape.angle += (shape.spin + shape.spinKick) * seconds * motion;
      shape.x = centerX + (baseX + shape.displaceX) * unit;
      shape.y = centerY + (baseY + shape.displaceY) * unit;
    }
  }

  let count = 0;
  let fill = 0;
  let line = MASK_FILL_FLOATS;

  /** Adds one shape to the tracer's uniforms and its fill and rim to the mask. */
  function addGlass(shape: IShape, alpha: number): void {
    const geometry = shape.geometry;
    const cos = Math.cos(shape.angle);
    const sin = Math.sin(shape.angle);
    const sx = shape.x;
    const sy = shape.y;
    const { discs, planes, materials, mask } = frame;
    geometry.discs.forEach((disc, index) => {
      const offset = (count * 2 + index) * 4;
      discs[offset] = sx + (disc.centerX * cos - disc.centerY * sin) * unit;
      discs[offset + 1] = sy + (disc.centerX * sin + disc.centerY * cos) * unit;
      discs[offset + 2] = disc.radius * unit;
    });
    geometry.planes.forEach((plane, index) => {
      const offset = (count * 6 + index) * 4;
      const nx = plane.normalX * cos - plane.normalY * sin;
      const ny = plane.normalX * sin + plane.normalY * cos;
      planes[offset] = nx;
      planes[offset + 1] = ny;
      planes[offset + 2] = plane.offset * unit + nx * sx + ny * sy;
      planes[offset + 3] = 1;
    });
    materials[count * 4] = 1;
    materials[count * 4 + 1] = shape.glass.base;
    materials[count * 4 + 2] = shape.glass.dispersion;
    materials[count * 4 + 3] = shape.presence;
    count++;

    const outline = geometry.outline;
    const corners = outline.length / 2;
    for (let index = 0; index < corners; index++) {
      const next = (index + 1) % corners;
      const lx = outline[index * 2] ?? 0;
      const ly = outline[index * 2 + 1] ?? 0;
      const kx = outline[next * 2] ?? 0;
      const ky = outline[next * 2 + 1] ?? 0;
      const ax = sx + (lx * cos - ly * sin) * unit;
      const ay = sy + (lx * sin + ly * cos) * unit;
      const bx = sx + (kx * cos - ky * sin) * unit;
      const by = sy + (kx * sin + ky * cos) * unit;
      // A triangle of the fan from the centre, then the rim segment.
      mask[fill] = sx;
      mask[fill + 1] = sy;
      mask[fill + 2] = alpha;
      mask[fill + 3] = ax;
      mask[fill + 4] = ay;
      mask[fill + 5] = alpha;
      mask[fill + 6] = bx;
      mask[fill + 7] = by;
      mask[fill + 8] = alpha;
      fill += 9;
      mask[line] = ax;
      mask[line + 1] = ay;
      mask[line + 2] = alpha;
      mask[line + 3] = bx;
      mask[line + 4] = by;
      mask[line + 5] = alpha;
      line += 6;
    }
  }

  function glass(): IGlassFrame {
    frame.discs.fill(0);
    frame.planes.fill(0);
    frame.materials.fill(0);
    frame.sparkleFirst = -1;
    count = 0;
    fill = 0;
    line = MASK_FILL_FLOATS;
    for (const shape of permanent) {
      if (count >= MAX_SHAPES) break;
      if (shape.presence >= 0.01) addGlass(shape, shape.presence);
    }
    // Temporary crystals come last; their rims are drawn again into the sparkle channel.
    for (const shape of temporary) {
      if (count >= MAX_SHAPES) break;
      if (shape.presence < 0.01) continue;
      if (frame.sparkleFirst < 0) frame.sparkleFirst = (line - MASK_FILL_FLOATS) / 3;
      addGlass(shape, shape.presence * (0.55 + 0.45 * Math.exp(-shape.age / 2.2)));
    }
    frame.shapeCount = count;
    frame.fillVertices = fill / 3;
    frame.lineVertices = (line - MASK_FILL_FLOATS) / 3;
    return frame;
  }

  return {
    resize(nextWidth, nextHeight) {
      width = nextWidth;
      height = nextHeight;
      unit = Math.min(width, height) / 2;
      centerX = width / 2;
      centerY = height / 2;
      Object.assign(table, { width, height, unit, centerX, centerY });
      layout();
      update(0);
    },
    update,
    clock: () => clock,
    table,
    railPoint,
    aimPoint,
    optic: (order) => optics[order] ?? null,
    isOccluded,
    spawn,
    kickNearest,
    kickAll() {
      for (const shape of permanent) shape.spinKick += (random() - 0.5) * 0.22;
    },
    glass,
  };
}

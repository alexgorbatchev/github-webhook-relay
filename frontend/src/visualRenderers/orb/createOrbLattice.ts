import { MOUND_H, MOUND_W, PHI, POLES, SITES, TAU } from "./constants";

/** Sparse gaussian weights from each target direction to the field poles, in compressed-row layout. */
export interface IOrbWeights {
  /** Row `t` spans `starts[t]` to `starts[t + 1]` in `index` and `weight`. */
  starts: Uint32Array;
  /** Pole of each entry. */
  index: Uint16Array;
  weight: Float32Array;
}

/** The spike sites near each pole (the transpose of the site weights), for per-event kicks. */
export interface IOrbPoleSites {
  starts: Uint32Array;
  site: Uint16Array;
  weight: Float32Array;
}

/** The orb's fixed geometry of directions and weights; everything is sized once, at mount. */
export interface IOrbLattice {
  /** Unit directions, three floats each. */
  poleDirs: Float32Array;
  siteDirs: Float32Array;
  /** Per-site height variation, so spikes are not machined. */
  siteJitter: Float32Array;
  siteWeights: IOrbWeights;
  poleSites: IOrbPoleSites;
  /** Directions of the mound texture's texels, row by row. */
  moundDirs: Float32Array;
  moundWeights: IOrbWeights;
}

/** The pole a repository's events feed. */
export const poleOf = (hash: number) => (Math.imul(hash ^ (hash >>> 16), 0x7feb352d) >>> 0) % POLES;

function fibonacci(count: number, isTilted: boolean): Float32Array {
  const out = new Float32Array(count * 3);
  for (let index = 0; index < count; index++) {
    const z = 1 - (2 * index + 1) / count;
    const phi = TAU * ((index * PHI) % 1);
    const s = Math.sqrt(Math.max(0, 1 - z * z));
    let x = Math.cos(phi) * s;
    let y = Math.sin(phi) * s;
    let w = z;
    if (isTilted) {
      // Tilt the pole lattice so poles do not line up with spike sites.
      const c = Math.cos(0.7);
      const n = Math.sin(0.7);
      [y, w] = [y * c - w * n, y * n + w * c];
      [x, y] = [x * Math.cos(1.3) - y * Math.sin(1.3), x * Math.sin(1.3) + y * Math.cos(1.3)];
    }
    out[index * 3] = x;
    out[index * 3 + 1] = y;
    out[index * 3 + 2] = w;
  }
  return out;
}

function kernelWeights(
  targets: Float32Array,
  count: number,
  poles: Float32Array,
  sigma: number,
  cutoff: number,
): IOrbWeights {
  const cosCut = Math.cos(cutoff);
  const starts = new Uint32Array(count + 1);
  const index: number[] = [];
  const weight: number[] = [];
  for (let target = 0; target < count; target++) {
    starts[target] = index.length;
    const tx = targets[target * 3];
    const ty = targets[target * 3 + 1];
    const tz = targets[target * 3 + 2];
    for (let pole = 0; pole < POLES; pole++) {
      const c = tx * poles[pole * 3] + ty * poles[pole * 3 + 1] + tz * poles[pole * 3 + 2];
      if (c < cosCut) continue;
      index.push(pole);
      weight.push(Math.exp((-2 * (1 - c)) / (sigma * sigma)));
    }
  }
  starts[count] = index.length;
  return { starts, index: Uint16Array.from(index), weight: Float32Array.from(weight) };
}

function transpose(weights: IOrbWeights, count: number): IOrbPoleSites {
  const counts = new Uint32Array(POLES + 1);
  for (let k = 0; k < weights.index.length; k++) counts[weights.index[k] + 1]++;
  for (let pole = 0; pole < POLES; pole++) counts[pole + 1] += counts[pole];
  const fill = counts.slice(0, POLES);
  const site = new Uint16Array(weights.index.length);
  const weight = new Float32Array(weights.index.length);
  for (let target = 0; target < count; target++) {
    for (let k = weights.starts[target]; k < weights.starts[target + 1]; k++) {
      const slot = fill[weights.index[k]]++;
      site[slot] = target;
      weight[slot] = weights.weight[k];
    }
  }
  return { starts: counts, site, weight };
}

/**
 * Builds the orb's lattices: 128 field poles tilted against 1000 spike sites on spherical Fibonacci lattices,
 * gaussian weights from sites and mound texels to nearby poles, and their transpose for event kicks.
 */
export function createOrbLattice(random: typeof Math.random): IOrbLattice {
  const poleDirs = fibonacci(POLES, true);
  const siteDirs = fibonacci(SITES, false);
  const siteJitter = new Float32Array(SITES);
  for (let site = 0; site < SITES; site++) siteJitter[site] = 0.8 + 0.32 * random();
  const siteWeights = kernelWeights(siteDirs, SITES, poleDirs, 0.21, 0.5);
  const moundCount = MOUND_W * MOUND_H;
  const moundDirs = new Float32Array(moundCount * 3);
  for (let row = 0; row < MOUND_H; row++) {
    const latitude = ((row + 0.5) / MOUND_H - 0.5) * Math.PI;
    for (let column = 0; column < MOUND_W; column++) {
      const longitude = ((column + 0.5) / MOUND_W - 0.5) * TAU;
      const offset = (row * MOUND_W + column) * 3;
      moundDirs[offset] = Math.cos(latitude) * Math.cos(longitude);
      moundDirs[offset + 1] = Math.cos(latitude) * Math.sin(longitude);
      moundDirs[offset + 2] = Math.sin(latitude);
    }
  }
  return {
    poleDirs,
    siteDirs,
    siteJitter,
    siteWeights,
    poleSites: transpose(siteWeights, SITES),
    moundDirs,
    moundWeights: kernelWeights(moundDirs, moundCount, poleDirs, 0.34, 0.8),
  };
}

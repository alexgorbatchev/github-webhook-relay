import { FLASHES } from "./constants";

export interface IChamberFlashes {
  /**
   * Lights a flash at (`u`, `v`) in 0 to 1 chamber coordinates, `radius` in units of the canvas's short side. A
   * `peak` above 1 is a large flash: at most one every 0.4 s gets its full strength, whatever the event rate.
   */
  add(u: number, v: number, radius: number, peak: number, decay: number): void;
  advance(seconds: number): void;
  /** Reduced motion halves every flash. */
  setReduced(isReduced: boolean): void;
  /** Four vec4 uniforms: u, v, radius and current level of each flash slot. */
  uniform(): Float32Array;
}

/** Seconds between large flashes at least (photosensitivity: under three per second). */
const LARGE_FLASH_GAP = 0.4;
/** Seconds a flash takes to reach its peak. */
const ATTACK = 0.06;

/** Small, local collision-vertex flashes in a fixed set of slots; a new flash takes over the weakest one. */
export function createChamberFlashes(): IChamberFlashes {
  const x = new Float32Array(FLASHES);
  const y = new Float32Array(FLASHES);
  const radius = new Float32Array(FLASHES);
  const peak = new Float32Array(FLASHES);
  const age = new Float32Array(FLASHES).fill(99);
  const decay = new Float32Array(FLASHES).fill(1);
  const values = new Float32Array(FLASHES * 4);
  let clock = 0;
  let lastLarge = -99;
  let strength = 1;

  const level = (index: number) =>
    peak[index] * Math.min(1, age[index] / ATTACK) * Math.exp(-age[index] / decay[index]);

  return {
    add(u, v, size, top, fade) {
      let height = top;
      if (height > 1) {
        if (clock - lastLarge < LARGE_FLASH_GAP) height = 0.6;
        else lastLarge = clock;
      }
      let slot = 0;
      let weakest = Infinity;
      for (let index = 0; index < FLASHES; index++) {
        const current = age[index] < ATTACK ? peak[index] : level(index);
        if (current < weakest) {
          weakest = current;
          slot = index;
        }
      }
      x[slot] = u;
      y[slot] = v;
      radius[slot] = size;
      peak[slot] = height * strength;
      age[slot] = 0;
      decay[slot] = fade;
    },
    advance(seconds) {
      clock += seconds;
      for (let index = 0; index < FLASHES; index++) age[index] += seconds;
    },
    setReduced(isReduced) {
      strength = isReduced ? 0.5 : 1;
    },
    uniform() {
      for (let index = 0; index < FLASHES; index++) {
        values[index * 4] = x[index];
        values[index * 4 + 1] = y[index];
        values[index * 4 + 2] = radius[index];
        values[index * 4 + 3] = age[index] < 6 ? level(index) : 0;
      }
      return values;
    },
  };
}

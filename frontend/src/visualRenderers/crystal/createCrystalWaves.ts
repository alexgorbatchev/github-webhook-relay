import * as THREE from "three";
import { WAVES } from "./constants";
import type { ISceneClock } from "../../visuals/types";

export interface ICrystalWaves {
  /** Per slot: x, z, age and strength; a zero strength marks an idle slot. The shaders read it as `uWaveA`. */
  readonly a: THREE.Vector4[];
  /** Per slot: speed, reach, width and hue; a negative hue marks a failure. The shaders read it as `uWaveB`. */
  readonly b: THREE.Vector4[];
  /**
   * Starts a bloom wave at (`x`, `z`) on the bed, `delay` seconds from now. It runs outward at `speed` until it
   * reaches `reach`, `width` wide; a negative `hue` burns magenta instead of shimmering. A new wave takes a finished
   * slot, or the oldest one.
   */
  add(
    x: number,
    z: number,
    strength: number,
    reach: number,
    speed: number,
    width: number,
    hue: number,
    delay?: number,
  ): void;
  /** Writes the waves' state at the clock's time into `a` and `b`. */
  update(): void;
}

/**
 * Bloom waves shared by the crystals and the floor: rings that run out from a cluster, sweeping each terrace's film
 * colour through the oxide sequence as they pass, or lighting its fault lines when they mark a failure.
 */
export function createCrystalWaves(clock: ISceneClock, motion: number): ICrystalWaves {
  const a = Array.from({ length: WAVES }, () => new THREE.Vector4());
  const b = Array.from({ length: WAVES }, () => new THREE.Vector4());
  const x = new Float32Array(WAVES);
  const z = new Float32Array(WAVES);
  // Times stay in double precision: the scene runs for days, and float32 seconds would quantise the animation.
  const start = new Float64Array(WAVES).fill(-1e9);
  const strength = new Float32Array(WAVES);
  const speed = new Float32Array(WAVES).fill(1);
  const reach = new Float32Array(WAVES).fill(1);
  const width = new Float32Array(WAVES).fill(1);
  const hue = new Float32Array(WAVES);

  return {
    a,
    b,
    add(atX, atZ, power, distance, velocity, band, colour, delay = 0) {
      const now = clock.now;
      let slot = 0;
      let oldest = Infinity;
      for (let index = 0; index < WAVES; index++) {
        const front = (now - start[index]) * speed[index];
        if (front > reach[index] + width[index] * 2) {
          slot = index;
          break;
        }
        if (start[index] < oldest) {
          oldest = start[index];
          slot = index;
        }
      }
      x[slot] = atX;
      z[slot] = atZ;
      start[slot] = now + delay;
      strength[slot] = power;
      reach[slot] = distance;
      speed[slot] = velocity * motion;
      width[slot] = band;
      hue[slot] = colour;
    },
    update() {
      const now = clock.now;
      for (let index = 0; index < WAVES; index++) {
        const age = now - start[index];
        const front = age * speed[index];
        if (age < 0 || front > reach[index] + width[index] * 2) {
          a[index].set(0, 0, 0, 0);
          continue;
        }
        a[index].set(x[index], z[index], age, strength[index]);
        b[index].set(speed[index], reach[index], width[index], hue[index]);
      }
    },
  };
}

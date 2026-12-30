import { GLINTS, MOTES } from "./constants";
import { smooth } from "./easing";
import type { ISceneClock } from "../../visuals/types";

export interface ICrystalSparkles {
  /** Three floats per glint: its position. */
  readonly glintPositions: Float32Array;
  /** Four floats per glint: size, alpha (0 hides it), rotation and hue (negative for a failure spark). */
  readonly glintSprites: Float32Array;
  readonly motePositions: Float32Array;
  /** Four floats per mote: size, alpha, unused and hue. */
  readonly moteSprites: Float32Array;
  /** A star-shaped lens glint `delay` seconds from now, lasting `life` seconds; it takes the oldest slot. */
  addGlint(x: number, y: number, z: number, size: number, hue: number, delay?: number, life?: number): void;
  /** A mote of sublimated bismuth that drifts up at about `speed` and fades; it takes the oldest slot. */
  addMote(x: number, y: number, z: number, speed: number, hue: number, bright?: number, size?: number): void;
  /** Ages the glints and moves the motes by `seconds` of the clock. */
  update(seconds: number): void;
}

/** Fixed ring pools of glints (stars, releases, sparks) and sublimation motes. */
export function createCrystalSparkles(
  clock: ISceneClock,
  random: typeof Math.random,
  motion: number,
  growth: number,
): ICrystalSparkles {
  const glintPositions = new Float32Array(GLINTS * 3);
  const glintSprites = new Float32Array(GLINTS * 4);
  const glintBorn = new Float64Array(GLINTS).fill(-1e9);
  const glintLife = new Float32Array(GLINTS).fill(1);
  const glintSize = new Float32Array(GLINTS);
  let glintNext = 0;

  const motePositions = new Float32Array(MOTES * 3);
  const moteSprites = new Float32Array(MOTES * 4);
  const moteVelocity = new Float32Array(MOTES * 3);
  const moteBorn = new Float64Array(MOTES).fill(-1e9);
  const moteLife = new Float32Array(MOTES).fill(1);
  const moteSize = new Float32Array(MOTES);
  const moteBright = new Float32Array(MOTES);
  let moteNext = 0;

  return {
    glintPositions,
    glintSprites,
    motePositions,
    moteSprites,
    addGlint(x, y, z, size, hue, delay = 0, life = 1.5) {
      const index = glintNext;
      glintNext = (glintNext + 1) % GLINTS;
      glintPositions[index * 3] = x;
      glintPositions[index * 3 + 1] = y;
      glintPositions[index * 3 + 2] = z;
      glintBorn[index] = clock.now + delay;
      glintLife[index] = life * growth;
      glintSize[index] = size;
      glintSprites[index * 4 + 2] = random() * 0.6;
      glintSprites[index * 4 + 3] = hue;
    },
    addMote(x, y, z, speed, hue, bright = 1, size = 0.06) {
      const index = moteNext;
      moteNext = (moteNext + 1) % MOTES;
      motePositions[index * 3] = x;
      motePositions[index * 3 + 1] = y;
      motePositions[index * 3 + 2] = z;
      moteVelocity[index * 3] = (random() - 0.5) * 0.12;
      moteVelocity[index * 3 + 1] = speed * (0.6 + 0.8 * random());
      moteVelocity[index * 3 + 2] = (random() - 0.5) * 0.12;
      moteBorn[index] = clock.now;
      moteLife[index] = 3.5 + 4 * random();
      moteSize[index] = size * (0.6 + 0.8 * random());
      moteBright[index] = bright;
      moteSprites[index * 4 + 3] = hue;
    },
    update(seconds) {
      const now = clock.now;
      for (let index = 0; index < GLINTS; index++) {
        const x = (now - glintBorn[index]) / glintLife[index];
        const s = index * 4;
        if (x < 0 || x >= 1) {
          glintSprites[s + 1] = 0;
          continue;
        }
        const envelope = smooth(x / 0.08) * (1 - x) * (1 - x);
        glintSprites[s] = glintSize[index] * (0.55 + 0.45 * envelope);
        glintSprites[s + 1] = envelope;
        glintSprites[s + 2] += seconds * 0.25 * motion;
      }
      const drift = seconds * motion;
      for (let index = 0; index < MOTES; index++) {
        const x = (now - moteBorn[index]) / moteLife[index];
        const s = index * 4;
        if (x < 0 || x >= 1) {
          moteSprites[s + 1] = 0;
          continue;
        }
        const p = index * 3;
        motePositions[p] += moteVelocity[p] * drift;
        motePositions[p + 1] += moteVelocity[p + 1] * drift;
        motePositions[p + 2] += moteVelocity[p + 2] * drift;
        moteSprites[s] = moteSize[index];
        moteSprites[s + 1] = smooth(x / 0.15) * (1 - smooth((x - 0.5) / 0.5)) * moteBright[index] * 0.55;
      }
    },
  };
}

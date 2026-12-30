/**
 * A repeatable pseudo-random sequence (the visuals lab's generator), so the bench lays out the same optics every
 * time the table has the same shape.
 */
export function createSeededRandom(seed: number): typeof Math.random {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let mixed = state;
    mixed = Math.imul(mixed ^ (mixed >>> 15), mixed | 1);
    mixed ^= mixed + Math.imul(mixed ^ (mixed >>> 7), mixed | 61);
    return ((mixed ^ (mixed >>> 14)) >>> 0) / 4294967296;
  };
}

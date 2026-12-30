import { PALETTE } from "./constants";

export const clamp01 = (value: number): number => (value < 0 ? 0 : value > 1 ? 1 : value);

/** Smoothstep from 0 to 1. */
export function smooth(value: number): number {
  const x = clamp01(value);
  return x * x * (3 - 2 * x);
}

export const easeOutCubic = (value: number): number => 1 - (1 - value) ** 3;

/** Overshoots a little before settling, like a terrace extruding past its height and springing back. */
export function easeOutBack(value: number): number {
  const x = value - 1;
  return 1 + 2.2 * x * x * x + 1.2 * x * x;
}

/** Writes the oxide sequence's colour at `t` (wrapping every 1) into `out` and returns it. */
export function paletteAt(t: number, out: number[]): number[] {
  const x = (((t % 1) + 1) % 1) * PALETTE.length;
  const index = Math.floor(x);
  const a = PALETTE[index];
  const b = PALETTE[(index + 1) % PALETTE.length];
  const f = smooth(x - index);
  out[0] = a[0] + (b[0] - a[0]) * f;
  out[1] = a[1] + (b[1] - a[1]) * f;
  out[2] = a[2] + (b[2] - a[2]) * f;
  return out;
}
